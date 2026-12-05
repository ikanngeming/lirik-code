import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import {
  CANVAS_FPS,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  renderLyricFrame,
} from "./canvasRenderer";
import type { CodeLineItem, StudioSettings } from "./types";

export interface ExportProgress {
  phase: "preparing" | "video" | "audio" | "finalizing";
  percent: number;
  currentFrame: number;
  totalFrames: number;
}

export interface ExportMp4Options {
  audioFile: File | null;
  codeLines: CodeLineItem[];
  clipStartSeconds: number;
  clipEndSeconds: number;
  settings: StudioSettings;
  onProgress: (p: ExportProgress) => void;
  signal?: AbortSignal;
}

/**
 * Mengekspor video vertikal 1080x1920 30fps ke MP4 (H.264 + AAC) 100% di browser
 * memakai WebCodecs + mp4-muxer, termasuk fade-out volume audio di akhir video.
 */
export async function exportVideoToMp4(options: ExportMp4Options): Promise<Blob> {
  const {
    audioFile,
    codeLines,
    clipStartSeconds,
    clipEndSeconds,
    settings,
    onProgress,
    signal,
  } = options;

  if (typeof VideoEncoder === "undefined") {
    throw new Error(
      "Browser ini belum mendukung WebCodecs (VideoEncoder). Gunakan Chrome, Edge, atau Opera versi terbaru untuk export MP4 cepat."
    );
  }

  const totalDuration = Math.max(
    1,
    clipEndSeconds - clipStartSeconds + settings.outroDurationSeconds
  );
  const totalFrames = Math.ceil(totalDuration * CANVAS_FPS);

  onProgress({
    phase: "preparing",
    percent: 1,
    currentFrame: 0,
    totalFrames,
  });

  // Siapkan audio buffer (bila pengguna mengunggah file lagu)
  let decodedAudio: AudioBuffer | null = null;
  let hasAudioTrack = false;

  if (audioFile && typeof AudioEncoder !== "undefined") {
    const audioCtx = new AudioContext();
    try {
      const arrayBuf = await audioFile.arrayBuffer();
      decodedAudio = await audioCtx.decodeAudioData(arrayBuf);
      hasAudioTrack = true;
    } finally {
      await audioCtx.close();
    }
  }

  const muxerTarget = new ArrayBufferTarget();
  const muxer = new Muxer({
    target: muxerTarget,
    video: {
      codec: "avc",
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
    },
    audio: hasAudioTrack && decodedAudio
      ? {
          codec: "aac",
          numberOfChannels: Math.min(2, decodedAudio.numberOfChannels),
          sampleRate: decodedAudio.sampleRate,
        }
      : undefined,
    fastStart: "in-memory",
  });

  // 1. Encode Video H.264 frame-by-frame
  let videoError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      videoError = err instanceof Error ? err : new Error(String(err));
    },
  });

  videoEncoder.configure({
    codec: "avc1.640028",
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
    bitrate: 7_500_000,
    framerate: CANVAS_FPS,
  });

  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Gagal membuat Canvas 2D context.");
  }

  for (let frame = 0; frame < totalFrames; frame++) {
    if (signal?.aborted) {
      videoEncoder.close();
      throw new Error("Export dibatalkan.");
    }
    if (videoError) throw videoError;

    const songTime = clipStartSeconds + frame / CANVAS_FPS;
    renderLyricFrame({
      ctx,
      songTime,
      clipStartSeconds,
      clipEndSeconds,
      codeLines,
      settings,
    });

    const timestampUs = Math.round((frame / CANVAS_FPS) * 1_000_000);
    const durationUs = Math.round((1 / CANVAS_FPS) * 1_000_000);
    const vf = new VideoFrame(canvas, { timestamp: timestampUs, duration: durationUs });
    videoEncoder.encode(vf, { keyFrame: frame % (CANVAS_FPS * 2) === 0 });
    vf.close();

    // Tahan antrean encoder agar memori tetap ringan
    if (videoEncoder.encodeQueueSize > 8) {
      await videoEncoder.flush();
    }

    if (frame % 5 === 0 || frame === totalFrames - 1) {
      onProgress({
        phase: "video",
        percent: Math.round(((frame + 1) / totalFrames) * (hasAudioTrack ? 85 : 95)),
        currentFrame: frame + 1,
        totalFrames,
      });
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  await videoEncoder.flush();
  videoEncoder.close();

  // 2. Encode Audio AAC dengan fade-out halus di akhir video
  if (hasAudioTrack && decodedAudio) {
    onProgress({
      phase: "audio",
      percent: 88,
      currentFrame: totalFrames,
      totalFrames,
    });

    let audioError: Error | null = null;
    const channels = Math.min(2, decodedAudio.numberOfChannels);
    const sampleRate = decodedAudio.sampleRate;

    const audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (err) => {
        audioError = err instanceof Error ? err : new Error(String(err));
      },
    });

    audioEncoder.configure({
      codec: "mp4a.40.2",
      numberOfChannels: channels,
      sampleRate,
      bitrate: 192_000,
    });

    const startSample = Math.floor(clipStartSeconds * sampleRate);
    const totalSamples = Math.floor(totalDuration * sampleRate);
    const fadeStartOffset = Math.max(0, clipEndSeconds - clipStartSeconds);
    const fadeDuration = Math.max(0.2, settings.outroDurationSeconds);
    const chunkSize = sampleRate; // 1 detik per AudioData chunk

    for (let offset = 0; offset < totalSamples; offset += chunkSize) {
      if (signal?.aborted) {
        audioEncoder.close();
        throw new Error("Export dibatalkan.");
      }
      if (audioError) throw audioError;

      const framesInChunk = Math.min(chunkSize, totalSamples - offset);
      const planar = new Float32Array(framesInChunk * channels);

      for (let ch = 0; ch < channels; ch++) {
        const src = decodedAudio.getChannelData(ch);
        const chOffset = ch * framesInChunk;
        for (let i = 0; i < framesInChunk; i++) {
          const srcIdx = startSample + offset + i;
          let sample = srcIdx >= 0 && srcIdx < src.length ? src[srcIdx] : 0;

          // Fade-out volume musik perlahan saat layar menggelap di outro
          const relTime = (offset + i) / sampleRate;
          if (relTime > fadeStartOffset) {
            const ft = Math.min(1, (relTime - fadeStartOffset) / fadeDuration);
            sample *= Math.pow(1 - ft, 2);
          }

          planar[chOffset + i] = sample;
        }
      }

      const audioData = new AudioData({
        format: "f32-planar",
        sampleRate,
        numberOfFrames: framesInChunk,
        numberOfChannels: channels,
        timestamp: Math.round((offset / sampleRate) * 1_000_000),
        data: planar,
      });

      audioEncoder.encode(audioData);
      audioData.close();
    }

    await audioEncoder.flush();
    audioEncoder.close();
  }

  onProgress({
    phase: "finalizing",
    percent: 98,
    currentFrame: totalFrames,
    totalFrames,
  });

  muxer.finalize();
  return new Blob([muxerTarget.buffer], { type: "video/mp4" });
}

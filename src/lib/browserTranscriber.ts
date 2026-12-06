import { wordsToLrc } from "./lrcParser";

export interface TranscribeProgress {
  stage: "decoding" | "loading_model" | "transcribing" | "done";
  percent: number;
  message: string;
}

export interface BrowserTranscribeOptions {
  audioFile: File;
  language: "indonesian" | "english" | "auto";
  artist?: string;
  title?: string;
  onProgress: (p: TranscribeProgress) => void;
}

interface WhisperChunk {
  text: string;
  timestamp: [number | null, number | null];
}

interface WhisperResult {
  text?: string;
  chunks?: WhisperChunk[];
}

type PipelineFn = (
  task: string,
  model: string,
  options?: Record<string, unknown>
) => Promise<(audio: Float32Array, options?: Record<string, unknown>) => Promise<WhisperResult>>;

interface TransformersModule {
  pipeline: PipelineFn;
  env: {
    allowLocalModels: boolean;
    useBrowserCache: boolean;
  };
}

let cachedTranscriber:
  | ((audio: Float32Array, options?: Record<string, unknown>) => Promise<WhisperResult>)
  | null = null;

/**
 * Mengubah file audio (MP3/WAV/M4A) menjadi mono 16kHz Float32Array langsung di browser.
 */
async function decodeAudioTo16kMono(file: File): Promise<Float32Array> {
  const arrayBuffer = await file.arrayBuffer();
  const audioCtx = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await audioCtx.decodeAudioData(arrayBuffer);
  } finally {
    await audioCtx.close();
  }

  const targetRate = 16000;
  const targetLength = Math.ceil(decoded.duration * targetRate);
  const offline = new OfflineAudioContext(1, targetLength, targetRate);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start(0);

  const rendered = await offline.startRendering();
  return rendered.getChannelData(0);
}

/**
 * Memuat Transformers.js secara dinamis di browser (tanpa membebani bundle server Vercel).
 */
async function loadTransformersInBrowser(): Promise<TransformersModule> {
  const dynamicImport = new Function(
    "url",
    "return import(url);"
  ) as (url: string) => Promise<TransformersModule>;
  return dynamicImport(
    "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.0"
  );
}

/**
 * Mentranskrip file audio lagu menjadi lirik LRC bertimestamp per-kata/per-detik
 * 100% di browser pengguna (tanpa API key, tanpa server berbayar, siap Vercel).
 */
export async function transcribeAudioInBrowser(
  options: BrowserTranscribeOptions
): Promise<{ lrc: string; wordCount: number }> {
  const { audioFile, language, artist, title, onProgress } = options;

  onProgress({
    stage: "decoding",
    percent: 5,
    message: "Membaca dan mengonversi audio ke 16kHz...",
  });

  const pcm16k = await decodeAudioTo16kMono(audioFile);

  if (!cachedTranscriber) {
    onProgress({
      stage: "loading_model",
      percent: 12,
      message: "Memuat model transkripsi lokal di browser (sekali unduh, lalu ter-cache)...",
    });

    const transformers = await loadTransformersInBrowser();
    transformers.env.allowLocalModels = false;
    transformers.env.useBrowserCache = true;

    cachedTranscriber = await transformers.pipeline(
      "automatic-speech-recognition",
      "onnx-community/whisper-base",
      {
        dtype: "q8",
        device: "wasm",
        progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
          if (typeof info.progress === "number") {
            const pct = Math.round(12 + (info.progress / 100) * 43);
            onProgress({
              stage: "loading_model",
              percent: Math.min(55, pct),
              message: `Mengunduh model lokal (${Math.round(info.progress)}%)...`,
            });
          }
        },
      }
    );
  }

  onProgress({
    stage: "transcribing",
    percent: 62,
    message: "Mentranskrip lagu menjadi lirik per-detik di browser...",
  });

  const asrOptions: Record<string, unknown> = {
    chunk_length_s: 30,
    stride_length_s: 5,
    task: "transcribe",
    return_timestamps: "word",
  };
  if (language !== "auto") {
    asrOptions.language = language;
  }

  let result: WhisperResult;
  try {
    result = await cachedTranscriber(pcm16k, asrOptions);
  } catch {
    // Fallback bila model/browser hanya mendukung chunk timestamps
    result = await cachedTranscriber(pcm16k, {
      ...asrOptions,
      return_timestamps: true,
    });
  }

  const timedWords: Array<{ word: string; start: number }> = [];
  const chunks = result.chunks ?? [];

  for (const ch of chunks) {
    const rawText = (ch.text ?? "").trim();
    if (!rawText) continue;
    const startSec = typeof ch.timestamp?.[0] === "number" ? ch.timestamp[0] : 0;
    const endSec =
      typeof ch.timestamp?.[1] === "number" && ch.timestamp[1] > startSec
        ? ch.timestamp[1]
        : startSec + 0.6;

    const parts = rawText.split(/\s+/).filter(Boolean);
    if (parts.length === 1) {
      timedWords.push({ word: parts[0], start: startSec });
    } else {
      // Bagi durasi segmen proporsional per panjang kata agar akurat per-detik
      const totalChars = parts.reduce((acc, w) => acc + Math.max(1, w.length), 0);
      let cursor = startSec;
      const dur = Math.max(0.25, endSec - startSec);
      for (const p of parts) {
        timedWords.push({ word: p, start: cursor });
        cursor += (Math.max(1, p.length) / totalChars) * dur;
      }
    }
  }

  if (timedWords.length === 0) {
    throw new Error(
      "Tidak ada vokal yang terdeteksi pada audio. Coba ganti bahasa transkripsi atau gunakan Tap-Sync / file .lrc."
    );
  }

  const lrc = wordsToLrc(timedWords, artist, title);
  onProgress({
    stage: "done",
    percent: 100,
    message: `Selesai! ${timedWords.length} kata bertimestamp berhasil dibuat.`,
  });

  return { lrc, wordCount: timedWords.length };
}

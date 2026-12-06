"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  transcribeAudioInBrowser,
  type TranscribeProgress,
} from "@/lib/browserTranscriber";
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  renderLyricFrame,
} from "@/lib/canvasRenderer";
import { generateCodeLines } from "@/lib/codeGenerator";
import { LANGUAGE_LIST } from "@/lib/languages";
import { parseLrc, wordsToLrc } from "@/lib/lrcParser";
import { exportVideoToMp4, type ExportProgress } from "@/lib/mp4Exporter";
import { SAMPLE_WORD_LRC } from "@/lib/sampleLrc";
import type { LanguageId, StudioSettings } from "@/lib/types";

function formatClock(sec: number): string {
  const safe = Math.max(0, sec);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function StudioApp() {
  const [lrcText, setLrcText] = useState<string>(SAMPLE_WORD_LRC);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioDuration, setAudioDuration] = useState<number | undefined>(undefined);

  const [settings, setSettings] = useState<StudioSettings>({
    language: "typescript",
    title: "Lampu Kota",
    artist: "Contoh Studio",
    author: "ikanngeming",
    showWalkingPets: true,
    showIntroAnimation: true,
    glowIntensity: 0.85,
    typingSpeedCps: 10.5,
    cameraMotion: 1.0,
    syncOffsetSeconds: 0,
    outroDurationSeconds: 2.5,
    startLineNumber: 1,
    endLineNumber: 0,
  });

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentSongTime, setCurrentSongTime] = useState(0);

  // Transkripsi otomatis lokal di browser (tanpa API key)
  const [transcribeLang, setTranscribeLang] = useState<
    "indonesian" | "english" | "auto"
  >("indonesian");
  const [transcribing, setTranscribing] = useState(false);
  const [transcribeProgress, setTranscribeProgress] =
    useState<TranscribeProgress | null>(null);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);

  // Mode Tap-Sync Per-Kata (manual di browser)
  const [tapModeOpen, setTapModeOpen] = useState(false);
  const [plainLyrics, setPlainLyrics] = useState("");
  const [tapActive, setTapActive] = useState(false);
  const [tapIndex, setTapIndex] = useState(0);
  const [tappedWords, setTappedWords] = useState<Array<{ word: string; start: number }>>([]);

  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const plainWordList = useMemo(
    () => plainLyrics.trim().split(/\s+/).filter(Boolean),
    [plainLyrics]
  );

  const parsed = useMemo(
    () => parseLrc(lrcText, audioDuration),
    [lrcText, audioDuration]
  );

  const { codeLines, clipStartSeconds, clipEndSeconds } = useMemo(
    () =>
      generateCodeLines(parsed.lines, {
        language: settings.language,
        title: settings.title || parsed.metadata.title || "lirik",
        startLineNumber: settings.startLineNumber,
        endLineNumber: settings.endLineNumber,
      }),
    [
      parsed.lines,
      parsed.metadata.title,
      settings.language,
      settings.title,
      settings.startLineNumber,
      settings.endLineNumber,
    ]
  );

  const totalClipEnd = clipEndSeconds + settings.outroDurationSeconds;
  const totalClipDuration = Math.max(1, totalClipEnd - clipStartSeconds);

  useEffect(() => {
    setCurrentSongTime((prev) => {
      if (prev < clipStartSeconds || prev > totalClipEnd) {
        return clipStartSeconds;
      }
      return prev;
    });
  }, [clipStartSeconds, totalClipEnd]);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  useEffect(() => {
    return () => {
      if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    };
  }, [downloadUrl]);

  // Render preview ke Canvas 1080x1920
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    renderLyricFrame({
      ctx,
      songTime: currentSongTime,
      clipStartSeconds,
      clipEndSeconds,
      codeLines,
      settings,
    });
  }, [currentSongTime, clipStartSeconds, clipEndSeconds, codeLines, settings]);

  // Playback loop real-time
  useEffect(() => {
    if (!isPlaying) return;

    let rafId = 0;
    let lastPerf = performance.now();

    const tick = (now: number) => {
      const dt = (now - lastPerf) / 1000;
      lastPerf = now;

      const audioEl = audioRef.current;
      let nextTime: number;

      if (audioEl && audioUrl && !audioEl.paused) {
        nextTime = audioEl.currentTime;
        if (!tapActive && nextTime > clipEndSeconds) {
          const ft = Math.min(
            1,
            (nextTime - clipEndSeconds) / Math.max(0.2, settings.outroDurationSeconds)
          );
          audioEl.volume = Math.max(0, Math.pow(1 - ft, 2));
        } else {
          audioEl.volume = 1;
        }
      } else {
        nextTime = currentSongTime + dt;
      }

      if (!tapActive && nextTime >= totalClipEnd) {
        setCurrentSongTime(clipStartSeconds);
        setIsPlaying(false);
        if (audioEl) {
          audioEl.pause();
          audioEl.currentTime = clipStartSeconds;
          audioEl.volume = 1;
        }
        return;
      }

      setCurrentSongTime(nextTime);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    isPlaying,
    tapActive,
    audioUrl,
    clipStartSeconds,
    clipEndSeconds,
    totalClipEnd,
    settings.outroDurationSeconds,
    currentSongTime,
  ]);

  // Handler Tap-Sync per kata (tekan Spasi atau tombol Tap)
  const recordTapWord = useCallback(() => {
    if (!tapActive || tapIndex >= plainWordList.length) return;
    const nowTime =
      audioRef.current && audioUrl ? audioRef.current.currentTime : currentSongTime;
    const word = plainWordList[tapIndex];
    const nextTapped = [...tappedWords, { word, start: nowTime }];
    setTappedWords(nextTapped);
    const nextIdx = tapIndex + 1;
    setTapIndex(nextIdx);

    if (nextIdx >= plainWordList.length) {
      // Selesai semua kata -> simpan otomatis ke editor LRC
      const generated = wordsToLrc(nextTapped, settings.artist, settings.title);
      setLrcText(generated);
      setSettings((s) => ({ ...s, startLineNumber: 1, endLineNumber: 0 }));
      setTapActive(false);
      setIsPlaying(false);
      if (audioRef.current) audioRef.current.pause();
    }
  }, [
    tapActive,
    tapIndex,
    plainWordList,
    audioUrl,
    currentSongTime,
    tappedWords,
    settings.artist,
    settings.title,
  ]);

  // Shortcut keyboard Spasi saat Tap-Sync aktif
  useEffect(() => {
    if (!tapActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        e.preventDefault();
        recordTapWord();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tapActive, recordTapWord]);

  const startTapSync = async () => {
    if (plainWordList.length === 0) return;
    setTappedWords([]);
    setTapIndex(0);
    setTapActive(true);
    setCurrentSongTime(0);
    if (audioRef.current && audioUrl) {
      audioRef.current.currentTime = 0;
      audioRef.current.volume = 1;
      try {
        await audioRef.current.play();
      } catch {
        // lanjut tanpa autoplay
      }
    }
    setIsPlaying(true);
  };

  const finishTapSyncEarly = () => {
    if (tappedWords.length > 0) {
      setLrcText(wordsToLrc(tappedWords, settings.artist, settings.title));
      setSettings((s) => ({ ...s, startLineNumber: 1, endLineNumber: 0 }));
    }
    setTapActive(false);
    setIsPlaying(false);
    if (audioRef.current) audioRef.current.pause();
  };

  const handleBrowserTranscribe = async () => {
    if (!audioFile) {
      setTranscribeError("Unggah file lagu (MP3 / WAV) terlebih dahulu.");
      return;
    }
    setTranscribing(true);
    setTranscribeError(null);
    setTranscribeProgress({
      stage: "decoding",
      percent: 2,
      message: "Memulai transkripsi lokal di browser...",
    });

    try {
      const { lrc } = await transcribeAudioInBrowser({
        audioFile,
        language: transcribeLang,
        artist: settings.artist,
        title: settings.title,
        onProgress: setTranscribeProgress,
      });
      setLrcText(lrc);
      setSettings((s) => ({ ...s, startLineNumber: 1, endLineNumber: 0 }));
    } catch (err) {
      setTranscribeError(
        err instanceof Error
          ? err.message
          : "Gagal mentranskrip audio di browser."
      );
      setTranscribeProgress(null);
    } finally {
      setTranscribing(false);
    }
  };

  const handleAudioUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAudioFile(file);
    const nextUrl = URL.createObjectURL(file);
    setAudioUrl(nextUrl);

    const baseName = file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
    if (baseName) {
      setSettings((s) => ({ ...s, title: baseName }));
    }
  };

  const handleLrcUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setLrcText(text);
    const p = parseLrc(text, audioDuration);
    setSettings((s) => ({
      ...s,
      title: p.metadata.title || s.title,
      artist: p.metadata.artist || s.artist,
      startLineNumber: 1,
      endLineNumber: 0,
    }));
  };

  const togglePlay = async () => {
    const audioEl = audioRef.current;
    if (isPlaying) {
      setIsPlaying(false);
      if (audioEl) audioEl.pause();
      return;
    }

    const startAt =
      currentSongTime >= totalClipEnd - 0.05 ? clipStartSeconds : currentSongTime;
    setCurrentSongTime(startAt);

    if (audioEl && audioUrl) {
      audioEl.currentTime = startAt;
      audioEl.volume = 1;
      try {
        await audioEl.play();
      } catch {
        // tetap jalankan preview visual
      }
    }
    setIsPlaying(true);
  };

  const handleSeek = (val: number) => {
    setCurrentSongTime(val);
    if (audioRef.current && audioUrl) {
      audioRef.current.currentTime = val;
    }
  };

  const handleExport = async () => {
    if (codeLines.length === 0) {
      setExportError("Belum ada baris lirik untuk diekspor.");
      return;
    }
    setIsPlaying(false);
    setTapActive(false);
    if (audioRef.current) audioRef.current.pause();

    setExporting(true);
    setExportError(null);
    setDownloadUrl(null);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const blob = await exportVideoToMp4({
        audioFile,
        codeLines,
        clipStartSeconds,
        clipEndSeconds,
        settings,
        onProgress: setExportProgress,
        signal: controller.signal,
      });

      const url = URL.createObjectURL(blob);
      setDownloadUrl(url);

      const a = document.createElement("a");
      a.href = url;
      const safeName = (settings.title || "lirik-code")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-");
      a.download = `${safeName}-${settings.language}.mp4`;
      a.click();
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "Terjadi error saat export MP4."
      );
    } finally {
      setExporting(false);
      abortRef.current = null;
    }
  };

  const updateSetting = <K extends keyof StudioSettings>(
    key: K,
    value: StudioSettings[K]
  ) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <div className="min-h-screen bg-[#07090F] text-slate-100">
      {audioUrl ? (
        <audio
          ref={audioRef}
          src={audioUrl}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setAudioDuration(d);
          }}
        />
      ) : null}

      <header className="border-b border-slate-800/80 bg-[#0B0E17]/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div>
            <h1 className="font-mono text-lg font-bold tracking-tight text-slate-50">
              lirik-code <span className="text-sky-400">studio</span>
            </h1>
            <p className="text-xs text-slate-400">
              100% di browser tanpa AI • Export MP4 Canvas + WebCodecs (1080x1920, 30fps)
            </p>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-400">
            <span className="rounded border border-slate-800 bg-slate-900 px-2.5 py-1 font-mono">
              Durasi klip: <strong className="text-sky-300">{totalClipDuration.toFixed(1)}s</strong>
            </span>
            <span className="rounded border border-slate-800 bg-slate-900 px-2.5 py-1 font-mono">
              Baris kode: <strong className="text-purple-300">{codeLines.length}</strong>
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12">
        {/* KOLOM KIRI */}
        <section className="space-y-5 lg:col-span-7">
          {/* 1. File Lagu & Tap-Sync Per-Kata */}
          <div className="rounded-xl border border-slate-800 bg-[#0C101A] p-4 sm:p-5">
            <h2 className="mb-3 text-sm font-semibold text-slate-200">
              1. File Lagu & Lirik Per-Kata (Tanpa AI)
            </h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 rounded-lg border border-dashed border-slate-700 bg-slate-900/60 p-3 text-xs hover:border-sky-500/70">
                <span className="font-medium text-slate-200">Unggah Lagu (MP3 / WAV)</span>
                <span className="truncate text-slate-400">
                  {audioFile ? audioFile.name : "Belum ada file audio"}
                </span>
                <input
                  type="file"
                  accept="audio/*"
                  onChange={handleAudioUpload}
                  className="mt-1 text-xs text-slate-300 file:mr-2 file:rounded file:border-0 file:bg-sky-600 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-white"
                />
              </label>

              <label className="flex flex-col gap-1.5 rounded-lg border border-dashed border-slate-700 bg-slate-900/60 p-3 text-xs hover:border-purple-500/70">
                <span className="font-medium text-slate-200">Unggah File .LRC</span>
                <span className="text-slate-400">Mendukung format per-kata & per-baris</span>
                <input
                  type="file"
                  accept=".lrc,.txt"
                  onChange={handleLrcUpload}
                  className="mt-1 text-xs text-slate-300 file:mr-2 file:rounded file:border-0 file:bg-slate-700 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-white"
                />
              </label>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2.5">
              <select
                aria-label="Bahasa vokal lagu"
                value={transcribeLang}
                onChange={(e) =>
                  setTranscribeLang(
                    e.target.value as "indonesian" | "english" | "auto"
                  )
                }
                disabled={transcribing}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200"
              >
                <option value="indonesian">Bahasa Lagu: Indonesia</option>
                <option value="english">Bahasa Lagu: Inggris</option>
                <option value="auto">Bahasa Lagu: Otomatis</option>
              </select>

              <button
                type="button"
                onClick={handleBrowserTranscribe}
                disabled={transcribing || !audioFile}
                className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:opacity-45"
              >
                {transcribing
                  ? "Mentranskrip di Browser..."
                  : "Transkrip Otomatis Lagu -> Lirik Per-Detik"}
              </button>

              <button
                type="button"
                onClick={() => setTapModeOpen((v) => !v)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-sky-300 hover:border-sky-500"
              >
                {tapModeOpen
                  ? "Tutup Tap-Sync"
                  : "Tap-Sync Manual (Spasi)"}
              </button>
            </div>

            {transcribeProgress ? (
              <div className="mt-3 space-y-1.5 rounded-lg border border-slate-800 bg-[#070A12] p-3">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span>{transcribeProgress.message}</span>
                  <span className="font-mono font-semibold text-sky-400">
                    {transcribeProgress.percent}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full bg-sky-400 transition-all"
                    style={{ width: `${transcribeProgress.percent}%` }}
                  />
                </div>
              </div>
            ) : null}

            {transcribeError ? (
              <p className="mt-2.5 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
                {transcribeError}
              </p>
            ) : null}

            {tapModeOpen ? (
              <div className="mt-3 space-y-3 rounded-lg border border-slate-800 bg-[#070A12] p-3">
                <p className="text-xs text-slate-400">
                  Tempel lirik polos tanpa timestamp, klik <strong>Mulai Tap-Sync</strong>, lalu tekan tombol <strong>Spasi</strong> tiap kali penyanyi menyanyikan kata yang disorot.
                </p>
                <textarea
                  rows={3}
                  value={plainLyrics}
                  onChange={(e) => setPlainLyrics(e.target.value)}
                  placeholder="Tempel lirik polos di sini..."
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-xs text-slate-100"
                />
                {!tapActive ? (
                  <button
                    type="button"
                    disabled={plainWordList.length === 0}
                    onClick={startTapSync}
                    className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-40"
                  >
                    Mulai Tap-Sync ({plainWordList.length} kata)
                  </button>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between rounded-lg border border-sky-500/40 bg-sky-950/30 px-3 py-2">
                      <span className="text-xs text-slate-300">
                        Kata berikutnya ({tapIndex + 1}/{plainWordList.length}):
                      </span>
                      <span className="font-mono text-base font-bold text-sky-300">
                        {plainWordList[tapIndex] ?? "Selesai"}
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={recordTapWord}
                        className="flex-1 rounded-lg bg-sky-500 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400"
                      >
                        Tap Kata Ini (atau tekan Spasi)
                      </button>
                      <button
                        type="button"
                        onClick={finishTapSyncEarly}
                        className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800"
                      >
                        Simpan & Stop
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>

          {/* 2. Bahasa Pemrograman & Identitas */}
          <div className="rounded-xl border border-slate-800 bg-[#0C101A] p-4 sm:p-5">
            <h2 className="mb-3 text-sm font-semibold text-slate-200">
              2. Bahasa Pemrograman & Identitas Editor
            </h2>

            <div className="mb-4 flex flex-wrap gap-2">
              {LANGUAGE_LIST.map((lang) => {
                const active = settings.language === lang.id;
                return (
                  <button
                    key={lang.id}
                    type="button"
                    onClick={() => updateSetting("language", lang.id as LanguageId)}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? "border-sky-400 bg-sky-500/15 text-white"
                        : "border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-600"
                    }`}
                  >
                    <span
                      className="rounded px-1.5 py-0.5 font-mono text-[10px] font-bold"
                      style={{ backgroundColor: lang.badgeBg, color: lang.badgeText }}
                    >
                      {lang.badge}
                    </span>
                    <span>{lang.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="song-title" className="mb-1 block text-xs text-slate-400">
                  Judul Lagu
                </label>
                <input
                  id="song-title"
                  type="text"
                  value={settings.title}
                  onChange={(e) => updateSetting("title", e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="song-artist" className="mb-1 block text-xs text-slate-400">
                  Artis
                </label>
                <input
                  id="song-artist"
                  type="text"
                  value={settings.artist}
                  onChange={(e) => updateSetting("artist", e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="song-author" className="mb-1 block text-xs text-slate-400">
                  Author Intro
                </label>
                <input
                  id="song-author"
                  type="text"
                  value={settings.author}
                  onChange={(e) => updateSetting("author", e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-sky-300"
                />
              </div>
            </div>
          </div>

          {/* 3. Pilih Sampai Mana Video Berhenti + Editor LRC */}
          <div className="rounded-xl border border-slate-800 bg-[#0C101A] p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-200">
                3. Potong Durasi Sesuai Lirik (Mulai & Berhenti)
              </h2>
              <span className="font-mono text-xs text-slate-400">
                {formatClock(clipStartSeconds)} s.d. {formatClock(totalClipEnd)}
              </span>
            </div>

            {parsed.lines.length > 0 ? (
              <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="start-line" className="mb-1 block text-xs text-slate-400">
                    Mulai dari baris lirik
                  </label>
                  <select
                    id="start-line"
                    value={settings.startLineNumber}
                    onChange={(e) =>
                      updateSetting("startLineNumber", Number(e.target.value))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  >
                    {parsed.lines.map((l) => (
                      <option key={l.lineNumber} value={l.lineNumber}>
                        #{l.lineNumber} [{formatClock(l.startTime)}] {l.text.slice(0, 42)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="end-line" className="mb-1 block text-xs text-slate-400">
                    Berhenti sampai baris lirik
                  </label>
                  <select
                    id="end-line"
                    value={settings.endLineNumber}
                    onChange={(e) =>
                      updateSetting("endLineNumber", Number(e.target.value))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  >
                    <option value={0}>
                      Sampai baris terakhir (#{parsed.lines.length})
                    </option>
                    {parsed.lines.map((l) => (
                      <option key={l.lineNumber} value={l.lineNumber}>
                        #{l.lineNumber} [{formatClock(l.startTime)}] {l.text.slice(0, 42)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <p className="mb-3 rounded-lg border border-amber-500/30 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
                Belum ada lirik berstempel waktu. Unggah file .lrc, gunakan Tap-Sync di atas, atau tempel LRC di kotak bawah.
              </p>
            )}

            <label htmlFor="lrc-editor" className="mb-1.5 block text-xs text-slate-400">
              Editor LRC (stempel waktu per-kata `[mm:ss.xx]kata` atau per-baris)
            </label>
            <textarea
              id="lrc-editor"
              rows={8}
              value={lrcText}
              onChange={(e) => setLrcText(e.target.value)}
              spellCheck={false}
              className="w-full rounded-lg border border-slate-700 bg-[#06080E] p-3 font-mono text-xs leading-relaxed text-slate-200"
            />
          </div>

          {/* 4. Pengaturan Visual, Hewan ON/OFF, Glow, Kamera, & Sinkronisasi */}
          <div className="rounded-xl border border-slate-800 bg-[#0C101A] p-4 sm:p-5">
            <h2 className="mb-3 text-sm font-semibold text-slate-200">
              4. Visual, Hewan Berjalan (ON/OFF), Glow & Sinkronisasi
            </h2>

            <div className="mb-4 flex flex-wrap gap-4">
              <label className="flex items-center gap-2.5 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs">
                <input
                  type="checkbox"
                  checked={settings.showWalkingPets}
                  onChange={(e) => updateSetting("showWalkingPets", e.target.checked)}
                  className="h-4 w-4 accent-sky-500"
                />
                <span>Hewan berjalan di lirik (kucing, kelinci, rubah)</span>
              </label>

              <label className="flex items-center gap-2.5 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs">
                <input
                  type="checkbox"
                  checked={settings.showIntroAnimation}
                  onChange={(e) => updateSetting("showIntroAnimation", e.target.checked)}
                  className="h-4 w-4 accent-purple-500"
                />
                <span>Animasi intro (author, bunga, ikan, hewan)</span>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <div className="mb-1 flex justify-between text-xs text-slate-400">
                  <label htmlFor="glow-range">Intensitas Glow Lirik</label>
                  <span className="font-mono text-slate-200">
                    {Math.round(settings.glowIntensity * 100)}%
                  </span>
                </div>
                <input
                  id="glow-range"
                  type="range"
                  min={0.2}
                  max={1.2}
                  step={0.05}
                  value={settings.glowIntensity}
                  onChange={(e) => updateSetting("glowIntensity", Number(e.target.value))}
                  className="w-full accent-purple-500"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs text-slate-400">
                  <label htmlFor="speed-range">Kecepatan Ketik (huruf/detik)</label>
                  <span className="font-mono text-slate-200">
                    {settings.typingSpeedCps.toFixed(1)}
                  </span>
                </div>
                <input
                  id="speed-range"
                  type="range"
                  min={6}
                  max={22}
                  step={0.5}
                  value={settings.typingSpeedCps}
                  onChange={(e) => updateSetting("typingSpeedCps", Number(e.target.value))}
                  className="w-full accent-sky-500"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs text-slate-400">
                  <label htmlFor="cam-range">Gerakan Kamera 3D</label>
                  <span className="font-mono text-slate-200">
                    {Math.round(settings.cameraMotion * 100)}%
                  </span>
                </div>
                <input
                  id="cam-range"
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.1}
                  value={settings.cameraMotion}
                  onChange={(e) => updateSetting("cameraMotion", Number(e.target.value))}
                  className="w-full accent-sky-500"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs text-slate-400">
                  <label htmlFor="offset-range">Offset Sinkronisasi Teks (detik)</label>
                  <span className="font-mono text-slate-200">
                    {settings.syncOffsetSeconds >= 0 ? "+" : ""}
                    {settings.syncOffsetSeconds.toFixed(2)}s
                  </span>
                </div>
                <input
                  id="offset-range"
                  type="range"
                  min={-1.5}
                  max={1.5}
                  step={0.05}
                  value={settings.syncOffsetSeconds}
                  onChange={(e) =>
                    updateSetting("syncOffsetSeconds", Number(e.target.value))
                  }
                  className="w-full accent-amber-400"
                />
              </div>
            </div>
          </div>
        </section>

        {/* KOLOM KANAN: Preview Real-Time 9:16 + Export MP4 WebCodecs */}
        <section className="lg:col-span-5">
          <div className="sticky top-6 rounded-xl border border-slate-800 bg-[#0C101A] p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-200">
                Preview 9:16 (1080x1920)
              </h2>
              <span className="font-mono text-xs text-slate-400">
                {formatClock(currentSongTime)} / {formatClock(totalClipEnd)}
              </span>
            </div>

            <div className="mx-auto aspect-[9/16] w-full max-w-[330px] overflow-hidden rounded-xl border border-slate-800 bg-black shadow-2xl">
              <canvas
                ref={canvasRef}
                width={CANVAS_WIDTH}
                height={CANVAS_HEIGHT}
                className="h-full w-full"
              />
            </div>

            <div className="mt-4 space-y-3">
              <input
                type="range"
                aria-label="Timeline preview video"
                min={clipStartSeconds}
                max={totalClipEnd}
                step={0.05}
                value={currentSongTime}
                onChange={(e) => handleSeek(Number(e.target.value))}
                className="w-full accent-sky-500"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={togglePlay}
                  className="flex-1 rounded-lg bg-slate-800 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-700"
                >
                  {isPlaying ? "Jeda Preview" : "Putar Preview"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    if (audioRef.current) audioRef.current.pause();
                    handleSeek(clipStartSeconds);
                  }}
                  className="rounded-lg border border-slate-700 px-3 py-2.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
                >
                  Awal
                </button>
              </div>

              <div className="border-t border-slate-800 pt-3">
                {!exporting ? (
                  <button
                    type="button"
                    onClick={handleExport}
                    className="w-full rounded-lg bg-sky-500 px-4 py-3 text-sm font-bold text-slate-950 transition hover:bg-sky-400"
                  >
                    Export MP4 (Canvas + WebCodecs H.264 + AAC)
                  </button>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-300">
                      <span>
                        {exportProgress?.phase === "audio"
                          ? "Meng-encode audio AAC + fade out..."
                          : exportProgress?.phase === "finalizing"
                          ? "Menyusun file MP4..."
                          : `Merender frame ${exportProgress?.currentFrame ?? 0}/${exportProgress?.totalFrames ?? 0}`}
                      </span>
                      <span className="font-mono font-semibold text-sky-400">
                        {exportProgress?.percent ?? 0}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full bg-sky-400 transition-all"
                        style={{ width: `${exportProgress?.percent ?? 0}%` }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => abortRef.current?.abort()}
                      className="w-full rounded-lg border border-rose-500/50 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-950/40"
                    >
                      Batalkan Export
                    </button>
                  </div>
                )}

                {exportError ? (
                  <p className="mt-2 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
                    {exportError}
                  </p>
                ) : null}

                {downloadUrl ? (
                  <a
                    href={downloadUrl}
                    download={`${(settings.title || "lirik-code")
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, "-")}-${settings.language}.mp4`}
                    className="mt-2 block w-full rounded-lg border border-emerald-500/50 bg-emerald-950/40 py-2 text-center text-xs font-semibold text-emerald-200 hover:bg-emerald-900/50"
                  >
                    Unduh Ulang File MP4
                  </a>
                ) : null}
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

import type { LrcMetadata, ParsedLyricLine, TimedWord } from "./types";

export interface ParsedLrcResult {
  metadata: LrcMetadata;
  lines: ParsedLyricLine[];
}

const TIMESTAMP_REGEX = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const METADATA_REGEX = /^\[(ar|ti|al|by|au|re|ve|length|offset):([^\]]*)\]$/i;

function parseTimestampSeconds(minStr: string, secStr: string, fracStr?: string): number {
  const min = Number.parseInt(minStr, 10);
  const sec = Number.parseInt(secStr, 10);
  let frac = 0;
  if (fracStr) {
    if (fracStr.length === 1) frac = Number.parseInt(fracStr, 10) / 10;
    else if (fracStr.length === 2) frac = Number.parseInt(fracStr, 10) / 100;
    else frac = Number.parseInt(fracStr.slice(0, 3), 10) / 1000;
  }
  return min * 60 + sec + frac;
}

interface RawEntry {
  startTime: number;
  text: string;
  hadBlankBefore: boolean;
  sourceOrder: number;
}

function isWordLevelEntries(entries: RawEntry[]): boolean {
  if (entries.length < 4) return false;
  let singleWord = 0;
  for (const e of entries) {
    if (e.text.trim().split(/\s+/).filter(Boolean).length === 1) singleWord++;
  }
  return singleWord / entries.length >= 0.7;
}

function groupWordEntries(
  entries: RawEntry[],
  breakTimestamps: number[],
  audioDurationSeconds?: number
): ParsedLyricLine[] {
  const groups: Array<{ entries: RawEntry[]; isStanzaStart: boolean }> = [];
  let current: { entries: RawEntry[]; isStanzaStart: boolean } | null = null;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const prev = i > 0 ? entries[i - 1] : null;
    const gap = prev ? entry.startTime - prev.startTime : 0;
    const hasBreak =
      prev !== null &&
      breakTimestamps.some((bt) => bt > prev.startTime && bt <= entry.startTime);

    const startsCapital = /^[A-ZÀ-Ý]/.test(entry.text.trim());
    const isNewStanza = i === 0 || entry.hadBlankBefore || hasBreak;
    const tooManyWords = (current?.entries.length ?? 0) >= 9;
    const isNewLine =
      isNewStanza ||
      gap >= 2.8 ||
      (startsCapital && gap >= 1.15) ||
      (tooManyWords && gap >= 0.65);

    if (isNewLine || !current) {
      current = { entries: [entry], isStanzaStart: isNewStanza };
      groups.push(current);
    } else {
      current.entries.push(entry);
    }
  }

  const lines: ParsedLyricLine[] = groups.map((group, gIdx) => {
    const first = group.entries[0];
    const nextGroup = gIdx < groups.length - 1 ? groups[gIdx + 1] : null;
    const lineStart = first.startTime;
    let lineDuration: number;

    if (nextGroup) {
      lineDuration = Math.max(0.4, nextGroup.entries[0].startTime - lineStart);
    } else if (
      typeof audioDurationSeconds === "number" &&
      audioDurationSeconds > lineStart
    ) {
      lineDuration = Math.max(0.8, audioDurationSeconds - lineStart);
    } else {
      const lastWordStart = group.entries[group.entries.length - 1].startTime;
      lineDuration = Math.max(1.8, lastWordStart - lineStart + 1.4);
    }

    const lineEnd = lineStart + lineDuration;
    const words: TimedWord[] = group.entries.map((w, wIdx) => {
      const nextW = wIdx < group.entries.length - 1 ? group.entries[wIdx + 1] : null;
      const rawDur = nextW
        ? nextW.startTime - w.startTime
        : Math.min(1.4, Math.max(0.35, lineEnd - w.startTime));
      return {
        text: w.text,
        startTime: w.startTime,
        duration: Math.max(0.15, rawDur),
      };
    });

    return {
      lineNumber: gIdx + 1,
      startTime: lineStart,
      duration: lineDuration,
      text: group.entries.map((e) => e.text).join(" "),
      isStanzaStart: group.isStanzaStart,
      isStanzaEnd: false,
      words,
    };
  });

  for (let i = 0; i < lines.length; i++) {
    const isLast = i === lines.length - 1;
    lines[i].isStanzaEnd = isLast || lines[i + 1].isStanzaStart;
  }

  return lines;
}

export function parseLrc(
  content: string,
  audioDurationSeconds?: number
): ParsedLrcResult {
  const metadata: LrcMetadata = {};
  const rawEntries: RawEntry[] = [];
  const breakTimestamps: number[] = [];

  const rawLines = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  let sawBlank = false;
  let order = 0;

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      sawBlank = true;
      continue;
    }

    const metaMatch = trimmed.match(METADATA_REGEX);
    if (metaMatch) {
      const tag = metaMatch[1].toLowerCase();
      const val = metaMatch[2].trim();
      if (val) {
        if (tag === "ar") metadata.artist = val;
        if (tag === "ti") metadata.title = val;
        if (tag === "al") metadata.album = val;
      }
      continue;
    }

    TIMESTAMP_REGEX.lastIndex = 0;
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = TIMESTAMP_REGEX.exec(trimmed)) !== null) {
      timestamps.push(parseTimestampSeconds(match[1], match[2], match[3]));
    }
    if (timestamps.length === 0) continue;

    const text = trimmed.replace(TIMESTAMP_REGEX, "").trim();
    if (!text) {
      for (const ts of timestamps) breakTimestamps.push(ts);
      sawBlank = true;
      continue;
    }

    for (const ts of timestamps) {
      // Saring baris judul "Artis - Judul" di 00:00
      if (ts <= 0.5) {
        const dash = text.match(/^(.+?)\s+[-–—]\s+(.+)$/);
        if (dash) {
          if (!metadata.artist) metadata.artist = dash[1].trim();
          if (!metadata.title) metadata.title = dash[2].trim();
          continue;
        }
      }
      rawEntries.push({
        startTime: ts,
        text,
        hadBlankBefore: sawBlank,
        sourceOrder: order++,
      });
    }
    sawBlank = false;
  }

  rawEntries.sort((a, b) =>
    a.startTime !== b.startTime ? a.startTime - b.startTime : a.sourceOrder - b.sourceOrder
  );

  if (isWordLevelEntries(rawEntries)) {
    return {
      metadata,
      lines: groupWordEntries(rawEntries, breakTimestamps, audioDurationSeconds),
    };
  }

  const lines: ParsedLyricLine[] = rawEntries.map((entry, idx) => {
    const prev = idx > 0 ? rawEntries[idx - 1] : null;
    const next = idx < rawEntries.length - 1 ? rawEntries[idx + 1] : null;
    let duration = 4.0;
    if (next) duration = Math.max(0.25, next.startTime - entry.startTime);
    else if (typeof audioDurationSeconds === "number" && audioDurationSeconds > entry.startTime) {
      duration = Math.max(0.5, audioDurationSeconds - entry.startTime);
    }

    const hasBreak =
      prev !== null &&
      breakTimestamps.some((bt) => bt > prev.startTime && bt <= entry.startTime);
    const isStanzaStart =
      idx === 0 || entry.hadBlankBefore || hasBreak || (prev !== null && entry.startTime - prev.startTime >= 9.5);

    return {
      lineNumber: idx + 1,
      startTime: entry.startTime,
      duration,
      text: entry.text,
      isStanzaStart,
      isStanzaEnd: false,
    };
  });

  for (let i = 0; i < lines.length; i++) {
    lines[i].isStanzaEnd = i === lines.length - 1 || lines[i + 1].isStanzaStart;
  }

  return { metadata, lines };
}

/**
 * Mengonversi array kata bertimestamp (hasil Whisper / auto-transcribe) menjadi teks LRC per-kata.
 */
export function wordsToLrc(
  words: Array<{ word: string; start: number }>,
  artist?: string,
  title?: string
): string {
  const out: string[] = [];
  if (artist) out.push(`[ar:${artist}]`);
  if (title) out.push(`[ti:${title}]`);

  let prevStart = -1;
  for (const w of words) {
    const clean = w.word.trim();
    if (!clean) continue;
    if (prevStart >= 0 && w.start - prevStart >= 3.2) {
      out.push("");
    }
    const mins = Math.floor(w.start / 60);
    const secs = w.start - mins * 60;
    const mm = String(mins).padStart(2, "0");
    const ss = secs.toFixed(2).padStart(5, "0");
    out.push(`[${mm}:${ss}]${clean}`);
    prevStart = w.start;
  }
  return out.join("\n");
}

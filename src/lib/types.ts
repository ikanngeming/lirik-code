export type LanguageId =
  | "typescript"
  | "javascript"
  | "python"
  | "php"
  | "cpp"
  | "rust"
  | "bash";

export type PetKind = "cat" | "rabbit" | "fox";

export interface LrcMetadata {
  artist?: string;
  title?: string;
  album?: string;
}

export interface TimedWord {
  text: string;
  startTime: number;
  duration: number;
}

export interface ParsedLyricLine {
  lineNumber: number;
  startTime: number;
  duration: number;
  text: string;
  isStanzaStart: boolean;
  isStanzaEnd: boolean;
  words?: TimedWord[];
}

export interface WordCodeSegment {
  startChar: number;
  endChar: number;
  startTime: number;
  duration: number;
}

export interface CodeLineItem {
  displayLineNumber: number;
  lyricLineNumber: number | null;
  startTime: number;
  duration: number;
  indentLevel: number;
  code: string;
  rawLyric: string;
  squiggleWords: string[];
  templateKind: string;
  autocompleteOptions: string[];
  wordSegments?: WordCodeSegment[];
  isAutoClosing?: boolean;
}

export interface StudioSettings {
  language: LanguageId;
  title: string;
  artist: string;
  author: string;
  showWalkingPets: boolean;
  showIntroAnimation: boolean;
  glowIntensity: number; // 0.3 - 1.2
  typingSpeedCps: number; // 6 - 22
  cameraMotion: number; // 0 - 1.5
  syncOffsetSeconds: number; // -2 to +2
  outroDurationSeconds: number; // 1.0 - 4.0
  startLineNumber: number; // 1-based
  endLineNumber: number; // 1-based (0 = semua baris)
}

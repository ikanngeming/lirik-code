import type { LanguageId } from "./types";

export interface LanguageMeta {
  id: LanguageId;
  label: string;
  badge: string;
  badgeBg: string;
  badgeText: string;
  extension: string;
  folder: string;
  secondaryFile: string;
  fnBadge: string;
  commentPrefix: string;
  keywords: ReadonlySet<string>;
}

export const LANGUAGES: Record<LanguageId, LanguageMeta> = {
  typescript: {
    id: "typescript",
    label: "TypeScript",
    badge: "TS",
    badgeBg: "#3178C6",
    badgeText: "#FFFFFF",
    extension: "ts",
    folder: "src",
    secondaryFile: "signal.ts",
    fnBadge: "fn",
    commentPrefix: "//",
    keywords: new Set([
      "export", "async", "function", "const", "let", "var", "if", "else",
      "return", "await", "new", "true", "false", "null", "type", "interface",
    ]),
  },
  javascript: {
    id: "javascript",
    label: "JavaScript",
    badge: "JS",
    badgeBg: "#F7DF1E",
    badgeText: "#111827",
    extension: "js",
    folder: "src",
    secondaryFile: "audio.js",
    fnBadge: "fn",
    commentPrefix: "//",
    keywords: new Set([
      "export", "async", "function", "const", "let", "var", "if", "else",
      "return", "await", "new", "true", "false", "null", "yield",
    ]),
  },
  python: {
    id: "python",
    label: "Python",
    badge: "PY",
    badgeBg: "#3776AB",
    badgeText: "#FFD43B",
    extension: "py",
    folder: "app",
    secondaryFile: "rhythm.py",
    fnBadge: "def",
    commentPrefix: "#",
    keywords: new Set([
      "async", "def", "if", "elif", "else", "return", "await", "and", "or",
      "not", "in", "for", "lambda", "with", "as", "True", "False", "None", "yield",
    ]),
  },
  php: {
    id: "php",
    label: "PHP",
    badge: "PHP",
    badgeBg: "#777BB4",
    badgeText: "#FFFFFF",
    extension: "php",
    folder: "src",
    secondaryFile: "Lyric.php",
    fnBadge: "fn",
    commentPrefix: "//",
    keywords: new Set([
      "function", "if", "else", "return", "match", "fn", "new", "echo",
      "true", "false", "null", "public", "static", "array", "use",
    ]),
  },
  cpp: {
    id: "cpp",
    label: "C++",
    badge: "C++",
    badgeBg: "#00599C",
    badgeText: "#FFFFFF",
    extension: "cpp",
    folder: "src",
    secondaryFile: "synth.hpp",
    fnBadge: "auto",
    commentPrefix: "//",
    keywords: new Set([
      "auto", "void", "int", "const", "if", "else", "return", "struct",
      "using", "namespace", "true", "false", "nullptr", "std", "cout",
    ]),
  },
  rust: {
    id: "rust",
    label: "Rust",
    badge: "RS",
    badgeBg: "#EA580C",
    badgeText: "#FFFFFF",
    extension: "rs",
    folder: "src",
    secondaryFile: "mod.rs",
    fnBadge: "fn",
    commentPrefix: "//",
    keywords: new Set([
      "pub", "async", "fn", "let", "mut", "if", "else", "match", "return",
      "await", "Some", "Ok", "vec", "true", "false", "move",
    ]),
  },
  bash: {
    id: "bash",
    label: "Bash",
    badge: "SH",
    badgeBg: "#15803D",
    badgeText: "#FFFFFF",
    extension: "sh",
    folder: "scripts",
    secondaryFile: "env.sh",
    fnBadge: "sh",
    commentPrefix: "#",
    keywords: new Set([
      "function", "local", "if", "then", "else", "fi", "echo", "return",
      "export", "for", "in", "do", "done", "true", "false",
    ]),
  },
};

export const LANGUAGE_LIST: LanguageMeta[] = [
  LANGUAGES.typescript,
  LANGUAGES.javascript,
  LANGUAGES.python,
  LANGUAGES.php,
  LANGUAGES.cpp,
  LANGUAGES.rust,
  LANGUAGES.bash,
];

export const EMOTIONAL_KEYWORDS: readonly string[] = [
  "palsu", "bohong", "dusta", "luka", "sakit", "perih", "hancur", "hilang",
  "sepi", "sunyi", "gelap", "takut", "ragu", "sesal", "menyesal", "tangis",
  "menangis", "kecewa", "marah", "benci", "dosa", "salah", "mati", "retak",
  "pecah", "lelah", "penat", "kosong", "hampa", "asing", "sendiri", "patah",
  "gagal", "nyata", "percaya", "cinta", "rindu", "doa", "jujur", "benar",
  "harapan", "bayangan", "mimpi", "neraka", "surga", "janji", "khianat",
  "tenggelam", "terbakar", "terjebak", "hipokrit", "nabi", "tuhan", "sesat",
  "broken", "lonely", "ghost", "tears", "pain", "fake", "lies", "lost", "heart",
];

export function formatFileNameForLanguage(title: string, lang: LanguageId): string {
  const words = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9\s]/g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 0) {
    return `lyric.${LANGUAGES[lang].extension}`;
  }

  const snake = words.map((w) => w.toLowerCase()).join("_");
  const camel = words
    .map((w, i) =>
      i === 0
        ? w.toLowerCase()
        : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
    )
    .join("");

  const base =
    lang === "python" || lang === "rust" || lang === "cpp" || lang === "bash"
      ? snake
      : camel;

  return `${base}.${LANGUAGES[lang].extension}`;
}

export function formatFunctionNameForLanguage(title: string, lang: LanguageId): string {
  const file = formatFileNameForLanguage(title, lang);
  return file.replace(/\.[^.]+$/, "");
}

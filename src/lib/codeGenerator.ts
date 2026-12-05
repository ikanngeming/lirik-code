import { EMOTIONAL_KEYWORDS, formatFunctionNameForLanguage } from "./languages";
import type {
  CodeLineItem,
  LanguageId,
  ParsedLyricLine,
  TimedWord,
  WordCodeSegment,
} from "./types";

interface WordToken {
  raw: string;
  clean: string;
  lower: string;
}

const RESERVED = new Set([
  "break", "case", "catch", "class", "const", "continue", "default", "delete",
  "do", "else", "enum", "export", "extends", "false", "finally", "for",
  "function", "if", "import", "in", "let", "match", "mut", "new", "null",
  "pub", "return", "static", "struct", "switch", "this", "throw", "true",
  "try", "typeof", "var", "void", "while", "async", "await", "def", "lambda",
  "auto", "int", "fn", "echo", "local", "then", "fi", "done",
]);

const EMOTIONAL_SET = new Set(EMOTIONAL_KEYWORDS.map((k) => k.toLowerCase()));

function stripDiacritics(input: string): string {
  return input.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function tokenizeWords(text: string): WordToken[] {
  return text
    .trim()
    .split(/\s+/)
    .map((raw) => {
      const clean = stripDiacritics(raw)
        .replace(/-/g, "_")
        .replace(/[^a-zA-Z0-9_]/g, "")
        .replace(/^_+|_+$/g, "");
      return { raw, clean, lower: clean.toLowerCase() };
    })
    .filter((t) => t.clean.length > 0);
}

function toId(word: WordToken): string {
  let id = word.lower;
  if (!id) return "_";
  if (/^[0-9]/.test(id)) id = `_${id}`;
  if (RESERVED.has(id)) id = `${id}_`;
  return id;
}

function isEmotional(word: WordToken): boolean {
  if (EMOTIONAL_SET.has(word.lower)) return true;
  const stem = word.lower.replace(/(nya|ku|mu)$/, "");
  return stem.length >= 3 && EMOTIONAL_SET.has(stem);
}

function escapeStr(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function fmtVal(w: WordToken, squiggles: Set<string>, prefixVar = ""): string {
  if (/^\d+$/.test(w.clean)) return w.clean;
  if (isEmotional(w)) {
    const label = w.raw.replace(/^[^\p{L}\p{N}-]+|[^\p{L}\p{N}-]+$/gu, "").trim() || w.clean;
    squiggles.add(label);
    return `"${escapeStr(label)}"`;
  }
  return `${prefixVar}${toId(w)}`;
}

function uniqueVar(base: string, used: Set<string>): string {
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let n = 2;
  while (used.has(`${base}${n}`)) n++;
  const u = `${base}${n}`;
  used.add(u);
  return u;
}

function buildWordSegments(
  code: string,
  timedWords: TimedWord[] | undefined
): WordCodeSegment[] | undefined {
  if (!timedWords || timedWords.length === 0) return undefined;
  const lowerCode = code.toLowerCase();
  const segments: WordCodeSegment[] = [];
  let cursor = 0;

  for (let i = 0; i < timedWords.length; i++) {
    const tw = timedWords[i];
    const norm = stripDiacritics(tw.text).toLowerCase().replace(/[^a-z0-9-]/g, "");
    const under = norm.replace(/-/g, "_");
    let found = -1;
    let len = 0;

    if (norm) {
      const a = lowerCode.indexOf(norm, cursor);
      const b = under !== norm ? lowerCode.indexOf(under, cursor) : -1;
      if (a !== -1 && (b === -1 || a <= b)) {
        found = a;
        len = norm.length;
      } else if (b !== -1) {
        found = b;
        len = under.length;
      }
    }

    const startChar = cursor;
    let endChar: number;
    if (i === timedWords.length - 1) {
      endChar = code.length;
    } else if (found !== -1) {
      endChar = found + len;
      if (code[endChar] === '"') endChar += 1;
    } else {
      const rem = timedWords.length - i;
      endChar = Math.min(code.length, cursor + Math.max(1, Math.floor((code.length - cursor) / rem)));
    }

    segments.push({
      startChar,
      endChar: Math.max(startChar, endChar),
      startTime: tw.startTime,
      duration: tw.duration,
    });
    cursor = Math.max(cursor, endChar);
  }
  return segments;
}

function uniqueParams(words: WordToken[], prefix = ""): string {
  const seen = new Map<string, number>();
  return words
    .map((w) => {
      const base = toId(w);
      const c = seen.get(base) ?? 0;
      seen.set(base, c + 1);
      return `${prefix}${c === 0 ? base : `${base}${c + 1}`}`;
    })
    .join(", ");
}

function generateLineForLanguage(
  lang: LanguageId,
  words: WordToken[],
  lineIdx: number,
  isFirst: boolean,
  isLast: boolean,
  fnName: string,
  squiggles: Set<string>,
  usedVars: Set<string>
): { code: string; kind: string; indent: number } {
  const w0 = words[0];
  const rest = words.slice(1);
  const mid = Math.max(1, Math.floor(words.length / 2));
  const pattern = (lineIdx - 1) % 8;

  if (words.length <= 2 && !isFirst && !isLast) {
    const cmt = lang === "python" || lang === "bash" ? "#" : "//";
    return { code: `${cmt} ${words.map((w) => w.raw).join(" ")}`, kind: "comment", indent: 1 };
  }

  // --- TYPESCRIPT & JAVASCRIPT ---
  if (lang === "typescript" || lang === "javascript") {
    if (isFirst) {
      return {
        code: `export async function ${fnName}(${uniqueParams(words)}) {`,
        kind: "fnDecl",
        indent: 0,
      };
    }
    if (isLast) {
      const args = rest.map((w) => fmtVal(w, squiggles)).join(", ");
      return { code: `return ${toId(w0)}(${args});`, kind: "return", indent: 1 };
    }
    switch (pattern) {
      case 0: {
        const chain = words.slice(0, Math.max(1, words.length - 2)).map(toId).join(".");
        const args = words.slice(Math.max(1, words.length - 2)).map((w) => fmtVal(w, squiggles)).join(", ");
        return { code: `${chain}(${args});`, kind: "chain", indent: 1 };
      }
      case 1: {
        const v = uniqueVar(toId(w0), usedVars);
        const vals = rest.map((w) => fmtVal(w, squiggles)).join(", ");
        return { code: `const [${v}] = [${vals}];`, kind: "destructure", indent: 1 };
      }
      case 2: {
        const v = uniqueVar(toId(w0), usedVars);
        const props = rest.map((w, i) => {
          const val = fmtVal(w, squiggles);
          const k = toId(w);
          if (val.startsWith('"')) return `${k}: ${val}`;
          const dup = rest.slice(0, i).some((p) => toId(p) === k);
          return dup ? `${k}_${i + 1}: ${val}` : k;
        });
        return { code: `let ${v} = { ${props.join(", ")} };`, kind: "object", indent: 1 };
      }
      case 3: {
        const left = words.slice(0, mid).map(toId).join(".");
        const right = words.slice(mid).map((w) => fmtVal(w, squiggles)).join(", ");
        return { code: `await (${left} && ${toId(words[mid] ?? w0)}(${right}));`, kind: "await", indent: 1 };
      }
      case 4: {
        const a = words.slice(0, mid).map(toId).join(".");
        const b = words.slice(mid).map((w) => fmtVal(w, squiggles)).join(", ");
        return { code: `${toId(w0)} ? ${a}() : [${b}];`, kind: "ternary", indent: 1 };
      }
      case 5: {
        const args = rest.map((w) => fmtVal(w, squiggles)).join(", ");
        return { code: `${toId(w0)}(() => [${args}]);`, kind: "arrow", indent: 1 };
      }
      case 6: {
        const cond = words.slice(0, mid).map(toId).join(".");
        const body = words.slice(mid).map((w) => fmtVal(w, squiggles)).join(", ");
        return { code: `if (${cond}) { ${toId(words[mid] ?? w0)}(${body}); }`, kind: "ifInline", indent: 1 };
      }
      default: {
        const arr = words.slice(0, mid).map((w) => fmtVal(w, squiggles)).join(", ");
        const tail = words.slice(mid).map((w) => fmtVal(w, squiggles)).join(", ");
        return { code: `[${arr}].map(() => (${tail}));`, kind: "map", indent: 1 };
      }
    }
  }

  // --- PYTHON ---
  if (lang === "python") {
    if (isFirst) {
      return { code: `async def ${fnName}(${uniqueParams(words)}):`, kind: "def", indent: 0 };
    }
    if (isLast) {
      const args = rest.map((w) => fmtVal(w, squiggles)).join(", ");
      return { code: `return ${toId(w0)}(${args})`, kind: "return", indent: 1 };
    }
    switch (pattern) {
      case 0:
        return { code: `${words.slice(0, -1).map(toId).join(".")}(${fmtVal(words[words.length - 1], squiggles)})`, kind: "call", indent: 1 };
      case 1:
        return { code: `${toId(w0)} = [${rest.map((w) => fmtVal(w, squiggles)).join(", ")}]`, kind: "list", indent: 1 };
      case 2:
        return { code: `await ${toId(w0)}(${rest.map((w) => fmtVal(w, squiggles)).join(", ")})`, kind: "await", indent: 1 };
      case 3:
        return { code: `if ${words.slice(0, mid).map(toId).join(" and ")}: ${toId(words[mid] ?? w0)}(${words.slice(mid + 1).map((w) => fmtVal(w, squiggles)).join(", ")})`, kind: "if", indent: 1 };
      case 4:
        return { code: `${toId(w0)} = {${rest.map((w) => `"${toId(w)}": ${fmtVal(w, squiggles)}`).slice(0, 3).join(", ")}}`, kind: "dict", indent: 1 };
      case 5:
        return { code: `[${toId(w0)} for ${toId(rest[0] ?? w0)} in (${rest.slice(1).map((w) => fmtVal(w, squiggles)).join(", ")})]`, kind: "comp", indent: 1 };
      case 6:
        return { code: `yield (${words.map((w) => fmtVal(w, squiggles)).join(", ")})`, kind: "yield", indent: 1 };
      default:
        return { code: `${toId(w0)} = lambda: (${rest.map((w) => fmtVal(w, squiggles)).join(", ")})`, kind: "lambda", indent: 1 };
    }
  }

  // --- PHP ---
  if (lang === "php") {
    if (isFirst) {
      return { code: `function ${fnName}(${uniqueParams(words, "$")}) {`, kind: "fn", indent: 0 };
    }
    if (isLast) {
      const args = rest.map((w) => fmtVal(w, squiggles, "$")).join(", ");
      return { code: `return ${toId(w0)}(${args});`, kind: "return", indent: 1 };
    }
    switch (pattern) {
      case 0:
        return { code: `$${words.slice(0, -1).map(toId).join("->")}(${fmtVal(words[words.length - 1], squiggles, "$")});`, kind: "arrow", indent: 1 };
      case 1:
        return { code: `$${toId(w0)} = [${rest.map((w) => fmtVal(w, squiggles, "$")).join(", ")}];`, kind: "array", indent: 1 };
      case 2:
        return { code: `echo ${words.map((w) => fmtVal(w, squiggles, "$")).join(" . ")};`, kind: "echo", indent: 1 };
      case 3:
        return { code: `if ($${toId(w0)}) { ${toId(rest[0] ?? w0)}(${rest.slice(1).map((w) => fmtVal(w, squiggles, "$")).join(", ")}); }`, kind: "if", indent: 1 };
      case 4:
        return { code: `$${toId(w0)} = fn() => [${rest.map((w) => fmtVal(w, squiggles, "$")).join(", ")}];`, kind: "closure", indent: 1 };
      case 5:
        return { code: `match ($${toId(w0)}) { default => ${toId(rest[0] ?? w0)}(${rest.slice(1).map((w) => fmtVal(w, squiggles, "$")).join(", ")}) };`, kind: "match", indent: 1 };
      case 6:
        return { code: `new ${toId(w0).charAt(0).toUpperCase() + toId(w0).slice(1)}(${rest.map((w) => fmtVal(w, squiggles, "$")).join(", ")});`, kind: "new", indent: 1 };
      default:
        return { code: `$${toId(w0)} ??= ${rest.map((w) => fmtVal(w, squiggles, "$")).join(" ?? ")};`, kind: "nullish", indent: 1 };
    }
  }

  // --- C++ ---
  if (lang === "cpp") {
    if (isFirst) {
      const params = words.map((w) => `auto ${toId(w)}`).join(", ");
      return { code: `auto ${fnName}(${params}) {`, kind: "fn", indent: 0 };
    }
    if (isLast) {
      const args = rest.map((w) => fmtVal(w, squiggles)).join(", ");
      return { code: `return ${toId(w0)}(${args});`, kind: "return", indent: 1 };
    }
    switch (pattern) {
      case 0:
        return { code: `${words.slice(0, -1).map(toId).join("->")}(${fmtVal(words[words.length - 1], squiggles)});`, kind: "ptr", indent: 1 };
      case 1:
        return { code: `auto ${uniqueVar(toId(w0), usedVars)} = { ${rest.map((w) => fmtVal(w, squiggles)).join(", ")} };`, kind: "initList", indent: 1 };
      case 2:
        return { code: `std::cout << ${words.map((w) => fmtVal(w, squiggles)).join(" << ")};`, kind: "stream", indent: 1 };
      case 3:
        return { code: `if (${toId(w0)}) { ${toId(rest[0] ?? w0)}(${rest.slice(1).map((w) => fmtVal(w, squiggles)).join(", ")}); }`, kind: "if", indent: 1 };
      case 4:
        return { code: `const auto ${uniqueVar(toId(w0), usedVars)} = [&]() { return ${rest.map((w) => fmtVal(w, squiggles)).join(", ")}; };`, kind: "lambda", indent: 1 };
      case 5:
        return { code: `std::${toId(w0)}(${rest.map((w) => fmtVal(w, squiggles)).join(", ")});`, kind: "ns", indent: 1 };
      case 6:
        return { code: `${toId(w0)} ? ${toId(rest[0] ?? w0)}() : ${toId(rest[1] ?? w0)}(${rest.slice(2).map((w) => fmtVal(w, squiggles)).join(", ")});`, kind: "ternary", indent: 1 };
      default:
        return { code: `auto [${uniqueVar(toId(w0), usedVars)}] = std::tuple(${rest.map((w) => fmtVal(w, squiggles)).join(", ")});`, kind: "tuple", indent: 1 };
    }
  }

  // --- RUST ---
  if (lang === "rust") {
    if (isFirst) {
      return { code: `pub async fn ${fnName}(${uniqueParams(words)}) {`, kind: "fn", indent: 0 };
    }
    if (isLast) {
      const args = rest.map((w) => fmtVal(w, squiggles)).join(", ");
      return { code: `return ${toId(w0)}(${args});`, kind: "return", indent: 1 };
    }
    switch (pattern) {
      case 0:
        return { code: `${words.slice(0, -1).map(toId).join(".")}(${fmtVal(words[words.length - 1], squiggles)}).await;`, kind: "await", indent: 1 };
      case 1:
        return { code: `let ${toId(w0)} = vec![${rest.map((w) => fmtVal(w, squiggles)).join(", ")}];`, kind: "vec", indent: 1 };
      case 2:
        return { code: `match ${toId(w0)} { _ => ${toId(rest[0] ?? w0)}(${rest.slice(1).map((w) => fmtVal(w, squiggles)).join(", ")}) };`, kind: "match", indent: 1 };
      case 3:
        return { code: `if let Some(${toId(w0)}) = ${toId(rest[0] ?? w0)}(${rest.slice(1).map((w) => fmtVal(w, squiggles)).join(", ")}) {}`, kind: "ifLet", indent: 1 };
      case 4:
        return { code: `let mut ${toId(w0)} = (${rest.map((w) => fmtVal(w, squiggles)).join(", ")});`, kind: "tuple", indent: 1 };
      case 5:
        return { code: `${toId(w0)}::${toId(rest[0] ?? w0)}(${rest.slice(1).map((w) => fmtVal(w, squiggles)).join(", ")});`, kind: "path", indent: 1 };
      case 6:
        return { code: `Ok((${words.map((w) => fmtVal(w, squiggles)).join(", ")}));`, kind: "ok", indent: 1 };
      default:
        return { code: `move || ${toId(w0)}(${rest.map((w) => fmtVal(w, squiggles)).join(", ")});`, kind: "closure", indent: 1 };
    }
  }

  // --- BASH ---
  if (isFirst) {
    return { code: `function ${fnName}() { # ${words.map(toId).join(" ")}`, kind: "fn", indent: 0 };
  }
  if (isLast) {
    return { code: `echo ${words.map((w) => fmtVal(w, squiggles, "$")).join(" ")} && return 0`, kind: "return", indent: 1 };
  }
  switch (pattern) {
    case 0:
      return { code: `local ${toId(w0)}=(${rest.map((w) => fmtVal(w, squiggles)).join(" ")})`, kind: "local", indent: 1 };
    case 1:
      return { code: `echo ${words.map((w) => fmtVal(w, squiggles, "$")).join(" | ")}`, kind: "pipe", indent: 1 };
    case 2:
      return { code: `if [[ $${toId(w0)} ]]; then ${toId(rest[0] ?? w0)} ${rest.slice(1).map((w) => fmtVal(w, squiggles)).join(" ")}; fi`, kind: "if", indent: 1 };
    case 3:
      return { code: `${words.slice(0, mid).map(toId).join(" && ")} && ${words.slice(mid).map((w) => fmtVal(w, squiggles)).join(" ")}`, kind: "and", indent: 1 };
    case 4:
      return { code: `export ${toId(w0).toUpperCase()}="${rest.map((w) => w.raw).join(" ")}"`, kind: "export", indent: 1 };
    case 5:
      return { code: `for ${toId(w0)} in ${rest.map((w) => fmtVal(w, squiggles)).join(" ")}; do :; done`, kind: "for", indent: 1 };
    default:
      return { code: `${toId(w0)} ${rest.map((w) => fmtVal(w, squiggles, "$")).join(" ")}`, kind: "cmd", indent: 1 };
  }
}

export function generateCodeLines(
  allLines: ParsedLyricLine[],
  options: {
    language: LanguageId;
    title: string;
    startLineNumber: number;
    endLineNumber: number;
  }
): { codeLines: CodeLineItem[]; clipStartSeconds: number; clipEndSeconds: number } {
  const { language, title, startLineNumber, endLineNumber } = options;
  if (allLines.length === 0) {
    return { codeLines: [], clipStartSeconds: 0, clipEndSeconds: 15 };
  }

  const startIdx = Math.max(0, Math.min(allLines.length - 1, startLineNumber - 1));
  const endIdx =
    endLineNumber > 0
      ? Math.max(startIdx, Math.min(allLines.length - 1, endLineNumber - 1))
      : allLines.length - 1;

  const sliced = allLines.slice(startIdx, endIdx + 1);
  const fnName = formatFunctionNameForLanguage(title, language);
  const usedVars = new Set<string>();
  const result: CodeLineItem[] = [];

  for (let i = 0; i < sliced.length; i++) {
    const line = sliced[i];
    const words = tokenizeWords(line.text);
    const squiggles = new Set<string>();
    const isFirst = i === 0;
    const isLast = i === sliced.length - 1;

    const gen =
      words.length > 0
        ? generateLineForLanguage(language, words, i, isFirst, isLast, fnName, squiggles, usedVars)
        : { code: `${language === "python" || language === "bash" ? "#" : "//"} ...`, kind: "comment", indent: 1 };

    const uniqueOpts = Array.from(new Set(words.map(toId))).slice(-3);

    result.push({
      displayLineNumber: i + 1,
      lyricLineNumber: line.lineNumber,
      startTime: line.startTime,
      duration: line.duration,
      indentLevel: gen.indent,
      code: gen.code,
      rawLyric: line.text,
      squiggleWords: Array.from(squiggles),
      templateKind: gen.kind,
      autocompleteOptions: uniqueOpts,
      wordSegments: buildWordSegments(gen.code, line.words),
    });
  }

  const lastSrc = sliced[sliced.length - 1];
  const lastWordEnd =
    lastSrc.words && lastSrc.words.length > 0
      ? lastSrc.words[lastSrc.words.length - 1].startTime +
        lastSrc.words[lastSrc.words.length - 1].duration
      : lastSrc.startTime + Math.min(lastSrc.duration, 4.0);

  // Tambahkan penutup blok "}" otomatis untuk bahasa ber-brace
  if (language !== "python" && result.length > 0) {
    result.push({
      displayLineNumber: result.length + 1,
      lyricLineNumber: null,
      startTime: lastWordEnd + 0.15,
      duration: 0.6,
      indentLevel: 0,
      code: "}",
      rawLyric: "",
      squiggleWords: [],
      templateKind: "close",
      autocompleteOptions: [],
      isAutoClosing: true,
    });
  }

  const clipStartSeconds = startIdx === 0 ? 0 : Math.max(0, sliced[0].startTime - 1.5);
  const clipEndSeconds = lastWordEnd + 0.9;

  return { codeLines: result, clipStartSeconds, clipEndSeconds };
}

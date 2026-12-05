import { EMOTIONAL_KEYWORDS, LANGUAGES } from "./languages";
import type { LanguageId } from "./types";

export interface HighlightToken {
  text: string;
  color: string;
  squiggle?: boolean;
}

export const SYNTAX_COLORS = {
  keyword: "#D977FF",
  function: "#38BDF8",
  variable: "#FB7185",
  string: "#FBBF24",
  bracket: "#FDE047",
  property: "#2DD4BF",
  operator: "#E2E8F0",
  punctuation: "#CBD5E1",
  number: "#FB923C",
  comment: "#6E7B91",
  plain: "#F1F5F9",
} as const;

const BRACKETS = new Set(["(", ")", "{", "}", "[", "]"]);
const OPERATORS = new Set([
  "&&", "||", "===", "!==", "==", "!=", "=>", "->", "::", "<<", "??", "??=", "=", "!", "?", ":", "|",
]);
const PUNCTUATION = new Set([".", ",", ";"]);

const TOKEN_PATTERN =
  /(\/\/.*$|#.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(\b\d+(?:\.\d+)?\b)|(\$?[A-Za-z_][A-Za-z0-9_]*)|(===|!==|==|!=|&&|\|\||=>|->|::|<<|\?\?=|\?\?)|([(){}\[\]])|([=!?:\.,;|])|(\s+)|(.)/gm;

function hasSquiggle(raw: string, squiggleWords: readonly string[]): boolean {
  const inner = raw.slice(1, -1).toLowerCase();
  if (!inner.trim()) return false;
  if (squiggleWords.length > 0) {
    return squiggleWords.some((w) => inner.includes(w.toLowerCase()));
  }
  return EMOTIONAL_KEYWORDS.some((k) => inner.includes(k));
}

export function tokenizeCodeLine(
  code: string,
  lang: LanguageId,
  squiggleWords: readonly string[] = []
): HighlightToken[] {
  const keywords = LANGUAGES[lang].keywords;
  const rawTokens: Array<{ text: string; kind: string }> = [];
  TOKEN_PATTERN.lastIndex = 0;

  let m: RegExpExecArray | null;
  while ((m = TOKEN_PATTERN.exec(code)) !== null) {
    const text = m[0];
    if (m[1]) rawTokens.push({ text, kind: "comment" });
    else if (m[2]) rawTokens.push({ text, kind: "string" });
    else if (m[3]) rawTokens.push({ text, kind: "number" });
    else if (m[4]) rawTokens.push({ text, kind: "ident" });
    else if (m[5]) rawTokens.push({ text, kind: "operator" });
    else if (m[6]) rawTokens.push({ text, kind: "bracket" });
    else if (m[7]) rawTokens.push({ text, kind: "symbol" });
    else if (m[8]) rawTokens.push({ text, kind: "space" });
    else rawTokens.push({ text, kind: "plain" });
  }

  const prevNonSpace = (idx: number) => {
    for (let j = idx - 1; j >= 0; j--) {
      if (rawTokens[j].kind !== "space") return rawTokens[j];
    }
    return null;
  };
  const nextNonSpace = (idx: number) => {
    for (let j = idx + 1; j < rawTokens.length; j++) {
      if (rawTokens[j].kind !== "space") return rawTokens[j];
    }
    return null;
  };

  return rawTokens.map((tok, idx): HighlightToken => {
    if (tok.kind === "comment") return { text: tok.text, color: SYNTAX_COLORS.comment };
    if (tok.kind === "string") {
      return {
        text: tok.text,
        color: SYNTAX_COLORS.string,
        squiggle: hasSquiggle(tok.text, squiggleWords),
      };
    }
    if (tok.kind === "number") return { text: tok.text, color: SYNTAX_COLORS.number };
    if (tok.kind === "bracket" || BRACKETS.has(tok.text)) {
      return { text: tok.text, color: SYNTAX_COLORS.bracket };
    }
    if (tok.kind === "operator" || OPERATORS.has(tok.text)) {
      return { text: tok.text, color: SYNTAX_COLORS.operator };
    }
    if (PUNCTUATION.has(tok.text)) return { text: tok.text, color: SYNTAX_COLORS.punctuation };

    if (tok.kind === "ident") {
      if (keywords.has(tok.text)) return { text: tok.text, color: SYNTAX_COLORS.keyword };
      const prev = prevNonSpace(idx);
      const next = nextNonSpace(idx);
      if (
        prev?.text === "function" ||
        prev?.text === "def" ||
        prev?.text === "fn" ||
        next?.text === "(" ||
        next?.text === "!"
      ) {
        return { text: tok.text, color: SYNTAX_COLORS.function };
      }
      if (prev?.text === "." || prev?.text === "->" || prev?.text === "::") {
        return { text: tok.text, color: SYNTAX_COLORS.property };
      }
      return { text: tok.text, color: SYNTAX_COLORS.variable };
    }
    return { text: tok.text, color: SYNTAX_COLORS.plain };
  });
}

export function sliceHighlightTokens(
  tokens: readonly HighlightToken[],
  visibleChars: number
): HighlightToken[] {
  if (visibleChars <= 0) return [];
  let rem = visibleChars;
  const out: HighlightToken[] = [];
  for (const tok of tokens) {
    if (rem <= 0) break;
    if (tok.text.length <= rem) {
      out.push(tok);
      rem -= tok.text.length;
    } else {
      out.push({ ...tok, text: tok.text.slice(0, rem) });
      rem = 0;
    }
  }
  return out;
}

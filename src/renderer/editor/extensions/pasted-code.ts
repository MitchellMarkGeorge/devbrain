/**
 * Whether pasted plain text is code or logs, to paste as a code block rather than a paragraph per
 * line (clipboard.ts). It errs towards prose: text is code only when its lines say so.
 *
 * - JSON that parses (an object or an array over several lines): code, in `json`.
 * - A stack trace (two frames or more), a shell session (it starts at a `$ ` prompt), log lines
 *   (most start with a timestamp or a level): code, with no language.
 * - Otherwise by its lines. A line is a strong sign when it is shaped as only code is: it ends
 *   with `{`, `;` or an opening bracket, is only closing brackets, a `//` comment, an assignment,
 *   a call, a tag. A weak sign also fits prose: `key: value`, `return …`.
 *   Text is code when half its lines are strong signs, or when it is indented and most lines are
 *   signs of either kind (YAML, a long object literal).
 *
 * A single line is never code here: it stays in the line it is pasted into. Markdown is weighed by
 * the caller, which knows `looksLikeMarkdown`: `markdownBlocks` says the text has lines markdown
 * reads as blocks (a `#` heading, a list, a quote), and then only strong signs count, and more of
 * them, so a markdown list of settings stays a list.
 */

export interface PastedCode {
  // the code block's language, only when it is certain
  language: string | null;
}

// a stack frame: JavaScript's and Java's "at …", Python's "File …, line n", Go's "file.go:12"
const STACK_FRAMES = [
  /^\s+at .+(?::\d+\)?|\(.+\)|<anonymous>)\s*$/,
  /^\s*File ".+", line \d+/,
  /^\s+\S+\.\w+:\d+(?: \+0x[0-9a-f]+)?\s*$/,
];

const LOG_LINES = [
  /^\[?\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/, // 2026-01-02 10:00:00, or ISO
  /^\[?\d{2}:\d{2}:\d{2}[.,]\d{3}\b/, // 10:00:00.123
  /^\s*\[(?:INFO|WARN|WARNING|ERROR|DEBUG|TRACE|FATAL)\]/i,
  /^(?:INFO|WARN|WARNING|ERROR|DEBUG|TRACE|FATAL)[: ]\s*\S/,
  /^npm (?:ERR!|WARN|error|warn)\b/,
];

const STRONG_SIGNS = [
  /[{;]\s*$/, // ends a statement or opens a block
  /(?:[([]|=>|->)\s*$/, // opens a bracket or a body
  /^\s*[}\])]+[;,]?\s*$/, // only closing brackets
  /^\s*\}\s*(?:else|catch|finally)\b/,
  /^\s*(?:\/\/|\/\*|\*\/|#!|<!--)/, // a comment, a shebang
  /^\s*(?:if|for|while|switch|catch)\s*\(.*\)/,
  /^\s*(?:def|class)\s+\w+.*:\s*$/,
  /^\s*import\s.*\bfrom\s+['"]/,
  /^\s*from\s+[\w.]+\s+import\s/,
  /^\s*#include\s*[<"]/,
  // an assignment to one name: `const a = 1`, `self.x += 2`, `total: number = 0`
  /^\s*(?:(?:const|let|var|val|final|export|public|private|static)\s+)*[\w.$[\]'"]+(?::\s*[\w<>[\], |]+)?\s*[-+*/|&]?=\s*\S/,
  /^\s*(?:await\s+)?[\w.$]+\(.*\)\s*$/, // a call alone on its line
  /^\s*<\/?[A-Za-z][\w:.-]*(?:\s[^>]*)?\/?>/, // a tag
  /^\$ \S/, // a shell prompt
  ...STACK_FRAMES,
  ...LOG_LINES,
];

const WEAK_SIGNS = [
  /^\s*["']?[\w.-]+["']?\s*:(?:\s+\S.*)?$/, // key: value, or key:
  /^\s*(?:return|raise|yield|await|throw|pass|break|continue|else|try|except|finally)\b/,
];

const matchesAny = (signs: RegExp[], line: string) => signs.some((sign) => sign.test(line));
const share = (count: number, of: number) => count / of;

function isJson(text: string): boolean {
  const trimmed = text.trim();
  if (!/^[{[][\s\S]*[}\]]$/.test(trimmed)) return false;
  try {
    return typeof JSON.parse(trimmed) === 'object';
  } catch {
    return false;
  }
}

export function detectPastedCode(
  text: string,
  { markdownBlocks = false }: { markdownBlocks?: boolean } = {},
): PastedCode | null {
  const lines = text.split(/\r\n?|\n/).filter((line) => line.trim() !== '');
  if (lines.length < 2) return null;

  if (isJson(text)) return { language: 'json' };

  const count = (signs: RegExp[]) => lines.filter((line) => matchesAny(signs, line)).length;
  if (count(STACK_FRAMES) >= 2) return { language: null };
  if (/^\$ \S/.test(lines[0])) return { language: null };
  if (share(count(LOG_LINES), lines.length) >= 0.6) return { language: null };

  const strong = count(STRONG_SIGNS);
  if (markdownBlocks) {
    return strong >= 2 && share(strong, lines.length) >= 0.6 ? { language: null } : null;
  }
  if (strong >= 2 && share(strong, lines.length) >= 0.5) return { language: null };

  const signs = lines.filter(
    (line) => matchesAny(STRONG_SIGNS, line) || matchesAny(WEAK_SIGNS, line),
  ).length;
  const indented = lines.some((line) => /^(?: {2,}|\t)/.test(line));
  if (indented && lines.length >= 3 && share(signs, lines.length) >= 0.6) return { language: null };
  return null;
}

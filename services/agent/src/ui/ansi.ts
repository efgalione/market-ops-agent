/**
 * Lightweight zero-dependency ANSI color helpers for CLI and smoke-test readability.
 * Respects NO_COLOR and non-TTY environments unless FORCE_COLOR=1 is set.
 */

function colorsEnabled(): boolean {
  if (process.env.NO_COLOR !== undefined) {
    return false;
  }
  if (process.env.FORCE_COLOR === "1") {
    return true;
  }
  return Boolean(process.stdout.isTTY || process.stderr.isTTY);
}

function wrap(code: string, text: string): string {
  if (!colorsEnabled()) {
    return text;
  }
  return `\x1b[${code}m${text}\x1b[0m`;
}

export const ansi = {
  bold: (text: string) => wrap("1", text),
  dim: (text: string) => wrap("2", text),
  red: (text: string) => wrap("31", text),
  green: (text: string) => wrap("32", text),
  yellow: (text: string) => wrap("33", text),
  cyan: (text: string) => wrap("36", text),
};

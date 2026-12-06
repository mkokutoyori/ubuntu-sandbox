export interface LineEdit {
  readonly inserted: string;
  readonly anchor: number;
}

const IDENTIFIER_CHARACTERS = '\\p{L}\\p{N}_$#';
const OPENING_CHARACTER = new RegExp(`[${IDENTIFIER_CHARACTERS}.]$`, 'u');
const TRAILING_IDENTIFIER = new RegExp(`[${IDENTIFIER_CHARACTERS}]*$`, 'u');

export function opensCompletion(inserted: string): boolean {
  return OPENING_CHARACTER.test(inserted);
}

export function completedWordStart(line: string, caret: number): number {
  const before = line.slice(0, caret);
  return before.length - (TRAILING_IDENTIFIER.exec(before)?.[0].length ?? 0);
}

const LINE_REWRITING_KEYS: ReadonlySet<string> = new Set(['Tab', 'Enter', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown']);

export function rewritesLine(e: { readonly key: string; readonly ctrlKey: boolean; readonly altKey: boolean; readonly metaKey: boolean }): boolean {
  if (LINE_REWRITING_KEYS.has(e.key) || e.metaKey) return true;
  return e.ctrlKey && !e.altKey;
}

function insertionAt(previous: string, line: string, at: number): LineEdit | null {
  const length = line.length - previous.length;
  if (at < 0 || at > previous.length) return null;
  if (line.slice(0, at) !== previous.slice(0, at) || line.slice(at + length) !== previous.slice(at)) return null;
  return { inserted: line.slice(at, at + length), anchor: at + length };
}

function deletionAt(previous: string, line: string, from: number): LineEdit | null {
  const length = previous.length - line.length;
  if (from < 0 || from + length > previous.length) return null;
  return previous.slice(0, from) + previous.slice(from + length) === line ? { inserted: '', anchor: from } : null;
}

function firstDifference(previous: string, line: string): number {
  let index = 0;
  while (index < previous.length && index < line.length && previous[index] === line[index]) index++;
  return index;
}

export function describeLineEdit(previous: string, previousCaret: number, line: string): LineEdit | null {
  const delta = line.length - previous.length;
  if (delta > 0) {
    return insertionAt(previous, line, previousCaret) ?? insertionAt(previous, line, firstDifference(previous, line));
  }
  if (delta < 0) {
    return deletionAt(previous, line, previousCaret + delta)
      ?? deletionAt(previous, line, previousCaret)
      ?? deletionAt(previous, line, firstDifference(previous, line));
  }
  return null;
}

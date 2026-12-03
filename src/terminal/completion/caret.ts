const WORD_BREAK = /[\s;,()'"]/;

export function wordEndAt(line: string, cursor: number): number {
  let end = Math.min(cursor, line.length);
  while (end < line.length && !WORD_BREAK.test(line[end])) end++;
  return end;
}

export function beforeCaret(line: string, cursor: number): string {
  return line.slice(0, Math.min(cursor, line.length));
}

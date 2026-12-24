export interface PairEdit {
  readonly value: string;
  readonly caret: number;
}

const CLOSERS: Readonly<Record<string, string>> = { '(': ')', "'": "'", '"': '"' };

const insideString = (before: string): boolean => (before.match(/'/g)?.length ?? 0) % 2 === 1;

function emptyPairDeletion(previous: string, value: string, caret: number): PairEdit | null {
  const opener = previous[caret];
  if (opener === undefined || CLOSERS[opener] === undefined || previous[caret + 1] !== CLOSERS[opener]) return null;
  if (value !== previous.slice(0, caret) + previous.slice(caret + 1)) return null;
  return { value: previous.slice(0, caret) + previous.slice(caret + 2), caret };
}

export function autoPair(previous: string, value: string, caret: number): PairEdit | null {
  if (value.length === previous.length - 1) return emptyPairDeletion(previous, value, caret);
  if (value.length !== previous.length + 1 || caret < 1) return null;
  if (previous.slice(0, caret - 1) + previous.slice(caret - 1) !== previous || value.slice(0, caret - 1) + value.slice(caret) !== previous) return null;
  const typed = value[caret - 1];
  const after = value.slice(caret);
  const before = value.slice(0, caret - 1);
  const closer = Object.values(CLOSERS).includes(typed) ? typed : null;
  if (closer !== null && after.startsWith(closer) && previous.length > caret - 1 && previous[caret - 1] === closer && typed !== '(') {
    if (typed === ')' || (typed === "'" && insideString(before)) || typed === '"') return { value: previous, caret };
  }
  const wanted = CLOSERS[typed];
  if (wanted === undefined || typed === ')') return null;
  const previousChar = before[before.length - 1] ?? '';
  if (typed === '(') return after === '' || /^[\s),]/.test(after) ? { value: `${before}()${after}`, caret } : null;
  if (typed === "'") {
    if (insideString(before) || /[A-Za-z0-9_]/.test(previousChar)) return null;
    return after === '' || /^[\s),;]/.test(after) ? { value: `${before}''${after}`, caret } : null;
  }
  if (/[A-Za-z0-9_]/.test(previousChar) || (before.match(/"/g)?.length ?? 0) % 2 === 1) return null;
  return after === '' || /^[\s),;.]/.test(after) ? { value: `${before}""${after}`, caret } : null;
}

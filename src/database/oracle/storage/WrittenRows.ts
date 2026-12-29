import { fileTextByteLength } from '@/crypto/encoding';

const ROWS_AT_A_TIME = 1_000;
const BRACKETS = 2;

export interface WrittenBytes {
  readonly plain: number;
  readonly quoted: number;
}

const measured = new WeakMap<object, WrittenBytes>();

export function writtenBytes(text: string): WrittenBytes {
  return { plain: fileTextByteLength(text), quoted: fileTextByteLength(JSON.stringify(text)) - BRACKETS };
}

export function writtenBytesOfRows(rows: readonly (readonly unknown[])[]): WrittenBytes {
  const known = measured.get(rows);
  if (known !== undefined) return known;
  let [plain, quoted] = [BRACKETS, BRACKETS];
  for (let from = 0; from < rows.length; from += ROWS_AT_A_TIME) {
    const part = writtenBytes(JSON.stringify(rows.slice(from, from + ROWS_AT_A_TIME)).slice(1, -1));
    const separator = Math.min(from, 1);
    plain += separator + part.plain;
    quoted += separator + part.quoted;
  }
  measured.set(rows, { plain, quoted });
  return { plain, quoted };
}

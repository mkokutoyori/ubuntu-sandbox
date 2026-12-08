const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const ROWS_PER_BLOCK = 100;
const FIRST_BLOCK = 128;
const DATA_FILE = 1;

function base64(value: number, width: number): string {
  let rest = value;
  let out = '';
  for (let position = 0; position < width; position++) {
    out = ALPHABET[rest % 64] + out;
    rest = Math.floor(rest / 64);
  }
  return out;
}

export function encodeRowid(dataObjectId: number, serial: number): string {
  const block = FIRST_BLOCK + Math.floor((serial - 1) / ROWS_PER_BLOCK);
  const slot = (serial - 1) % ROWS_PER_BLOCK;
  return base64(dataObjectId, 6) + base64(DATA_FILE, 3) + base64(block, 6) + base64(slot, 3);
}

export interface RowidParts {
  readonly objectId: number;
  readonly fileNumber: number;
  readonly blockNumber: number;
  readonly rowNumber: number;
}

export function decodeRowid(text: string): RowidParts | null {
  if (!/^[A-Za-z0-9+/]{18}$/.test(text)) return null;
  const read = (from: number, width: number): number => [...text.slice(from, from + width)].reduce((value, char) => value * 64 + ALPHABET.indexOf(char), 0);
  const parts = { objectId: read(0, 6), fileNumber: read(6, 3), blockNumber: read(9, 6), rowNumber: read(15, 3) };
  return parts.objectId === 0 || parts.fileNumber === 0 ? null : parts;
}

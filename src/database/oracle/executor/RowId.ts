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

const RESTRICTED_ROWID = /^([0-9A-Fa-f]{8})\.([0-9A-Fa-f]{4})\.([0-9A-Fa-f]{4})$/;

export function rowidFormat(text: string): 0 | 1 | null {
  if (RESTRICTED_ROWID.test(text)) return 0;
  return decodeRowid(text) === null ? null : 1;
}

export function composeExtendedRowid(parts: RowidParts): string {
  return base64(parts.objectId, 6) + base64(parts.fileNumber, 3) + base64(parts.blockNumber, 6) + base64(parts.rowNumber, 3);
}

export function composeRestrictedRowid(parts: RowidParts): string {
  const hex = (value: number, width: number): string => value.toString(16).toUpperCase().padStart(width, '0');
  return `${hex(parts.blockNumber, 8)}.${hex(parts.rowNumber, 4)}.${hex(parts.fileNumber, 4)}`;
}

export function restrictedRowidParts(text: string): RowidParts | null {
  const found = RESTRICTED_ROWID.exec(text);
  return found === null ? null : { objectId: 0, blockNumber: parseInt(found[1], 16), rowNumber: parseInt(found[2], 16), fileNumber: parseInt(found[3], 16) };
}

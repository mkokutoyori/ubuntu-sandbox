const OTV_PORT = 8472;
const HEADER_BYTES = 8;
const INVALID = ' (invalid)';
const TRUNCATED = ' [|otv]';

export function isOtvPort(port: number): boolean {
  return port === OTV_PORT;
}

export function otvText(bytes: readonly number[], length: number, printInner: (inner: readonly number[], innerLength: number) => string): string {
  let text = 'OTV, ';
  if (length < HEADER_BYTES) {
    text += `[length ${length} < ${HEADER_BYTES}]${INVALID}`;
    return length > bytes.length ? text + TRUNCATED : text;
  }
  if (bytes.length < 1) return text + TRUNCATED;
  const flags = bytes[0];
  text += `flags [${(flags & 0x08) !== 0 ? 'I' : '.'}] (0x${flags.toString(16).padStart(2, '0')}), `;
  if (bytes.length < 4) return text + TRUNCATED;
  text += `overlay ${(bytes[1] << 16) | (bytes[2] << 8) | bytes[3]}, `;
  if (bytes.length < 7) return text + TRUNCATED;
  text += `instance ${(bytes[4] << 16) | (bytes[5] << 8) | bytes[6]}\n`;
  if (bytes.length < 8) return text + TRUNCATED;
  return text + printInner(bytes.slice(HEADER_BYTES), length - HEADER_BYTES);
}

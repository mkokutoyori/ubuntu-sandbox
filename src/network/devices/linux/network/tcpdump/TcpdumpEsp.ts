const HEADER_BYTES = 8;
const TRUNCATED = ' [|esp]';

export function espText(bytes: readonly number[], length: number): string {
  if (bytes.length <= HEADER_BYTES) return TRUNCATED;
  const spi = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
  const sequence = ((bytes[4] << 24) | (bytes[5] << 16) | (bytes[6] << 8) | bytes[7]) >>> 0;
  return `ESP(spi=0x${spi.toString(16).padStart(8, '0')},seq=0x${sequence.toString(16)}), length ${length}`;
}

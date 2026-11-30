import { internetChecksum } from '@/network/layers/transport/L4Checksum';

export const MOBILE_PROTOCOL = 55;

const MOBILE_SIZE = 8;
const OLD_SOURCE_PRESENT = 0x0080;
const TRUNCATED = ' [|mobile]';

function dotted(bytes: readonly number[], at: number): string {
  return `${bytes[at]}.${bytes[at + 1]}.${bytes[at + 2]}.${bytes[at + 3]}`;
}

export function mobileText(bytes: readonly number[], length: number, verbose: number, host: (address: string) => string): string {
  if (length < MOBILE_SIZE || bytes.length < MOBILE_SIZE) return TRUNCATED;
  const protocol = (bytes[0] << 8) | bytes[1];
  const stored = (bytes[2] << 8) | bytes[3];
  const oldSource = (protocol & OLD_SOURCE_PRESENT) !== 0;
  let text = 'mobile: ';
  if (oldSource) {
    text += '[S] ';
    if (verbose) text += `${host(dotted(bytes, 8))} `;
  } else {
    text += '[] ';
  }
  if (verbose) text += `> ${host(dotted(bytes, 4))} (oproto=${protocol >> 8})`;
  const covered = bytes.slice(0, oldSource ? 12 : 8);
  while (covered.length < (oldSource ? 12 : 8)) covered.push(0);
  if (internetChecksum(covered) !== 0) text += ` (bad checksum ${stored})`;
  return text;
}

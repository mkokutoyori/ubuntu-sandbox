import { unsignedRelativeTime } from './TcpdumpTime';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

export const AUTORP_PORT = 496;
const TRUNCATED = ' [|cisco_autorp]';
const HEADER_BYTES = 8;
const ENTRY_BYTES = 6;
const PIM_VERSIONS: readonly string[] = [' PIMv?', ' PIMv1', ' PIMv2', ' PIMv1+2'];

function twoDigits(value: number): string {
  return value.toString(16).padStart(2, '0');
}

export function autorpText(bytes: readonly number[], length: number, name: (address: string) => string): string {
  if (length < HEADER_BYTES) return TRUNCATED;
  const u8 = (at: number): number => {
    if (at >= bytes.length) throw new LongjmpTruncated();
    return bytes[at];
  };
  const u16 = (at: number): number => (u8(at) << 8) | u8(at + 1);
  const dotted = (at: number): string => name(`${u8(at)}.${u8(at + 1)}.${u8(at + 2)}.${u8(at + 3)}`);
  let out = ' auto-rp ';
  try {
    const type = u8(0);
    out += type === 0x11 ? 'candidate-advert' : type === 0x12 ? 'mapping' : `type-0x${twoDigits(type)}`;
    let rps = u8(1);
    out += ' Hold ';
    const hold = u16(2);
    out += hold !== 0 ? unsignedRelativeTime(hold) : 'FOREVER';
    let at = HEADER_BYTES;
    let left = length - HEADER_BYTES;
    while (rps !== 0) {
      if (left < 4) return out + TRUNCATED;
      out += ` RP ${dotted(at)}`;
      at += 4;
      left -= 4;
      if (left < 1) return out + TRUNCATED;
      out += PIM_VERSIONS[u8(at) & 0x3];
      if (u8(at) & 0xfc) out += ` [rsvd=0x${twoDigits(u8(at) & 0xfc)}]`;
      at += 1;
      left -= 1;
      if (left < 1) return out + TRUNCATED;
      let entries = u8(at);
      at += 1;
      left -= 1;
      let separator = ' ';
      while (entries !== 0) {
        if (left < ENTRY_BYTES) return out + TRUNCATED;
        out += `${separator}${u8(at) & 1 ? '!' : ''}${dotted(at + 2)}/${u8(at + 1)}`;
        if (u8(at) & 0x02) out += ' bidir';
        if (u8(at) & 0xfc) out += `[rsvd=0x${twoDigits(u8(at) & 0xfc)}]`;
        separator = ',';
        at += ENTRY_BYTES;
        left -= ENTRY_BYTES;
        entries--;
      }
      rps--;
    }
    return out;
  } catch (error) {
    if (error instanceof Truncated) return out + TRUNCATED;
    throw error;
  }
}

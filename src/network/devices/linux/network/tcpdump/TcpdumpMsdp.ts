export const MSDP_PORT = 639;
import { Truncated } from './TcpdumpTruncated';

const TRUNCATED = ' [|msdp]';
const MAXIMUM_TYPE = 7;

export function msdpText(
  bytes: readonly number[], length: number, verbose: number, host: (address: string) => string,
  printPacket: (packet: readonly number[], packetLength: number) => string,
): string {
  let text = ': msdp';
  const byteAt = (at: number): number => {
    if (at >= bytes.length) throw new Truncated();
    return bytes[at];
  };
  const u16 = (at: number): number => (byteAt(at) << 8) | byteAt(at + 1);
  try {
    let cursor = 0;
    let left = length;
    let type = byteAt(cursor);
    let len = u16(cursor + 1);
    if (len > 1500 || len < 3 || type === 0 || type > MAXIMUM_TYPE) return text + TRUNCATED;
    while (left !== 0) {
      type = byteAt(cursor);
      len = u16(cursor + 1);
      if (len > 1400 || verbose) text += ` [len ${len}]`;
      if (len < 3 || left < len) return text + TRUNCATED;
      cursor += 3;
      left -= 3;
      switch (type) {
        case 1:
        case 3: {
          const entries = byteAt(cursor);
          text += `${type === 1 ? ' SA' : ' SA-Response'} ${entries} entries`;
          if (entries * 12 + 8 < len) {
            text += ' [w/data]';
            if (verbose > 1) text += ` ${printPacket(bytes.slice(cursor + entries * 12 + 8 - 3), len - (entries * 12 + 8))}`;
          }
          break;
        }
        case 2:
          text += ` SA-Request for ${host(`${byteAt(cursor + 1)}.${byteAt(cursor + 2)}.${byteAt(cursor + 3)}.${byteAt(cursor + 4)}`)}`;
          break;
        case 4:
          text += ' Keepalive';
          if (len !== 3) text += `[len=${len}] `;
          break;
        case 5:
          text += ' Notification';
          break;
        default:
          text += ` [type=${type} len=${len}]`;
          break;
      }
      cursor += len - 3;
      left -= len - 3;
    }
  } catch (error) {
    if (error instanceof Truncated) return text + TRUNCATED;
    throw error;
  }
  return text;
}

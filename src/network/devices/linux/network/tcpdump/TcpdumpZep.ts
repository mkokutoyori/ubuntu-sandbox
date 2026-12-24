import type { TcpdumpOptions } from './TcpdumpCli';
import { formatLocalTime } from '../../system/SystemInfo';
import { hexAndAsciiLines, printableByte } from './TcpdumpHex';
import { ieee802154Inner } from './TcpdumpIeee802154';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

export const ZEP_PORT = 17754;

const JAN_1970 = 2208988800;
const FMAXINT = 4294967296;

function timestamp(read: (at: number, width: number) => number, at: number): string {
  const seconds = read(at, 4);
  const fraction = Math.fround(read(at + 4, 4));
  const fractionRatio = Math.fround(fraction / FMAXINT);
  const parts = Math.trunc(fractionRatio * 1000000000.0) >>> 0;
  let text = `${seconds >>> 0}.${String(parts | 0).padStart(9, '0')}`;
  if ((seconds | 0) !== 0) text += ` (${formatLocalTime('%Y/%m/%d %H:%M:%S', ((seconds | 0) - JAN_1970) * 1000)})`;
  return text;
}

export function zepText(payload: readonly number[], length: number, opt: TcpdumpOptions): string {
  const byte = (at: number): number => {
    if (at >= payload.length) throw new LongjmpTruncated();
    return payload[at];
  };
  const be = (at: number, width: number): number => {
    let value = 0;
    for (let index = 0; index < width; index++) value = value * 256 + byte(at + index);
    return value;
  };
  let text = 'ZEP';
  try {
    if (byte(0) !== 0x45 || byte(1) !== 0x58) return `${text} [Preamble Code: ${printableByte(byte(0))}${printableByte(byte(1))}] (invalid)`;
    const version = byte(2);
    text += `v${version} `;
    let position = 0;
    let remaining = length;
    let innerLength = 0;
    if (version === 1) {
      if (remaining < 16) return `${text} (invalid)`;
      text += `Channel ID ${byte(3)}, Device ID 0x${be(4, 2).toString(16).padStart(4, '0')}, `;
      text += byte(6) !== 0 ? 'CRC, ' : `LQI ${byte(7)}, `;
      innerLength = byte(15);
      text += `inner len = ${innerLength}`;
      position = 16;
      remaining -= 16;
    } else if (byte(3) === 2) {
      if (remaining < 8) return `${text} (invalid)`;
      text += `ACK, seq# = ${be(4, 4)}`;
      position = 8;
      remaining -= 8;
    } else {
      if (remaining < 32) return `${text} (invalid)`;
      text += `Type ${byte(3)}, Channel ID ${byte(4)}, Device ID 0x${be(5, 2).toString(16).padStart(4, '0')}, `;
      text += byte(7) !== 0 ? 'CRC, ' : `LQI ${byte(8)}, `;
      text += timestamp(be, 9);
      innerLength = byte(31);
      text += `, seq# = ${be(17, 4)}, inner len = ${innerLength}`;
      position = 32;
      remaining -= 32;
    }
    if (innerLength !== 0) {
      text += '\n\t';
      const inner = ieee802154Inner(payload.slice(position), innerLength, opt);
      text += inner.text;
      if (inner.aborted) return text;
      if (inner.handled) {
        for (let index = 0; index < remaining; index++) byte(position + index);
        position += remaining;
        remaining = 0;
      }
    }
    const suppressed = opt.hex === 'hex' || opt.hex === 'hexascii';
    if (!suppressed && remaining > 0) {
      for (let index = 0; index < remaining; index++) byte(position + index);
      text += hexAndAsciiLines(payload.slice(position, position + remaining), '\n\t');
    }
    return text;
  } catch (error) {
    if (!(error instanceof Truncated)) throw error;
    return `${text} [|zep]`;
  }
}

const TRUNCATED = ' [|loopback]';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';
const INVALID = ' (invalid)';

export function loopbackText(bytes: readonly number[], length: number, ether: (mac: string) => string): string {
  let text = 'Loopback';
  const byteAt = (at: number): number => {
    if (at >= bytes.length) throw new LongjmpTruncated();
    return bytes[at];
  };
  const u16 = (at: number): number => byteAt(at) | (byteAt(at + 1) << 8);
  const check = (at: number, size: number): void => {
    if (size !== 0 && at + size > bytes.length) throw new LongjmpTruncated();
  };
  try {
    let cursor = 0;
    let left = length;
    if (left < 2) {
      text += INVALID;
      check(cursor, left);
      return text;
    }
    const skipCount = u16(cursor);
    cursor += 2;
    left -= 2;
    text += `, skipCount ${skipCount}`;
    if (skipCount % 8) text += ' (bogus)';
    if (skipCount > left) {
      text += INVALID;
      check(cursor, left);
      return text;
    }
    check(cursor, skipCount);
    cursor += skipCount;
    left -= skipCount;
    if (left < 2) {
      text += INVALID;
      check(cursor, left);
      return text;
    }
    const fn = u16(cursor);
    cursor += 2;
    left -= 2;
    text += fn === 1 ? ', Reply' : fn === 2 ? ', Forward Data' : `,  invalid (${fn})`;
    if (fn === 1) {
      if (left < 2) {
        text += INVALID;
        check(cursor, left);
        return text;
      }
      text += `, receipt number ${u16(cursor)}`;
      cursor += 2;
      left -= 2;
      text += `, data (${left} octets)`;
      check(cursor, left);
    } else if (fn === 2) {
      if (left < 6) {
        text += INVALID;
        check(cursor, left);
        return text;
      }
      text += `, forwarding address ${ether([0, 1, 2, 3, 4, 5].map((i) => byteAt(cursor + i).toString(16).padStart(2, '0')).join(':'))}`;
      cursor += 6;
      left -= 6;
      text += `, data (${left} octets)`;
      check(cursor, left);
    } else {
      check(cursor, left);
    }
  } catch (error) {
    if (error instanceof Truncated) return text + TRUNCATED;
    throw error;
  }
  return text;
}

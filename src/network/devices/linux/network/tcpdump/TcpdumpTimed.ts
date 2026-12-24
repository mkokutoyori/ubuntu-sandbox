import { printableByte } from './TcpdumpHex';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const TIMED_PORT = 525;
const NAME_BYTES = 256;
const TRUNCATED = ' [|timed]';
const TYPES: readonly string[] = [
  'TSP_ANY', 'TSP_ADJTIME', 'TSP_ACK', 'TSP_MASTERREQ', 'TSP_MASTERACK', 'TSP_SETTIME', 'TSP_MASTERUP', 'TSP_SLAVEUP', 'TSP_ELECTION', 'TSP_ACCEPT',
  'TSP_REFUSE', 'TSP_CONFLICT', 'TSP_RESOLVE', 'TSP_QUIT', 'TSP_DATE', 'TSP_DATEREQ', 'TSP_DATEACK', 'TSP_TRACEON', 'TSP_TRACEOFF', 'TSP_MSITE',
  'TSP_MSITEREQ', 'TSP_TEST', 'TSP_SETDATE', 'TSP_SETDATEREQ', 'TSP_LOOP',
];
const LOOP = 24;
const TIME_TYPES: readonly number[] = [5, 1, 22, 23];

export function isTimedPort(port: number): boolean {
  return port === TIMED_PORT;
}

export function timedText(bytes: readonly number[]): string {
  let text = '';
  const byteAt = (at: number): number => {
    if (at >= bytes.length) throw new LongjmpTruncated();
    return bytes[at];
  };
  const s32 = (at: number): number => (byteAt(at) << 24) | (byteAt(at + 1) << 16) | (byteAt(at + 2) << 8) | byteAt(at + 3);
  try {
    const type = byteAt(0);
    text += type < TYPES.length ? TYPES[type] : `(tsp_type 0x${type.toString(16)})`;
    text += ` vers ${byteAt(1)}`;
    text += ` seq ${(byteAt(2) << 8) | byteAt(3)}`;
    if (type === LOOP) {
      text += ` hopcnt ${byteAt(4)}`;
    } else if (TIME_TYPES.includes(type)) {
      let seconds = s32(4);
      let microseconds = s32(8);
      if (microseconds < 0) return text;
      text += ' time ';
      if (seconds < 0 && microseconds !== 0) {
        seconds++;
        if (seconds === 0) text += '-';
        microseconds = 1000000 - microseconds;
      }
      text += `${seconds}.${String(microseconds).padStart(6, '0')}`;
    }
    text += ' name ';
    for (let i = 0; i < NAME_BYTES; i++) {
      const c = byteAt(12 + i);
      if (c === 0) break;
      text += printableByte(c);
    }
  } catch (error) {
    if (error instanceof Truncated) return text + TRUNCATED;
    throw error;
  }
  return text;
}

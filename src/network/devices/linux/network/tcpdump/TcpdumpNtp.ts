import { LongjmpTruncated, signalLongjmp, Truncated } from './TcpdumpTruncated';
const MODE_NAMES: readonly string[] = [
  'unspecified', 'symmetric active', 'symmetric passive', 'Client', 'Server', 'Broadcast', 'Control Message', 'Reserved',
];
const LEAP_NAMES: readonly string[] = ['', '+1s', '-1s', 'clock unsynchronized'];
const UNIX_EPOCH_IN_NTP_SECONDS = 2208988800;
const NTP_HEADER = 48;
const CONTROL_HEADER = 12;

function u16(bytes: readonly number[], at: number): number {
  return (bytes[at] << 8) | bytes[at + 1];
}

function u32(bytes: readonly number[], at: number): number {
  return ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
}

function timestampOf(bytes: readonly number[], at: number): bigint {
  return (BigInt(u32(bytes, at)) << 32n) | BigInt(u32(bytes, at + 4));
}

function nanoseconds(fraction: bigint): string {
  return String((fraction * 1_000_000_000n) >> 32n).padStart(9, '0');
}

function isoOf(seconds: bigint): string {
  const unix = Number(seconds) - UNIX_EPOCH_IN_NTP_SECONDS;
  return new Date(unix * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function timeText(timestamp: bigint): string {
  const seconds = timestamp >> 32n;
  const base = `${seconds}.${nanoseconds(timestamp & 0xffffffffn)}`;
  return seconds === 0n ? base : `${base} (${isoOf(seconds)})`;
}

function deltaText(origin: bigint, later: bigint): string {
  if (origin === 0n) return timeText(later);
  const difference = later - origin;
  const magnitude = difference < 0n ? -difference : difference;
  return `${difference > 0n ? '+' : '-'}${magnitude >> 32n}.${nanoseconds(magnitude & 0xffffffffn)}`;
}

function shortFormat(value: number): string {
  const fraction = Math.floor(((value & 0xffff) * 1_000_000) / 65536);
  return `${value >>> 16}.${String(fraction).padStart(6, '0')}`;
}

function visual(byte: number): string {
  let out = '';
  let c = byte;
  if (c >= 128) { out += 'M-'; c &= 0x7f; }
  if (c < 32) return `${out}^${String.fromCharCode(c + 64)}`;
  if (c === 127) return `${out}^?`;
  return out + String.fromCharCode(c);
}

function referenceText(bytes: readonly number[], stratum: number): string {
  if (stratum === 0) return '(unspec)';
  if (stratum === 1) return bytes.slice(12, 16).map(visual).join('');
  return `0x${u32(bytes, 12).toString(16).padStart(8, '0')}`;
}

function stratumText(stratum: number): string {
  if (stratum === 0) return 'unspecified';
  if (stratum === 1) return 'primary reference';
  return stratum < 16 ? 'secondary reference' : 'reserved';
}

function pollText(poll: number): string {
  const signed = poll > 127 ? poll - 256 : poll;
  if (signed >= 0 && signed <= 31) return `${signed} (${2 ** signed}s)`;
  if (signed < 0 && signed >= -31) return `${signed} (1/${2 ** -signed}s)`;
  return String(signed);
}

function leapText(first: number): string {
  const value = first & 0xc0;
  return `Leap indicator: ${LEAP_NAMES[value >> 6]} (${value})`;
}

function controlLines(bytes: readonly number[]): string[] {
  const second = bytes[1];
  const status = u16(bytes, 4);
  const count = u16(bytes, 10);
  const lines = [
    `\t${leapText(bytes[0])}, ${second & 0x80 ? 'Response' : 'Request'}, ${second & 0x40 ? 'Error' : 'OK'}, ${second & 0x20 ? 'More' : 'Last'}, OpCode=${second & 0x1f}`,
    `\tSequence=${u16(bytes, 2)}, Status=${status === 0 ? '0' : `0x${status.toString(16)}`}, Assoc.=${u16(bytes, 6)}, Offset=${u16(bytes, 8)}, Count=${count}`,
  ];
  if (count > 0) lines.push('\tTO-BE-DONE: data not interpreted');
  return lines;
}

function timeBody(bytes: readonly number[], length: number, out: { text: string }): void {
  if (length < NTP_HEADER) {
    out.text += ' (invalid)';
    if (bytes.length < length) throw new Truncated();
    return;
  }
  const at = (index: number): number => {
    if (index >= bytes.length) throw new LongjmpTruncated();
    return bytes[index];
  };
  const need = (end: number): void => {
    if (end > bytes.length) throw new Truncated();
  };
  const stratum = at(1);
  out.text += `, Stratum ${stratum} (${stratumText(stratum)})`;
  out.text += `, poll ${pollText(at(2))}`;
  const precision = at(3);
  out.text += `, precision ${precision > 127 ? precision - 256 : precision}`;
  need(8);
  out.text += `\n\tRoot Delay: ${shortFormat(u32(bytes, 4))}`;
  need(12);
  out.text += `, Root dispersion: ${shortFormat(u32(bytes, 8))}`;
  need(16);
  out.text += `, Reference-ID: ${referenceText(bytes, stratum)}`;
  need(24);
  out.text += `\n\t  Reference Timestamp:  ${timeText(timestampOf(bytes, 16))}`;
  need(32);
  const origin = timestampOf(bytes, 24);
  out.text += `\n\t  Originator Timestamp: ${timeText(origin)}`;
  need(40);
  const receive = timestampOf(bytes, 32);
  out.text += `\n\t  Receive Timestamp:    ${timeText(receive)}`;
  need(48);
  const transmit = timestampOf(bytes, 40);
  out.text += `\n\t  Transmit Timestamp:   ${timeText(transmit)}`;
  out.text += `\n\t    Originator - Receive Timestamp:  ${deltaText(origin, receive)}`;
  out.text += `\n\t    Originator - Transmit Timestamp: ${deltaText(origin, transmit)}`;
  const remaining = length - NTP_HEADER;
  if (remaining === 4 || remaining === 20 || remaining === 24) {
    at(NTP_HEADER + 3);
    out.text += `\n\tKey id: ${u32(bytes, NTP_HEADER)}`;
    if (remaining !== 4) {
      need(NTP_HEADER + 4 + remaining - 4);
      out.text += `\n\tAuthentication: ${bytes.slice(NTP_HEADER + 4, NTP_HEADER + remaining).map((b) => b.toString(16).padStart(2, '0')).join('')}`;
    }
  } else if (remaining > 0) {
    out.text += `\n\t(${remaining} more bytes after the header)`;
  }
}

export function ntpText(bytes: readonly number[], length: number, verbose: number, checksumToken: string): string {
  if (bytes.length === 0) {
    signalLongjmp();
    return ' [|ntp]';
  }
  const first = bytes[0] ?? 0;
  const mode = first & 0x7;
  const head = `NTPv${(first >> 3) & 0x7}, ${MODE_NAMES[mode]}, length ${length}`;
  if (verbose === 0) return head;
  const prefix = checksumToken;
  if (mode === 7) return `${prefix}${head}\n\t${leapText(first)}`;
  if (mode === 6) {
    if (length < CONTROL_HEADER) return `${prefix}${head}\n\t${leapText(first)} (invalid)`;
    return [`${prefix}${head}`, ...controlLines(bytes)].join('\n');
  }
  const out = { text: `${prefix}${head}\n\t${leapText(first)}` };
  try {
    timeBody(bytes, length, out);
  } catch (error) {
    if (error instanceof Truncated) return `${out.text} [|ntp]`;
    throw error;
  }
  return out.text;
}

export function ntpTimestampText(bytes: readonly number[], at: number): string {
  return timeText(timestampOf(bytes, at));
}

/**
 * TcpOptionsCodec — pure encode/decode between a semantic option set and
 * `TcpSegment.options`/`dataOffset` (PRD-TCP.md P6).
 *
 * Segments in this simulator are plain structured objects passed between
 * hosts, never real byte buffers (`computeTcpChecksum` already treats
 * `payload`, not the header, as the only checksummed bytes) — so, like
 * `RndcWireCodec`/`SftpWireCodec` before it, this codec's job is a real
 * *semantic* encode/decode (option kind ⇄ named fields), not literal
 * byte-packing. `optionsDataOffset` still reports a realistic 32-bit-word
 * count so a `dataOffset` value on the wire remains meaningful for any
 * tooling that inspects it (e.g. a future `tcpdump`-style formatter).
 */
import { u16, u32 } from '@/network/core/WireBytes';
import { TCP_MIN_MSS, type TcpOption } from './types';

export const TCP_MAX_WINDOW_SCALE = 14;
const MD5_OPTION_KIND = 19;
const MD5_OPTION_BYTES = 18;
const MD5_DIGEST_BYTES = 16;

const digestBytes = (digest: string): number[] =>
  Array.from({ length: MD5_DIGEST_BYTES }, (_, at) => parseInt(digest.slice(at * 2, at * 2 + 2), 16) || 0);

export interface TcpOptionsSet {
  mss?: number;
  windowScale?: number;
  sackPermitted?: boolean;
  sackBlocks?: ReadonlyArray<{ start: number; end: number }>;
  timestamp?: { tsVal: number; tsEcr: number };
}

export function encodeOptions(opts: TcpOptionsSet): TcpOption[] {
  const options: TcpOption[] = [];
  if (opts.mss !== undefined) options.push({ kind: 'mss', value: opts.mss });
  if (opts.windowScale !== undefined) options.push({ kind: 'window-scale', shift: opts.windowScale });
  if (opts.sackPermitted) options.push({ kind: 'sack-permitted' });
  if (opts.sackBlocks && opts.sackBlocks.length > 0) options.push({ kind: 'sack', blocks: opts.sackBlocks });
  if (opts.timestamp) options.push({ kind: 'timestamp', tsVal: opts.timestamp.tsVal, tsEcr: opts.timestamp.tsEcr });
  return options;
}

export function decodeOptions(options: readonly TcpOption[]): TcpOptionsSet {
  const out: TcpOptionsSet = {};
  for (const opt of options) {
    if (opt.kind === 'end') break;
    switch (opt.kind) {
      case 'mss': out.mss = opt.value; break;
      case 'window-scale': out.windowScale = opt.shift; break;
      case 'sack-permitted': out.sackPermitted = true; break;
      case 'sack': out.sackBlocks = opt.blocks; break;
      case 'timestamp': out.timestamp = { tsVal: opt.tsVal, tsEcr: opt.tsEcr }; break;
      default: break;
    }
  }
  return out;
}

const TCP_OPTION_KIND_NUMBER: Readonly<Record<TcpOption['kind'], number>> = {
  end: 0, nop: 1, mss: 2, 'window-scale': 3, 'sack-permitted': 4, sack: 5, timestamp: 8, 'md5-signature': 19,
};

export function tcpOptionKindNumber(option: TcpOption): number {
  return TCP_OPTION_KIND_NUMBER[option.kind];
}

export function interpretOptions(options: readonly TcpOption[]): TcpOptionsSet {
  const { mss, windowScale, ...rest } = decodeOptions(options);
  const interpreted: TcpOptionsSet = rest;
  if (mss !== undefined && mss > 0) interpreted.mss = Math.max(TCP_MIN_MSS, mss);
  if (windowScale !== undefined && Number.isInteger(windowScale) && windowScale >= 0) {
    interpreted.windowScale = Math.min(windowScale, TCP_MAX_WINDOW_SCALE);
  }
  return interpreted;
}

const LINUX_OPTION_ORDER: Readonly<Record<TcpOption['kind'], number>> = {
  'md5-signature': -1, mss: 0, 'sack-permitted': 1, timestamp: 2, 'window-scale': 3, sack: 4, nop: 5, end: 6,
};

function linuxOrdered(options: readonly TcpOption[]): readonly TcpOption[] {
  if (options.some(option => option.kind === 'nop' || option.kind === 'end')) return options;
  return [...options].sort((a, b) => LINUX_OPTION_ORDER[a.kind] - LINUX_OPTION_ORDER[b.kind]);
}

export function encodeTcpOptions(declared: readonly TcpOption[]): number[] {
  const bytes: number[] = [];
  let previous: TcpOption['kind'] | null = null;
  for (const option of linuxOrdered(declared)) {
    switch (option.kind) {
      case 'mss': bytes.push(2, 4, ...u16(option.value)); break;
      case 'sack-permitted': bytes.push(4, 2); break;
      case 'window-scale': bytes.push(1, 3, 3, option.shift & 0xff); break;
      case 'timestamp':
        if (previous !== 'sack-permitted') bytes.push(1, 1);
        bytes.push(8, 10, ...u32(option.tsVal >>> 0), ...u32(option.tsEcr >>> 0));
        break;
      case 'sack':
        bytes.push(1, 1, 5, 2 + option.blocks.length * 8);
        for (const block of option.blocks) bytes.push(...u32(block.start >>> 0), ...u32(block.end >>> 0));
        break;
      case 'md5-signature': bytes.push(1, 1, MD5_OPTION_KIND, MD5_OPTION_BYTES, ...digestBytes(option.digest)); break;
      case 'nop': bytes.push(1); break;
      case 'end': bytes.push(0); break;
    }
    previous = option.kind;
  }
  while (bytes.length % 4 !== 0) bytes.push(0);
  return bytes;
}

export function optionsDataOffset(options: readonly TcpOption[]): number {
  return 5 + encodeTcpOptions(options).length / 4;
}

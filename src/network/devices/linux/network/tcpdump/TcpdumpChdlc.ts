import type { TcpdumpOptions } from './TcpdumpCli';
import { hexPrintLines } from './TcpdumpHex';
import { isoclnsText, type IsisOptions } from './TcpdumpIsis';
import { ETHERTYPE_NAMES } from './TcpdumpTokens';
import { signalLongjmp } from './TcpdumpTruncated';
import { decodeCapturedBytes, type CaptureFrame } from './CaptureFrame';

export const CHDLC_HEADER_BYTES = 4;
export const CHDLC_TYPE_ISO = 0xfefe;

const CAST_UNICAST = 0x0f;
const CAST_BROADCAST = 0x8f;
const TYPE_SLARP = 0x8035;
const TYPE_IPV4 = 0x0800;
const TYPE_IPV6 = 0x86dd;
const TYPE_MPLS = 0x8847;
const TYPE_MPLS_MULTICAST = 0x8848;
const SLARP_MINIMUM = 14;
const SLARP_MAXIMUM = 18;

export interface ChdlcMeta {
  readonly cut: boolean;
  readonly cast: number;
  readonly protocol: number;
  readonly originalLength: number;
  readonly captured: number;
}

export function chdlcParse(data: Uint8Array, originalLength: number): ChdlcMeta {
  if (data.length < CHDLC_HEADER_BYTES || originalLength < CHDLC_HEADER_BYTES) return { cut: true, cast: 0, protocol: 0, originalLength, captured: 0 };
  return { cut: false, cast: data[0], protocol: (data[2] << 8) | data[3], originalLength, captured: data.length - CHDLC_HEADER_BYTES };
}

const ETHERNET_HEADER_BYTES = 14;
const NO_ETHERTYPE = 0xffff;

export function chdlcPayloadFrame(data: Uint8Array, meta: ChdlcMeta, at: Date, atMicros: number): CaptureFrame | null {
  const etherType = chdlcEtherType(meta.protocol) ?? NO_ETHERTYPE;
  const ethernet = Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, etherType >> 8, etherType & 0xff, ...data.subarray(CHDLC_HEADER_BYTES)]);
  const wireLength = Math.max(ETHERNET_HEADER_BYTES, meta.originalLength - CHDLC_HEADER_BYTES + ETHERNET_HEADER_BYTES);
  const frame = decodeCapturedBytes(ethernet, wireLength, '', 'in', at, atMicros);
  if (frame === null) return null;
  frame.linkType = 'C_HDLC';
  frame.chdlc = meta;
  frame.linkBytes = Array.from(data.subarray(0, CHDLC_HEADER_BYTES));
  return frame;
}

export function chdlcEtherType(protocol: number): number | null {
  return [TYPE_IPV4, TYPE_IPV6, TYPE_MPLS, TYPE_MPLS_MULTICAST].includes(protocol) ? protocol : null;
}

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, '0');
}

export function chdlcPrefix(meta: ChdlcMeta, opt: TcpdumpOptions): string {
  if (!opt.linkLevel) return '';
  const cast = meta.cast === CAST_UNICAST ? 'unicast' : meta.cast === CAST_BROADCAST ? 'bcast' : `0x${hex(meta.cast, 2)}`;
  return `${cast}, ethertype ${ETHERTYPE_NAMES[meta.protocol] ?? 'Unknown'} (0x${hex(meta.protocol, 4)}), length ${meta.originalLength}: `;
}

function slarpText(bytes: readonly number[], length: number, verbose: number): string {
  let text = `SLARP (length: ${length}), `;
  if (length < SLARP_MINIMUM || bytes.length < SLARP_MINIMUM) return `${text} [|chdlc_slarp]`;
  const word = (at: number): number => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
  const dotted = (at: number): string => `${bytes[at]}.${bytes[at + 1]}.${bytes[at + 2]}.${bytes[at + 3]}`;
  const code = word(0);
  let moved = 0;
  if (code === 0) {
    text += 'request';
  } else if (code === 1) {
    text += `reply ${dotted(4)}/${dotted(8)}`;
  } else if (code === 2) {
    text += `keepalive: mineseen=0x${hex(word(4), 8)}, yourseen=0x${hex(word(8), 8)}, reliability=0x${hex((bytes[12] << 8) | bytes[13], 4)}`;
    if (length >= SLARP_MAXIMUM) {
      if (bytes.length < SLARP_MAXIMUM) return `${text} [|chdlc_slarp]`;
      moved = SLARP_MINIMUM;
      let seconds = Math.floor(word(14) / 1000);
      let minutes = Math.floor(seconds / 60);
      seconds -= minutes * 60;
      let hours = Math.floor(minutes / 60);
      minutes -= hours * 60;
      const days = Math.floor(hours / 24);
      hours -= days * 24;
      text += `, link uptime=${days}d${hours}h${minutes}m${seconds}s`;
    }
  } else {
    text += `0x${hex(code, 2)} unknown`;
    if (verbose <= 1) text += hexPrintLines(bytes.slice(4, length), '\n\t');
  }
  if (SLARP_MAXIMUM < length && verbose) text += `, (trailing junk: ${length - SLARP_MAXIMUM} bytes)`;
  if (verbose > 1) text += hexPrintLines(bytes.slice(moved + 4, moved + length), '\n\t');
  return text;
}

const NLPID_CLNP = 0x81;
const NLPID_ESIS = 0x82;
const NLPID_ISIS = 0x83;

export function chdlcLine(meta: ChdlcMeta, opt: TcpdumpOptions, payload: readonly number[], iso?: IsisOptions): string {
  if (meta.cut) return ' [|chdlc]';
  const prefix = chdlcPrefix(meta, opt);
  const length = meta.originalLength - CHDLC_HEADER_BYTES;
  if (meta.protocol === TYPE_IPV4) {
    if (payload.length === 0) signalLongjmp();
    return `${prefix}${payload.length === 0 || opt.linkLevel ? '' : 'IP '} [|ip]`;
  }
  if (meta.protocol === TYPE_IPV6) {
    if (payload.length >= 1 && payload[0] >> 4 !== 6) return `${prefix}${opt.linkLevel ? '' : 'IP6 '}version error: ${payload[0] >> 4} != 6`;
    return `${prefix} [|ip6]`;
  }
  if (meta.protocol === TYPE_SLARP) return `${prefix}${slarpText(payload, length, opt.verbose)}`;
  if (meta.protocol === CHDLC_TYPE_ISO) {
    if (length >= 2 && meta.captured < 2) signalLongjmp();
    if (length < 2 || meta.captured < 2) return `${prefix} [|chdlc]`;
    const fudged = [NLPID_CLNP, NLPID_ESIS, NLPID_ISIS].includes(payload[1]) ? 1 : 0;
    const inner = isoclnsText(payload.slice(fudged), length - fudged, iso ?? { verbose: opt.verbose, linkLevel: opt.linkLevel, name: (address) => address });
    return `${prefix}${inner}`;
  }
  return opt.linkLevel ? prefix : `unknown CHDLC protocol (0x${hex(meta.protocol, 4)})`;
}

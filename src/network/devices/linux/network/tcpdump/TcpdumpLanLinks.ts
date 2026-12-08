import { LongjmpTruncated, Truncated, signalLongjmp } from './TcpdumpTruncated';

export interface LinkLayerContext {
  readonly linkLevel: boolean;
  readonly quiet: boolean;
  readonly verbose: number;
  readonly hexSuppressed: boolean;
  ether(mac: string): string;
  llc(bytes: readonly number[], length: number, source: string, destination: string): string;
  encapsulated(ethertype: number, bytes: readonly number[], length: number): string | null;
  defaultPrint(bytes: readonly number[]): string;
}

const FDDI_HDRLEN = 13;
const IPFC_HDRLEN = 16;
const TOKEN_HDRLEN = 14;
const FDDIFC_CLFF = 0xf0;
const FDDIFC_LLC_ASYNC = 0x50;
const FDDIFC_SMT = 0x40;
const TOKEN_FC_LLC = 1;
const ARC_HDRLEN = 3;
const ARC_HDRNEWLEN = 6;
const ARC_HDRNEWLEN_EXC = 10;
const ARC_LINUX_HDRLEN = 5;
const ARC_LINUX_HDRNEWLEN = 8;
const ARCTYPE_IP_OLD = 240;
const ARCTYPE_ARP_OLD = 241;
const ARCTYPE_IP = 212;
const ARCTYPE_ARP = 213;
const ARCTYPE_REVARP = 214;
const ARCTYPE_IPX = 250;
const ARCTYPE_ATALK = 221;
const ARCTYPE_INET6 = 0xc4;
const ARCTYPE_DIAGNOSE = 0x80;
const ARCNET_TYPE_NAMES: Readonly<Record<number, string>> = {
  240: 'oldip', 241: 'oldarp', 212: 'ip', 213: 'arp', 214: 'rarp', 221: 'atalk', 247: 'banyan', 250: 'ipx', 0xc4: 'ipv6', 0x80: 'diag',
};
const FDDI_FRAME_CONTROLS: Readonly<Record<number, string>> = {
  0x40: 'void ', 0x80: 'nrt ', 0xc0: 'rt ', 0x41: 'info ', 0x4f: 'nsa ', 0xc2: 'beacon ', 0xc3: 'claim ',
};
const FDDI_CLASSES: Readonly<Record<number, string>> = { 0xc0: 'mac', 0x40: 'smt', 0x50: 'async', 0xd0: 'sync', 0x60: 'imp_async', 0xe0: 'imp_sync' };
const BROADCAST_INDICATORS: readonly string[] = ['Non-Broadcast', 'Non-Broadcast', 'Non-Broadcast', 'Non-Broadcast', 'All-routes', 'All-routes', 'Single-route', 'Single-route'];
const DIRECTIONS: readonly string[] = ['Forward', 'Backward'];
const LARGEST_FRAMES: readonly string[] = ['516', '1500', '2052', '4472', '8144', '11407', '17800', '??'];

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, '0');
}

function macText(bytes: readonly number[], at: number): string {
  return [0, 1, 2, 3, 4, 5].map((index) => hex(bytes[at + index], 2)).join(':');
}

function frameControlText(fc: number): string {
  const named = FDDI_FRAME_CONTROLS[fc];
  if (named !== undefined) return named;
  const className = FDDI_CLASSES[fc & FDDIFC_CLFF];
  return className === undefined ? `${hex(fc, 2)} ` : `${className}${hex(fc & 0x0f, 1)} `;
}

function withDump(text: string, bytes: readonly number[], context: LinkLayerContext): string {
  return `${text}${bytes.length === 0 || context.hexSuppressed ? '' : context.defaultPrint(bytes)}`;
}

export function fddiIfText(bytes: readonly number[], length: number, context: LinkLayerContext): string {
  if (bytes.length < FDDI_HDRLEN) return ' [|fddi]';
  const fc = bytes[0];
  const destination = context.ether(macText(bytes, 1));
  const source = context.ether(macText(bytes, 7));
  const header = (declared: number): string => `${context.quiet ? '' : frameControlText(fc)}${source} > ${destination}, length ${declared}: `;
  let text = context.linkLevel ? header(length) : '';
  const body = bytes.slice(FDDI_HDRLEN);
  const bodyLength = length - FDDI_HDRLEN;
  if ((fc & FDDIFC_CLFF) === FDDIFC_LLC_ASYNC) return text + context.llc(body, bodyLength, source, destination);
  if ((fc & FDDIFC_CLFF) === FDDIFC_SMT) return `${text}<SMT printer not yet implemented>`;
  if (!context.linkLevel) text += header(bodyLength + FDDI_HDRLEN);
  return withDump(text, body, context);
}

export function ipfcIfText(bytes: readonly number[], length: number, context: LinkLayerContext): string {
  if (bytes.length < IPFC_HDRLEN) return ' [|ipfc]';
  const destination = context.ether(macText(bytes, 2));
  const source = context.ether(macText(bytes, 10));
  const header = context.linkLevel ? `${source} > ${destination}, length ${length}: ` : '';
  return header + context.llc(bytes.slice(IPFC_HDRLEN), length - IPFC_HDRLEN, source, destination);
}

export function tokenIfText(bytes: readonly number[], length: number, context: LinkLayerContext): string {
  if (bytes.length < TOKEN_HDRLEN) return ' [|token-ring]';
  const destination = context.ether(macText(bytes, 2));
  const sourceBytes = bytes.slice(8, 14);
  const routed = (sourceBytes[0] & 0x80) !== 0;
  if (routed) sourceBytes[0] &= 0x7f;
  const source = context.ether(sourceBytes.map((byte) => hex(byte, 2)).join(':'));
  const header = (declared: number): string => `${context.quiet ? '' : `${hex(bytes[0], 2)} ${hex(bytes[1], 2)} `}${source} > ${destination}, length ${declared}: `;
  let text = '';
  let headerLength = TOKEN_HDRLEN;
  let routeLength = 0;
  if (routed) {
    if (context.linkLevel) text += header(length);
    if (bytes.length < TOKEN_HDRLEN + 2) return `${text} [|token-ring]`;
    const rcf = (bytes[14] << 8) | bytes[15];
    routeLength = (rcf & 0x1f00) >> 8;
    headerLength += routeLength;
    if (bytes.length < headerLength) return `${text} [|token-ring]`;
    const segments = Math.trunc((routeLength - 2) / 2);
    const segment = (index: number): number => (bytes[16 + index * 2] << 8) | bytes[17 + index * 2];
    if (context.verbose !== 0) {
      text += `${BROADCAST_INDICATORS[(rcf & 0xe000) >> 13]} ${DIRECTIONS[(rcf & 0x0080) >> 7]}`;
      for (let index = 0; index < segments; index++) text += ` [${(segment(index) & 0xfff0) >> 4}:${segment(index) & 0x000f}]`;
    } else {
      text += `rt = ${rcf.toString(16)}`;
      for (let index = 0; index < segments; index++) text += `:${segment(index).toString(16)}`;
    }
    text += ` (${LARGEST_FRAMES[(rcf & 0x0070) >> 4]}) `;
  } else if (context.linkLevel) {
    text += header(length);
  }
  const body = bytes.slice(headerLength);
  const bodyLength = length - headerLength;
  if (((bytes[1] & 0xc0) >> 6) === TOKEN_FC_LLC) return text + context.llc(body, bodyLength, source, destination);
  if (!context.linkLevel) text += header(bodyLength + TOKEN_HDRLEN + routeLength);
  return withDump(text, body, context);
}

function arcnetHeader(bytes: readonly number[], length: number, physical: boolean, flag: number, seqid: number, context: LinkLayerContext): string {
  const shost = hex(bytes[0], 2);
  const dhost = hex(bytes[1], 2);
  if (context.quiet) return `${shost} ${dhost} ${length}: `;
  const typeName = ARCNET_TYPE_NAMES[bytes[2]] ?? hex(bytes[2], 2);
  if (!physical) return `${shost} ${dhost} ${typeName} ${length}: `;
  if (flag === 0) return `${shost} ${dhost} ${typeName} seqid ${hex(seqid, 4)} ${length}: `;
  if ((flag & 1) !== 0) return `${shost} ${dhost} ${typeName} seqid ${hex(seqid, 4)} (first of ${Math.trunc((flag + 3) / 2)} fragments) ${length}: `;
  return `${shost} ${dhost} ${typeName} seqid ${hex(seqid, 4)} (fragment ${Math.trunc(flag / 2) + 1}) ${length}: `;
}

function arcnetEncapsulated(type: number, bytes: readonly number[], length: number, context: LinkLayerContext): string | null {
  switch (type) {
    case ARCTYPE_IP_OLD:
    case ARCTYPE_IP:
      return context.encapsulated(0x0800, bytes, length);
    case ARCTYPE_INET6:
      return context.encapsulated(0x86dd, bytes, length);
    case ARCTYPE_ARP_OLD:
    case ARCTYPE_ARP:
    case ARCTYPE_REVARP:
      return context.encapsulated(0x0806, bytes, length);
    case ARCTYPE_IPX:
      return context.encapsulated(0x8137, bytes, length);
    case ARCTYPE_ATALK:
      return context.encapsulated(0x809b, bytes, length);
    default:
      return null;
  }
}

export function arcnetIfText(bytes: readonly number[], length: number, context: LinkLayerContext): string {
  try {
    if (bytes.length < ARC_HDRLEN) throw new LongjmpTruncated();
    const type = bytes[2];
    const physical = type !== ARCTYPE_IP_OLD && type !== ARCTYPE_ARP_OLD && type !== ARCTYPE_DIAGNOSE;
    let flag = 0;
    let seqid = 0;
    let headerLength = ARC_HDRLEN;
    if (physical) {
      if (bytes.length < ARC_HDRNEWLEN) return `${arcnetHeader(bytes, length, false, 0, 0, context)} phds [|arcnet]`;
      flag = bytes[3];
      if (flag === 0xff) {
        if (bytes.length < ARC_HDRNEWLEN_EXC) return `${arcnetHeader(bytes, length, false, 0, 0, context)} phds extended [|arcnet]`;
        flag = bytes[7];
        seqid = (bytes[8] << 8) | bytes[9];
        headerLength = ARC_HDRNEWLEN_EXC;
      } else {
        seqid = (bytes[4] << 8) | bytes[5];
        headerLength = ARC_HDRNEWLEN;
      }
    }
    const text = context.linkLevel ? arcnetHeader(bytes, length, physical, flag, seqid, context) : '';
    if (physical && flag !== 0 && (flag & 1) === 0) return text;
    const body = bytes.slice(headerLength);
    const printed = arcnetEncapsulated(type, body, length - headerLength, context);
    return text + (printed ?? withDump('', body, context));
  } catch (error) {
    if (error instanceof Truncated) return ' [|arcnet]';
    throw error;
  }
}

export function arcnetLinuxHeaderBytes(bytes: readonly number[]): number {
  if (bytes.length < ARC_LINUX_HDRLEN) return 0;
  const type = bytes[4];
  if (type === ARCTYPE_IP_OLD || type === ARCTYPE_ARP_OLD || type === ARCTYPE_DIAGNOSE) return ARC_LINUX_HDRLEN;
  return bytes.length < ARC_LINUX_HDRNEWLEN ? 0 : ARC_LINUX_HDRNEWLEN;
}

export function arcnetLinuxIfText(bytes: readonly number[], length: number, context: LinkLayerContext): string {
  if (bytes.length < ARC_LINUX_HDRLEN) {
    signalLongjmp();
    return ' [|arcnet_linux]';
  }
  const type = bytes[4];
  let headerLength = ARC_LINUX_HDRNEWLEN;
  if (type === ARCTYPE_IP_OLD || type === ARCTYPE_ARP_OLD || type === ARCTYPE_DIAGNOSE) headerLength = ARC_LINUX_HDRLEN;
  else if (bytes.length < ARC_LINUX_HDRNEWLEN) {
    signalLongjmp();
    return ' [|arcnet_linux]';
  }
  const text = context.linkLevel ? arcnetHeader(bytes, length, false, 0, 0, context) : '';
  const body = bytes.slice(headerLength);
  const printed = arcnetEncapsulated(type, body, length - headerLength, context);
  return text + (printed ?? withDump('', body, context));
}


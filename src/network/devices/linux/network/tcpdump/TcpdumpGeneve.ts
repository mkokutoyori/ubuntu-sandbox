import { ETHERTYPE_NAMES } from './TcpdumpTokens';

const GENEVE_PORT = 6081;
const HEADER_BYTES = 8;
const TRUNCATED = ' [|geneve]';
const INVALID = ' (invalid)';
const OPTION_TYPE_CRITICAL = 0x80;
const OPTION_LENGTH_MASK = 0x1f;
const FLAG_NAMES: ReadonlyArray<readonly [number, string]> = [
  [0x80, 'O'], [0x40, 'C'], [0x20, 'R1'], [0x10, 'R2'], [0x08, 'R3'], [0x04, 'R4'], [0x02, 'R5'], [0x01, 'R6'],
];

export type GeneveInnerPrinter = (protocol: number, inner: readonly number[], innerLength: number) => string;

class Truncated extends Error {}

export function isGenevePort(port: number): boolean {
  return port === GENEVE_PORT;
}

class Reader {
  constructor(readonly bytes: readonly number[]) {}

  u8(at: number): number {
    if (at >= this.bytes.length) throw new Truncated();
    return this.bytes[at];
  }

  u16(at: number): number {
    return (this.u8(at) << 8) | this.u8(at + 1);
  }

  u32(at: number): number {
    return ((this.u8(at) << 24) | (this.u8(at + 1) << 16) | (this.u8(at + 2) << 8) | this.u8(at + 3)) >>> 0;
  }

  check(at: number, length: number): void {
    if (length > 0) this.u8(at + length - 1);
  }
}

function optionClassName(optionClass: number): string {
  switch (optionClass) {
    case 0x0100: return 'Linux';
    case 0x0101: return 'Open vSwitch';
    case 0x0102: return 'Open Virtual Networking (OVN)';
    case 0x0103: return 'In-band Network Telemetry (INT)';
    case 0x0104: return 'VMware';
    default:
      if (optionClass <= 0x00ff) return 'Standard';
      if (optionClass >= 0xfff0) return 'Experimental';
      return 'Unknown';
  }
}

function hex(value: number, width = 0): string {
  return value.toString(16).padStart(width, '0');
}

function options(r: Reader, start: number, total: number, verbose: number): string {
  let out = '';
  let separator = '';
  let at = start;
  let left = total;
  while (left > 0) {
    out += separator;
    separator = ', ';
    const optionClass = r.u16(at);
    const optionType = r.u8(at + 2);
    const optionLength = 4 + (r.u8(at + 3) & OPTION_LENGTH_MASK) * 4;
    out += `class ${optionClassName(optionClass)} (0x${hex(optionClass)}) type 0x${hex(optionType)}${optionType & OPTION_TYPE_CRITICAL ? '(C)' : ''} len ${optionLength}`;
    if (optionLength > left) return `${out} [bad length]`;
    if (verbose > 1 && optionLength > 4) {
      out += ' data';
      for (let i = 4; i < optionLength; i += 4) out += ` ${hex(r.u32(at + i), 8)}`;
    }
    at += optionLength;
    left -= optionLength;
  }
  return out;
}

export function geneveText(bytes: readonly number[], length: number, verbose: number, linkLevel: boolean, printInner: GeneveInnerPrinter): string {
  const r = new Reader(bytes);
  let out = 'Geneve';
  if (length < HEADER_BYTES) return `${out} [length ${length} < 8]${INVALID}`;
  try {
    r.check(0, HEADER_BYTES);
    const versionAndOptions = r.u8(0);
    const version = versionAndOptions >> 6;
    if (version !== 0) return `${out} ERROR: unknown-version ${version}`;
    const flags = r.u8(1);
    const protocol = r.u16(2);
    const vni = (r.u8(4) << 16) | (r.u8(5) << 8) | r.u8(6);
    const reserved = r.u8(7);
    const flagText = FLAG_NAMES.filter(([bit]) => (flags & bit) === bit).map(([, name]) => name).join('');
    out += `, Flags [${flagText === '' ? 'none' : flagText}]`;
    out += `, vni 0x${hex(vni)}`;
    if (reserved) out += `, rsvd 0x${hex(reserved)}`;
    if (linkLevel) out += `, proto ${ETHERTYPE_NAMES[protocol] ?? 'unknown'} (0x${hex(protocol, 4)})`;
    const optionBytes = (versionAndOptions & 0x3f) * 4;
    const afterHeader = length - HEADER_BYTES;
    if (afterHeader < optionBytes) return `${out} truncated-geneve - ${optionBytes - afterHeader} bytes missing`;
    r.check(HEADER_BYTES, optionBytes);
    if (optionBytes > 0) out += `, options [${verbose ? options(r, HEADER_BYTES, optionBytes, verbose) : `${optionBytes} bytes`}]`;
    const innerAt = HEADER_BYTES + optionBytes;
    out += verbose < 1 ? ': ' : '\n\t';
    return `${out}${printInner(protocol, bytes.slice(innerAt), afterHeader - optionBytes)}`;
  } catch (error) {
    if (error instanceof Truncated) return `${out}${TRUNCATED}`;
    throw error;
  }
}

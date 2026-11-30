import { hexAndAsciiLines } from './TcpdumpHex';
import { ETHERTYPE_NAMES } from './TcpdumpTokens';

export interface ArpContext {
  readonly linkLevel: boolean;
  readonly verbose: number;
  readonly host: (address: string) => string;
  readonly ether: (address: string) => string;
}

const ARP_HEADER_BYTES = 8;
const ATM_ARP_HEADER_BYTES = 12;
const HRD_ATM2225 = 19;
const HRD_FRAME_RELAY = 15;
const ETHERTYPE_IP = 0x0800;
const ETHERTYPE_TRAIL = 0x1000;
const ATM_LENGTH_MASK = 0x3f;

const OPERATIONS: Readonly<Record<number, string>> = {
  1: 'Request', 2: 'Reply', 3: 'Reverse Request', 4: 'Reverse Reply', 8: 'Inverse Request', 9: 'Inverse Reply', 10: 'NACK Reply',
};
const HARDWARE: Readonly<Record<number, string>> = {
  1: 'Ethernet', 6: 'TokenRing', 7: 'ArcNet', 15: 'FrameRelay', 23: 'Strip', 24: 'IEEE 1394', 19: 'ATM', 32: 'InfiniBand',
};

class Truncated extends Error {}

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, '0');
}

function q922(bytes: readonly number[], at: number, length: number): string {
  const byte = (index: number): number | null => (index < bytes.length ? bytes[index] : null);
  const first = byte(at);
  if (first === null || length < 1) return '<Truncated>';
  if (first & 1) return '<Invalid DLCI>';
  const second = byte(at + 1);
  if (second === null || length < 2) return '<Truncated>';
  let dlci = ((first & 0xfc) << 2) | ((second & 0xf0) >> 4);
  if (second & 1) return `DLCI ${dlci}`;
  let cursor = at + 2;
  let remaining = length - 2;
  let current = byte(cursor);
  if (current === null || remaining < 1) return '<Truncated>';
  if ((current & 1) === 0) {
    dlci = (dlci << 7) | (current >> 1);
    cursor++;
    remaining--;
    current = byte(cursor);
  }
  if (current === null || remaining < 1) return '<Truncated>';
  if ((current & 1) === 0) return '<Invalid DLCI>';
  dlci = (dlci << 6) | (current >> 2);
  return `DLCI ${dlci}`;
}

class Reader {
  out = '';

  constructor(readonly bytes: readonly number[], readonly length: number, readonly context: ArpContext) {}

  at(index: number): number {
    if (index < 0 || index >= this.bytes.length) throw new Truncated();
    return this.bytes[index];
  }

  word(index: number): number {
    return (this.at(index) << 8) | this.at(index + 1);
  }

  require(end: number): void {
    if (this.bytes.length < end) throw new Truncated();
  }

  dotted(index: number): string {
    return `${this.at(index)}.${this.at(index + 1)}.${this.at(index + 2)}.${this.at(index + 3)}`;
  }

  hexBytes(index: number, count: number): string {
    const parts: string[] = [];
    for (let i = 0; i < count; i++) parts.push(hex(this.at(index + i), 2));
    return parts.join(':');
  }

  linkAddress(index: number, count: number, frameRelay: boolean): string {
    if (count === 0) return '<empty>';
    if (!frameRelay && count === 6) return this.context.ether(this.hexBytes(index, 6));
    if (frameRelay) return q922(this.bytes, index, count);
    return this.hexBytes(index, count);
  }

  nonZero(index: number, count: number): boolean {
    for (let i = 0; i < count; i++) if (this.at(index + i) !== 0) return true;
    return false;
  }
}

function isIp(protocol: number): boolean {
  return protocol === ETHERTYPE_IP || protocol === ETHERTYPE_TRAIL;
}

function protocolName(protocol: number): string {
  return ETHERTYPE_NAMES[protocol] ?? `Unknown Protocol (0x${hex(protocol, 4)})`;
}

function hardwareName(hardware: number): string {
  return HARDWARE[hardware] ?? `Unknown Hardware (${hardware})`;
}

function operationName(operation: number): string {
  return OPERATIONS[operation] ?? `Unknown (${operation})`;
}

function atmArp(r: Reader): string {
  const hrd = r.word(0);
  const pro = r.word(2);
  r.require(ATM_ARP_HEADER_BYTES);
  const shrd = r.at(4) & ATM_LENGTH_MASK;
  const sslen = r.at(5) & ATM_LENGTH_MASK;
  const op = r.word(6);
  const splen = r.at(8);
  const thrd = r.at(9) & ATM_LENGTH_MASK;
  const tslen = r.at(10) & ATM_LENGTH_MASK;
  const tplen = r.at(11);
  const sha = ATM_ARP_HEADER_BYTES;
  const ssa = sha + shrd;
  const spa = ssa + sslen;
  const tha = spa + splen;
  const tsa = tha + thrd;
  const tpa = tsa + tslen;
  r.require(tpa + tplen);
  const address = (ha: number, haLength: number, sub: number, subLength: number): string => {
    if (haLength === 0) return '<No address>';
    return subLength === 0 ? r.hexBytes(ha, haLength) : `${r.hexBytes(ha, haLength)},${r.hexBytes(sub, subLength)}`;
  };
  const targetProtocol = (): string => (!isIp(pro) ? '<wrong proto type>' : tplen !== 4 ? '<wrong tplen>' : r.context.host(r.dotted(tpa)));
  const senderProtocol = (): string => (!isIp(pro) ? '<wrong proto type>' : splen !== 4 ? '<wrong splen>' : r.context.host(r.dotted(spa)));
  if (!r.context.linkLevel) r.out += 'ARP, ';
  if (!isIp(pro) || splen !== 4 || tplen !== 4 || r.context.verbose) {
    r.out += `${hardwareName(hrd)}, ${protocolName(pro)} (len ${splen}/${tplen})`;
    if (!r.context.verbose) return `${r.out}, length ${r.length}`;
  }
  r.out += `${r.context.verbose ? ', ' : ''}${operationName(op)} `;
  switch (op) {
    case 1:
      r.out += `who-has ${targetProtocol()}`;
      if (thrd !== 0) r.out += ` (${address(tha, thrd, tsa, tslen)})`;
      r.out += ` tell ${senderProtocol()}`;
      break;
    case 2:
      r.out += `${senderProtocol()} is-at ${address(sha, shrd, ssa, sslen)}`;
      break;
    case 8:
      r.out += `who-is ${address(tha, thrd, tsa, tslen)} tell ${address(sha, shrd, ssa, sslen)}`;
      break;
    case 9:
      r.out += `${address(sha, shrd, ssa, sslen)}at ${senderProtocol()}`;
      break;
    case 10:
      r.out += `for ${senderProtocol()}`;
      break;
    default:
      return `${r.out}${hexAndAsciiLines(r.bytes, '\n\t')}`;
  }
  return `${r.out}, length ${r.length}`;
}

export function arpText(bytes: readonly number[], length: number, context: ArpContext): string {
  const r = new Reader(bytes, length, context);
  try {
    const hrd = r.word(0);
    r.require(ARP_HEADER_BYTES);
    if (hrd === HRD_ATM2225) return atmArp(r);
    const pro = r.word(2);
    const hln = r.at(4);
    const pln = r.at(5);
    const op = r.word(6);
    const frameRelay = hrd === HRD_FRAME_RELAY;
    const sha = ARP_HEADER_BYTES;
    const spa = sha + hln;
    const tha = spa + pln;
    const tpa = tha + hln;
    r.require(tpa + pln);
    const link = (index: number): string => r.linkAddress(index, hln, frameRelay);
    const targetProtocol = (): string => (!isIp(pro) ? '<wrong proto type>' : pln !== 4 ? '<wrong len>' : context.host(r.dotted(tpa)));
    const senderProtocol = (): string => (!isIp(pro) ? '<wrong proto type>' : pln !== 4 ? '<wrong len>' : context.host(r.dotted(spa)));
    if (!context.linkLevel) r.out += 'ARP, ';
    if (!isIp(pro) || pln !== 4 || hln === 0 || context.verbose) {
      r.out += `${hardwareName(hrd)} (len ${hln}), ${protocolName(pro)} (len ${pln})`;
      if (!context.verbose) return `${r.out}, length ${length}`;
    }
    r.out += `${context.verbose ? ', ' : ''}${operationName(op)} `;
    switch (op) {
      case 1:
        r.out += `who-has ${targetProtocol()}`;
        if (r.nonZero(tha, hln)) r.out += ` (${link(tha)})`;
        r.out += ` tell ${senderProtocol()}`;
        break;
      case 2:
        r.out += `${senderProtocol()} is-at ${link(sha)}`;
        break;
      case 3:
      case 8:
        r.out += `who-is ${link(tha)}`;
        r.out += ` tell ${link(sha)}`;
        break;
      case 4:
        r.out += `${link(tha)} at `;
        r.out += targetProtocol();
        break;
      case 9:
        r.out += `${link(sha)} at `;
        r.out += senderProtocol();
        break;
      default:
        return `${r.out}${hexAndAsciiLines(bytes, '\n\t')}`;
    }
    return `${r.out}, length ${length}`;
  } catch (error) {
    if (error instanceof Truncated) return `${r.out} [|arp]`;
    throw error;
  }
}

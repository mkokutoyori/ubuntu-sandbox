import { bitTokens, ETHERTYPE_NAMES, type BitToken } from './TcpdumpTokens';
import { Truncated } from './TcpdumpTruncated';

const CP = 0x8000;
const RP = 0x4000;
const KP = 0x2000;
const SP = 0x1000;
const AP = 0x0080;
const VERSION_MASK = 0x0007;
const SRE_IP = 0x0800;
const SRE_ASN = 0xfffe;
const TRUNCATED = ' [|gre]';

const FLAGS: readonly BitToken[] = [
  [CP, 'checksum present'], [RP, 'routing present'], [KP, 'key present'], [SP, 'sequence# present'],
  [0x0800, 'source routing present'], [AP, 'ack present'],
];

export type GreInnerPrinter = (protocol: number, inner: readonly number[], innerLength: number) => string;
export type GrePppPrinter = (inner: readonly number[], innerLength: number) => string;
const ETHERTYPE_PPP = 0x880b;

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
}

function sreText(r: Reader, family: number, offset: number, length: number, at: number, available: number): { text: string; ok: boolean } {
  const hex = (value: number): string => value.toString(16);
  if (family === SRE_IP) {
    let text = ', (rtaf=ip';
    if (offset & 3) return { text: `${text}, badoffset=${offset})`, ok: true };
    if (length & 3) return { text: `${text}, badlength=${length})`, ok: true };
    if (offset >= length) return { text: `${text}, badoff/len=${offset}/${length})`, ok: true };
    let left = length;
    let cursor = at;
    let room = available;
    while (left !== 0) {
      if (cursor + 3 >= r.bytes.length || room < 4) return { text: `${text})`, ok: false };
      text += ` ${cursor - at === offset ? '*' : ''}${[0, 1, 2, 3].map((i) => r.u8(cursor + i)).join('.')}`;
      cursor += 4;
      room -= 4;
      left -= 4;
    }
    return { text: `${text})`, ok: true };
  }
  if (family === SRE_ASN) {
    let text = ', (rtaf=asn';
    if (offset & 1) return { text: `${text}, badoffset=${offset})`, ok: true };
    if (length & 1) return { text: `${text}, badlength=${length})`, ok: true };
    if (offset >= length) return { text: `${text}, badoff/len=${offset}/${length})`, ok: true };
    let left = length;
    let cursor = at;
    let room = available;
    while (left !== 0) {
      if (cursor + 1 >= r.bytes.length || room < 2) return { text: `${text})`, ok: false };
      text += ` ${cursor - at === offset ? '*' : ''}${hex(r.u16(cursor))}`;
      cursor += 2;
      room -= 2;
      left -= 2;
    }
    return { text: `${text})`, ok: true };
  }
  return { text: `, (rtaf=0x${hex(family)})`, ok: true };
}

function version0(r: Reader, length: number, verbose: number, linkLevel: boolean, printInner: GreInnerPrinter, printPpp: GrePppPrinter, emit: (text: string) => void): void {
  let at = 0;
  let left = length;
  const flags = r.u16(at);
  if (verbose) emit(`, Flags [${bitTokens(FLAGS, flags)}]`);
  left -= 2;
  at += 2;
  if (left < 2) throw new Truncated();
  const protocol = r.u16(at);
  left -= 2;
  at += 2;
  if (flags & (CP | RP)) {
    if (left < 2) throw new Truncated();
    r.u16(at);
    if (verbose) emit(`, sum 0x${r.u16(at).toString(16)}`);
    at += 2;
    left -= 2;
    if (left < 2) throw new Truncated();
    emit(`, off 0x${r.u16(at).toString(16)}`);
    at += 2;
    left -= 2;
  }
  if (flags & KP) {
    if (left < 4) throw new Truncated();
    emit(`, key=0x${r.u32(at).toString(16)}`);
    at += 4;
    left -= 4;
  }
  if (flags & SP) {
    if (left < 4) throw new Truncated();
    emit(`, seq ${r.u32(at)}`);
    at += 4;
    left -= 4;
  }
  if (flags & RP) {
    for (;;) {
      if (left < 4) throw new Truncated();
      const family = r.u16(at);
      const offset = r.u8(at + 2);
      const entryLength = r.u8(at + 3);
      at += 4;
      left -= 4;
      if (family === 0 && entryLength === 0) break;
      const printed = sreText(r, family, offset, entryLength, at, left);
      emit(printed.text);
      if (!printed.ok) throw new Truncated();
      if (left < entryLength) throw new Truncated();
      at += entryLength;
      left -= entryLength;
    }
  }
  if (linkLevel) emit(`, proto ${ETHERTYPE_NAMES[protocol] ?? 'unknown'} (0x${protocol.toString(16).padStart(4, '0')})`);
  emit(`, length ${length}`);
  emit(verbose < 1 ? ': ' : '\n\t');
  if (protocol === ETHERTYPE_PPP) emit(left > 0 ? `: ${printPpp(r.bytes.slice(at), left)}` : '');
  else emit(printInner(protocol, r.bytes.slice(at), left));
}

function version1(r: Reader, length: number, verbose: number, linkLevel: boolean, printPpp: GrePppPrinter, emit: (text: string) => void): void {
  let at = 0;
  let left = length;
  const flags = r.u16(at);
  left -= 2;
  at += 2;
  if (verbose) emit(`, Flags [${bitTokens(FLAGS, flags)}]`);
  if (left < 2) throw new Truncated();
  const protocol = r.u16(at);
  left -= 2;
  at += 2;
  if (flags & KP) {
    if (left < 4) throw new Truncated();
    emit(`, call ${r.u32(at) & 0xffff}`);
    left -= 4;
    at += 4;
  }
  if (flags & SP) {
    if (left < 4) throw new Truncated();
    emit(`, seq ${r.u32(at)}`);
    at += 4;
    left -= 4;
  }
  if (flags & AP) {
    if (left < 4) throw new Truncated();
    emit(`, ack ${r.u32(at)}`);
    at += 4;
    left -= 4;
  }
  if ((flags & SP) === 0) emit(', no-payload');
  if (linkLevel) emit(`, proto ${ETHERTYPE_NAMES[protocol] ?? 'unknown'} (0x${protocol.toString(16).padStart(4, '0')})`);
  emit(`, length ${length}`);
  if ((flags & SP) === 0) return;
  emit(verbose < 1 ? ': ' : '\n\t');
  emit(protocol === ETHERTYPE_PPP ? printPpp(r.bytes.slice(at), left) : `gre-proto-0x${protocol.toString(16)}`);
}

export function greText(bytes: readonly number[], length: number, verbose: number, linkLevel: boolean, printInner: GreInnerPrinter, printPpp: GrePppPrinter): string {
  const r = new Reader(bytes);
  let text = '';
  const emit = (piece: string): void => { text += piece; };
  try {
    if (length < 2) throw new Truncated();
    const version = r.u16(0) & VERSION_MASK;
    emit(`GREv${version}`);
    if (version === 0) version0(r, length, verbose, linkLevel, printInner, printPpp, emit);
    else if (version === 1) version1(r, length, verbose, linkLevel, printPpp, emit);
    else emit(' ERROR: unknown-version');
  } catch (error) {
    if (error instanceof Truncated) return text + TRUNCATED;
    throw error;
  }
  return text;
}

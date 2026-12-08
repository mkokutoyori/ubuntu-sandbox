export const SLIP_HEADER_BYTES = 16;
import { Truncated } from './TcpdumpTruncated';

const DIRECTION_IN = 0;
const DIRECTION_OUT = 1;
const TYPE_IP = 0x40;
const TYPE_UNCOMPRESSED_TCP = 0x70;
const TYPE_COMPRESSED_TCP = 0x80;
const NEW_C = 0x40;
const NEW_I = 0x20;
const NEW_S = 0x08;
const NEW_A = 0x04;
const NEW_W = 0x02;
const NEW_U = 0x01;
const SPECIAL_I = NEW_S | NEW_W | NEW_U;
const SPECIAL_D = NEW_S | NEW_A | NEW_W | NEW_U;
const SPECIALS_MASK = NEW_S | NEW_A | NEW_W | NEW_U;
const CONNECTIONS = 256;

export interface SlipMeta {
  readonly cut: boolean;
  readonly originalLength: number;
  readonly ipVersion: number;
  readonly payloadCut: boolean;
  readonly bsdos: boolean;
}

export class SlipHistory {
  readonly lastLength: number[][] = [new Array<number>(CONNECTIONS).fill(0), new Array<number>(CONNECTIONS).fill(0)];
  lastConnection = 255;
}

export function slipParse(data: Uint8Array, originalLength: number, bsdos: boolean): SlipMeta {
  if (data.length < SLIP_HEADER_BYTES || originalLength < SLIP_HEADER_BYTES) return { cut: true, originalLength, ipVersion: 0, payloadCut: false, bsdos };
  return { cut: false, originalLength, ipVersion: data.length > SLIP_HEADER_BYTES ? data[SLIP_HEADER_BYTES] >> 4 : 0, payloadCut: data.length === SLIP_HEADER_BYTES, bsdos };
}

function payloadLength(ip: readonly number[], length: number): number {
  const byte = (index: number): number => {
    if (index >= ip.length) throw new Truncated();
    return ip[index];
  };
  byte(19);
  let words = byte(0) & 0x0f;
  byte(words * 4 + 19);
  words += byte(words * 4 + 12) >> 4;
  return (length - words * 4) >>> 0;
}

export interface SlipLine {
  readonly text: string;
  readonly truncated: boolean;
}

function windowChange(out: { text: string }, bytes: readonly number[], at: number): number {
  const byte = (index: number): number => {
    if (index >= bytes.length) throw new Truncated();
    return bytes[index];
  };
  let value = byte(at);
  let next = at + 1;
  if (value === 0) {
    value = (byte(next) << 8) | byte(next + 1);
    if (value & 0x8000) value -= 0x10000;
    next += 2;
  }
  out.text += value >= 0 ? ` W+${value}` : ` W${value}`;
  return next;
}

function plainChange(out: { text: string }, label: string, bytes: readonly number[], at: number): number {
  const byte = (index: number): number => {
    if (index >= bytes.length) throw new Truncated();
    return bytes[index];
  };
  let value = byte(at);
  let next = at + 1;
  if (value === 0) {
    value = (byte(next) << 8) | byte(next + 1);
    next += 2;
  }
  out.text += ` ${label}${value}`;
  return next;
}

export function slipLinkText(link: readonly number[], ip: readonly number[], length: number, history: SlipHistory): SlipLine {
  const out = { text: '' };
  const byte = (bytes: readonly number[], index: number): number => {
    if (index >= bytes.length) throw new Truncated();
    return bytes[index];
  };
  try {
    let direction = byte(link, 0);
    if (direction === DIRECTION_IN) out.text += 'I ';
    else if (direction === DIRECTION_OUT) out.text += 'O ';
    else {
      out.text += `Invalid direction ${direction} `;
      direction = -1;
    }
    const chdr = byte(link, 1);
    const kind = chdr & 0xf0;
    const wholeLength = (): number => payloadLength(ip, length);
    if (kind === TYPE_IP) {
      out.text += `ip ${length + SLIP_HEADER_BYTES}: `;
    } else if (kind === TYPE_UNCOMPRESSED_TCP) {
      history.lastConnection = byte(link, 1 + 9);
      out.text += `utcp ${history.lastConnection}: `;
      if (direction === -1) return { text: out.text, truncated: false };
      history.lastLength[direction][history.lastConnection] = wholeLength();
    } else {
      if (direction === -1) return { text: out.text, truncated: false };
      if (chdr & TYPE_COMPRESSED_TCP) {
        compressed(out, link.slice(1), ip, length, direction, history);
        out.text += ': ';
      } else {
        out.text += `slip-${chdr}!: `;
      }
    }
    return { text: out.text, truncated: false };
  } catch (error) {
    if (error instanceof Truncated) return { text: out.text, truncated: true };
    throw error;
  }
}

function compressed(out: { text: string }, chdr: readonly number[], ip: readonly number[], length: number, direction: number, history: SlipHistory): void {
  const byte = (bytes: readonly number[], index: number): number => {
    if (index >= bytes.length) throw new Truncated();
    return bytes[index];
  };
  let at = 0;
  const flags = byte(chdr, at);
  at++;
  if (flags & NEW_C) {
    history.lastConnection = byte(chdr, at);
    at++;
    out.text += `ctcp ${history.lastConnection}`;
  } else {
    out.text += 'ctcp *';
  }
  at += 2;
  const last = history.lastLength[direction];
  switch (flags & SPECIALS_MASK) {
    case SPECIAL_I:
      out.text += ` *SA+${last[history.lastConnection]}`;
      break;
    case SPECIAL_D:
      out.text += ` *S+${last[history.lastConnection]}`;
      break;
    default:
      if (flags & NEW_U) at = plainChange(out, 'U=', chdr, at);
      if (flags & NEW_W) at = windowChange(out, chdr, at);
      if (flags & NEW_A) at = plainChange(out, 'A+', chdr, at);
      if (flags & NEW_S) at = plainChange(out, 'S+', chdr, at);
  }
  if (flags & NEW_I) at = plainChange(out, 'I+', chdr, at);
  last[history.lastConnection] = payloadLength(ip, length);
  out.text += ` ${last[history.lastConnection]} (${at})`;
}

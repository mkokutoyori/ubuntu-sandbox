import { DHCPPacket } from '@/network/dhcp/DHCPPacket';
import { BOOTP_TAGS } from './TcpdumpBootpTags';
import { signalLongjmp } from './TcpdumpTruncated';

export interface BootpOption {
  readonly code: number;
  readonly data: readonly number[];
}

export interface BootpInfo {
  readonly op: number;
  readonly htype: number;
  readonly hlen: number;
  readonly hops: number;
  readonly xid: number;
  readonly secs: number;
  readonly flags: number;
  readonly ciaddr: string;
  readonly yiaddr: string;
  readonly siaddr: string;
  readonly giaddr: string;
  readonly chaddr: string;
  readonly sname: string;
  readonly file: string;
  readonly options: readonly BootpOption[];
  readonly available: number;
  readonly cookie: boolean;
  readonly vendorWord: number | null;
}

const FIXED_HEADER = 236;
const MAGIC_COOKIE = [0x63, 0x82, 0x53, 0x63];

function address(bytes: readonly number[], at: number): string {
  return `${bytes[at]}.${bytes[at + 1]}.${bytes[at + 2]}.${bytes[at + 3]}`;
}

function mac(bytes: readonly number[], at: number, length: number): string {
  return bytes.slice(at, at + length).map(byte => byte.toString(16).padStart(2, '0')).join(':');
}

function text(bytes: readonly number[], at: number, width: number): string {
  let out = '';
  for (let i = 0; i < width && bytes[at + i] !== 0; i++) out += String.fromCharCode(bytes[at + i]);
  return out;
}

export interface BootpPadding {
  readonly before: ReadonlyMap<number, number>;
  readonly trailing: number;
  readonly end: boolean;
}

export function bootpPadding(payload: readonly number[]): BootpPadding | null {
  if (payload.length < FIXED_HEADER + 4 || MAGIC_COOKIE.some((value, index) => payload[FIXED_HEADER + index] !== value)) return null;
  const before = new Map<number, number>();
  let pads = 0;
  let index = 0;
  let at = FIXED_HEADER + 4;
  while (at < payload.length) {
    const code = payload[at++];
    if (code === 0) { pads++; continue; }
    if (pads > 0) { before.set(index, pads); pads = 0; }
    if (code === 255) {
      let trailing = 0;
      while (at < payload.length && payload[at] === 0) { trailing++; at++; }
      return { before, trailing, end: true };
    }
    if (at >= payload.length) break;
    at += 1 + payload[at];
    index++;
  }
  if (pads > 0) before.set(index, pads);
  return { before, trailing: 0, end: false };
}

function padLine(count: number): string {
  return `\n\t    PAD (0), length 0${count > 1 ? `, occurs ${count}` : ''}`;
}

export function decodeBootp(packet: DHCPPacket): BootpInfo | null {
  try { return decodeBootpBytes([...packet.serialize()]); } catch { return null; }
}

export function decodeBootpBytes(bytes: readonly number[]): BootpInfo | null {
  if (bytes.length === 0) return null;
  const byteAt = (at: number): number => bytes[at] ?? 0;
  const hasVendor = bytes.length >= FIXED_HEADER + 4;
  const cookie = hasVendor && MAGIC_COOKIE.every((value, index) => bytes[FIXED_HEADER + index] === value);
  const options: BootpOption[] = [];
  if (cookie) {
    for (let at = FIXED_HEADER + 4; at < bytes.length;) {
      const code = bytes[at++];
      if (code === 0) continue;
      if (code === 255) { options.push({ code, data: [] }); break; }
      const length = bytes[at++];
      options.push({ code, data: bytes.slice(at, at + length) });
      at += length;
    }
  }
  const view = Array.from({ length: Math.max(bytes.length, FIXED_HEADER + 4) }, (_, at) => byteAt(at));
  return {
    op: byteAt(0), htype: byteAt(1), hlen: byteAt(2), hops: byteAt(3),
    xid: ((byteAt(4) << 24) | (byteAt(5) << 16) | (byteAt(6) << 8) | byteAt(7)) >>> 0,
    secs: (byteAt(8) << 8) | byteAt(9), flags: (byteAt(10) << 8) | byteAt(11),
    ciaddr: address(view, 12), yiaddr: address(view, 16), siaddr: address(view, 20), giaddr: address(view, 24),
    chaddr: mac(view, 28, byteAt(2) || 6),
    sname: text(view, 44, 64), file: text(view, 108, 128), options,
    available: bytes.length, cookie,
    vendorWord: hasVendor ? ((byteAt(FIXED_HEADER) * 0x1000000) + (byteAt(FIXED_HEADER + 1) << 16) + (byteAt(FIXED_HEADER + 2) << 8) + byteAt(FIXED_HEADER + 3)) : null,
  };
}

const MESSAGE_TYPES: Readonly<Record<number, string>> = {
  1: 'Discover', 2: 'Offer', 3: 'Request', 4: 'Decline', 5: 'ACK', 6: 'NACK', 7: 'Release', 8: 'Inform',
  10: 'LeaseQuery', 11: 'LeaseUnassigned', 12: 'LeaseUnknown', 13: 'LeaseActive',
};

const HARDWARE_TYPES: Readonly<Record<number, string>> = { 1: 'ether', 6: 'ieee802', 7: 'arcnet' };
const OVERLOAD: Readonly<Record<number, string>> = { 1: 'file', 2: 'sname', 3: 'file+sname' };
const NETBIOS_NODE: Readonly<Record<number, string>> = { 1: 'b-node', 2: 'p-node', 4: 'm-node', 8: 'h-node' };
const AGENT_SUBOPTIONS: Readonly<Record<number, string>> = { 1: 'Circuit-ID', 2: 'Remote-ID', 6: 'Subscriber-ID' };

function ascii(data: readonly number[]): string {
  return data.map(byte => (byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : `\\${byte.toString(8).padStart(3, '0')}`)).join('');
}

function unsigned(data: readonly number[], at: number, width: number): number {
  let value = 0;
  for (let i = 0; i < width; i++) value = value * 256 + data[at + i];
  return value;
}

function special(tag: number, data: readonly number[]): string {
  switch (tag) {
    case 46: return data.length < 1 ? '[length < 1 byte]' : (NETBIOS_NODE[data[0]] ?? '');
    case 52: return data.length < 1 ? '[length < 1 byte]' : (OVERLOAD[data[0]] ?? '');
    case 61: {
      if (data.length < 1) return '[length < 1 byte]';
      if (data[0] === 0) return `"${ascii(data.slice(1))}"`;
      const kind = HARDWARE_TYPES[data[0]] ?? `hardware-type ${data[0]},`;
      return `${kind} ${data.slice(1).map(byte => byte.toString(16).padStart(2, '0')).join(':')}`;
    }
    case 81: {
      if (data.length < 3) return '[length < 3 bytes]';
      const flags = [[1, 'S'], [2, 'O'], [4, 'E'], [8, 'N']].filter(([bit]) => (data[0] & (bit as number)) !== 0).map(([, name]) => name).join('');
      let out = data[0] & 0x0f ? `[${flags}] ` : '';
      if (data[1] || data[2]) out += `${data[1]}/${data[2]} `;
      return `${out}"${ascii(data.slice(3))}"`;
    }
    case 82: {
      let out = '';
      for (let at = 0; at + 2 <= data.length;) {
        const sub = data[at];
        const length = data[at + 1];
        at += 2;
        const name = AGENT_SUBOPTIONS[sub] ?? 'Unknown';
        if (length > data.length - at) return `${out}\n\t      ${name} SubOption ${sub}, length ${length}: length goes past end of option`;
        out += `\n\t      ${name} SubOption ${sub}, length ${length}: ${ascii(data.slice(at, at + length))}`;
        at += length;
      }
      return out;
    }
    case 121:
    case 249: {
      if (data.length < 5) return '[length < 5 bytes]';
      const routes: string[] = [];
      for (let at = 0; at < data.length;) {
        const width = data[at++];
        const octets = Math.ceil(width / 8);
        if (width > 32 || data.length - at < octets + 4) return `${routes.join(',')}[Mask width (${width}) > 32]`;
        let destination = width === 0 ? 'default' : data.slice(at, at + octets).join('.') + '.0'.repeat(4 - octets) + `/${width}`;
        at += octets;
        destination = `(${destination}:${address(data, at)})`;
        at += 4;
        routes.push(destination);
      }
      return routes.join(',');
    }
    case 77: {
      let out = '';
      let instance = 1;
      for (let at = 0; at < data.length; instance++) {
        const length = data[at++];
        out += `\n\t      instance#${instance}: "${ascii(data.slice(at, at + length))}", length ${length}`;
        at += length;
      }
      return out;
    }
    case 108: return data.length === 4 ? String(unsigned(data, 0, 4)) : '[length != 4 bytes]';
    default: return `[unknown special tag ${tag}, size ${data.length}]`;
  }
}

function dataText(tag: number, format: string, data: readonly number[]): string {
  let kind = format;
  if (kind === '?') kind = data.length & 1 ? 'b' : data.length & 2 ? 's' : 'l';
  switch (kind) {
    case 'a': return `"${ascii(data)}"`;
    case 'i': case 'l': case 'L': {
      const items: string[] = [];
      for (let at = 0; at + 4 <= data.length; at += 4) {
        items.push(kind === 'i' ? address(data, at) : kind === 'L' ? String(unsigned(data, at, 4) | 0) : String(unsigned(data, at, 4)));
      }
      return items.join(',');
    }
    case 'p': {
      if (data.length < 8 || data.length % 8 !== 0) return `${data.length === 0 ? ' ' : ''}[length != N x 8 bytes]`;
      const pairs: string[] = [];
      for (let at = 0; at < data.length; at += 8) pairs.push(`(${address(data, at)}:${address(data, at + 4)})`);
      return pairs.join(',');
    }
    case 's': {
      const items: string[] = [];
      for (let at = 0; at + 2 <= data.length; at += 2) items.push(String(unsigned(data, at, 2)));
      return items.join(',');
    }
    case 'B': return data.length !== 1 ? '[length != 1 byte]' : data[0] === 0 ? 'N' : data[0] === 1 ? 'Y' : `${data[0]}?`;
    case 'x': return data.map(byte => byte.toString(16).padStart(2, '0')).join(':');
    case '$': return special(tag, data);
    default: return data.join('.');
  }
}

function optionLines(info: BootpInfo, verbose: number, padding: BootpPadding | null): string {
  let out = '\n\t  Vendor-rfc1048 Extensions\n\t    Magic Cookie 0x63825363';
  const padded = verbose >= 3 ? padding : null;
  let index = 0;
  for (const option of info.options) {
    const run = padded?.before.get(index++) ?? 0;
    if (run > 0) out += padLine(run);
    if (option.code === 255 && padded !== null && !padded.end) break;
    if (option.code === 255) return verbose >= 3 ? `${out}\n\t    END (255), length 0${(padded?.trailing ?? 0) > 0 ? padLine(padded?.trailing ?? 0) : ''}` : out;
    const [format, name] = BOOTP_TAGS[option.code] ?? ['?', 'Unknown'];
    const length = option.data.length;
    out += `\n\t    ${name} (${option.code}), length ${length}${length > 0 ? ': ' : ''}`;
    if (option.code === 53 && length === 1) { out += MESSAGE_TYPES[option.data[0]] ?? `Unknown (${option.data[0]})`; continue; }
    if (option.code === 55) {
      option.data.forEach((tag, index) => {
        out += index % 4 === 0 ? '\n\t      ' : ', ';
        out += `${(BOOTP_TAGS[tag] ?? ['?', 'Unknown'])[1]} (${tag})`;
      });
      continue;
    }
    if (length > 0) out += dataText(option.code, format === ' ' ? '?' : format, option.data);
  }
  const last = padded?.before.get(index) ?? 0;
  return last > 0 ? out + padLine(last) : out;
}

const BOOTP_TRUNCATED = ' [|bootp]';

export function bootpText(info: BootpInfo, verbose: number, length: number, padding: BootpPadding | null = null): string {
  const op = info.op === 1 ? 'Request' : info.op === 2 ? 'Reply' : `unknown (0x${info.op.toString(16).padStart(2, '0')})`;
  const from = info.op === 1 && info.htype === 1 && info.hlen === 6 ? ` from ${info.chaddr}` : '';
  if (info.available < 3 || (from !== '' && info.available < 34)) {
    signalLongjmp();
    return `BOOTP/DHCP, ${op}${BOOTP_TRUNCATED}`;
  }
  let line = `BOOTP/DHCP, ${op}${from}, length ${length}`;
  if (verbose === 0) return line;
  if (info.available < 10) return line + BOOTP_TRUNCATED;
  if (info.htype !== 1) line += `, htype ${info.htype}`;
  if (info.htype !== 1 || info.hlen !== 6) line += `, hlen ${info.hlen}`;
  if (info.hops) line += `, hops ${info.hops}`;
  if (info.xid) line += `, xid 0x${info.xid.toString(16)}`;
  if (info.secs) line += `, secs ${info.secs}`;
  if (info.available < 12) return line + BOOTP_TRUNCATED;
  line += `, Flags [${info.flags & 0x8000 ? 'Broadcast' : 'none'}]`;
  if (verbose > 1) line += ` (0x${info.flags.toString(16).padStart(4, '0')})`;
  if (info.available < 28) return line + BOOTP_TRUNCATED;
  if (info.ciaddr !== '0.0.0.0') line += `\n\t  Client-IP ${info.ciaddr}`;
  if (info.yiaddr !== '0.0.0.0') line += `\n\t  Your-IP ${info.yiaddr}`;
  if (info.siaddr !== '0.0.0.0') line += `\n\t  Server-IP ${info.siaddr}`;
  if (info.giaddr !== '0.0.0.0') line += `\n\t  Gateway-IP ${info.giaddr}`;
  if (info.htype === 1 && info.hlen === 6) {
    if (info.available < 34) return line + BOOTP_TRUNCATED;
    line += `\n\t  Client-Ethernet-Address ${info.chaddr}`;
  }
  if (info.available < 45) return line + BOOTP_TRUNCATED;
  if (info.sname) line += `\n\t  sname "${info.sname}"`;
  if (info.available < 109) return line + BOOTP_TRUNCATED;
  if (info.file) line += `\n\t  file "${info.file}"`;
  if (info.vendorWord === null) return line + BOOTP_TRUNCATED;
  if (!info.cookie) return info.vendorWord !== 0 ? `${line}\n\t  Vendor-#0x${info.vendorWord.toString(16)}` : line;
  return line + optionLines(info, verbose, padding);
}

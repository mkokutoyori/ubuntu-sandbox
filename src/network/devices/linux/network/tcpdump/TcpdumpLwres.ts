import { RR_TYPE_NAMES } from '@/network/dns/wire/RRTypeNames';
import { printableByte } from './TcpdumpHex';
import { DNS_CLASS_NAMES } from './TcpdumpDomain';
import { unsignedRelativeTime } from './TcpdumpTime';
import { ipv6Text } from './TcpdumpTokens';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

export const LWRES_PORT = 921;

const HEADER_BYTES = 28;
const ADDRESS_HEADER_BYTES = 6;
const TRUNCATED = ' [|lwres]';
const INVALID = ' (invalid)';
const PACKET_VERSION = 0;
const FLAG_RESPONSE = 0x0001;
const CLASS_IN = 1;
const ADDRESS_V4 = 0x1;
const ADDRESS_V6 = 0x2;

const OP_NOOP = 0x00000000;
const OP_GETADDRSBYNAME = 0x00010001;
const OP_GETNAMEBYADDR = 0x00010002;
const OP_GETRDATABYNAME = 0x00010003;
const OPCODES: Readonly<Record<number, string>> = {
  [OP_NOOP]: 'noop', [OP_GETADDRSBYNAME]: 'getaddrsbyname', [OP_GETNAMEBYADDR]: 'getnamebyaddr', [OP_GETRDATABYNAME]: 'getrdatabyname',
};

class Invalid extends Error {}

function hex(value: number, width = 0): string {
  return value.toString(16).padStart(width, '0');
}

export function lwresText(bytes: readonly number[], length: number, verbose: number, host: (address: string) => string): string {
  let text = '';
  const byteAt = (index: number): number => {
    if (index >= bytes.length) throw new LongjmpTruncated();
    return bytes[index];
  };
  const u16 = (index: number): number => (byteAt(index) << 8) | byteAt(index + 1);
  const u32 = (index: number): number => ((byteAt(index) << 24) | (byteAt(index + 1) << 16) | (byteAt(index + 2) << 8) | byteAt(index + 3)) >>> 0;
  const need = (index: number, count: number): void => {
    if (index + count > bytes.length) throw new LongjmpTruncated();
  };
  const printName = (count: number, at: number): number => {
    text += ' ';
    for (let i = 0; i < count; i++) text += printableByte(byteAt(at + i));
    if (byteAt(at + count)) text += ' (not NUL-terminated!)';
    return count + 1;
  };
  const printNameLength = (at: number): number => 2 + printName(u16(at), at + 2);
  const printBinaryLength = (at: number): number => {
    const count = u16(at);
    for (let i = 0; i < count; i++) text += hex(byteAt(at + 2 + i), 2);
    return 2 + count;
  };
  const printAddress = (at: number): number => {
    const count = u16(at + 4);
    let cursor = at + ADDRESS_HEADER_BYTES;
    need(cursor, count);
    const family = u32(at);
    if (family === 1) {
      if (count < 4) return -1;
      text += ` ${host(`${byteAt(cursor)}.${byteAt(cursor + 1)}.${byteAt(cursor + 2)}.${byteAt(cursor + 3)}`)}`;
      cursor += 4;
    } else if (family === 2) {
      if (count < 16) return -1;
      need(cursor, 16);
      text += ` ${host(ipv6Text(bytes, cursor))}`;
      cursor += 16;
    } else {
      text += ` ${family}/`;
      for (let i = 0; i < count; i++) text += hex(byteAt(cursor++), 2);
    }
    return cursor - at;
  };
  try {
    byteAt(HEADER_BYTES - 1);
    text += ' lwres';
    const packetLength = u32(0);
    const version = u16(4);
    if (verbose || version !== PACKET_VERSION) text += ` v${version}`;
    let end = packetLength;
    let unsupported = false;
    if (version === PACKET_VERSION) {
      const flags = u16(6);
      const response = (flags & FLAG_RESPONSE) !== 0;
      const opcode = u32(12);
      text += ` ${OPCODES[opcode] ?? `#0x${hex(opcode)}`}${response ? '' : '?'}`;
      if (flags & ~FLAG_RESPONSE) text += `[0x${hex(flags)}]`;
      if (verbose > 1) {
        text += ` (serial:0x${hex(u32(8))} result:0x${hex(u32(16))} recvlen:${u32(20)}`;
        if (verbose > 2) text += ` authtype:0x${hex(u16(24))} authlen:${u16(26)}`;
        text += ')';
      }
      const p = HEADER_BYTES;
      end = p;
      if (!response) {
        switch (opcode) {
          case OP_NOOP:
            break;
          case OP_GETADDRSBYNAME: {
            byteAt(p + 9);
            if (verbose > 2) text += ` flags:0x${hex(u32(p))}`;
            const types = u32(p + 4);
            switch (types & (ADDRESS_V4 | ADDRESS_V6)) {
              case ADDRESS_V4: text += ' IPv4'; break;
              case ADDRESS_V6: text += ' IPv6'; break;
              case ADDRESS_V4 | ADDRESS_V6: text += ' IPv4/6'; break;
            }
            if (types & ~(ADDRESS_V4 | ADDRESS_V6)) text += `[0x${hex(types)}]`;
            end = p + 10;
            end += printName(u16(p + 8), end);
            break;
          }
          case OP_GETNAMEBYADDR: {
            need(p, 4);
            if (verbose > 2) text += ` flags:0x${hex(u32(p))}`;
            end = p + 4;
            const advance = printAddress(end);
            if (advance < 0) throw new Invalid();
            end += advance;
            break;
          }
          case OP_GETRDATABYNAME: {
            byteAt(p + 9);
            if (verbose > 2) text += ` flags:0x${hex(u32(p))}`;
            text += ` ${RR_TYPE_NAMES[u16(p + 6)] ?? `Type${u16(p + 6)}`}`;
            if (u16(p + 4) !== CLASS_IN) text += ` ${DNS_CLASS_NAMES[u16(p + 4)] ?? `Class${u16(p + 4)}`}`;
            end = p + 10;
            end += printName(u16(p + 8), end);
            break;
          }
          default:
            unsupported = true;
        }
      } else {
        switch (opcode) {
          case OP_NOOP:
            break;
          case OP_GETADDRSBYNAME: {
            byteAt(p + 9);
            if (verbose > 2) text += ` flags:0x${hex(u32(p))}`;
            text += ` ${u16(p + 4)}/${u16(p + 6)}`;
            end = p + 10;
            end += printName(u16(p + 8), end);
            for (let i = 0, count = u16(p + 4); i < count; i++) end += printNameLength(end);
            for (let i = 0, count = u16(p + 6); i < count; i++) {
              const advance = printAddress(end);
              if (advance < 0) throw new Invalid();
              end += advance;
            }
            break;
          }
          case OP_GETNAMEBYADDR: {
            byteAt(p + 7);
            if (verbose > 2) text += ` flags:0x${hex(u32(p))}`;
            text += ` ${u16(p + 4)}`;
            end = p + 8;
            end += printName(u16(p + 6), end);
            for (let i = 0, count = u16(p + 4); i < count; i++) end += printNameLength(end);
            break;
          }
          case OP_GETRDATABYNAME: {
            byteAt(p + 15);
            if (verbose > 2) text += ` flags:0x${hex(u32(p))}`;
            text += ` ${RR_TYPE_NAMES[u16(p + 6)] ?? `Type${u16(p + 6)}`}`;
            if (u16(p + 4) !== CLASS_IN) text += ` ${DNS_CLASS_NAMES[u16(p + 4)] ?? `Class${u16(p + 4)}`}`;
            text += ` TTL ${unsignedRelativeTime(u32(p + 8))}`;
            text += ` ${u16(p + 12)}/${u16(p + 14)}`;
            end = p + 16;
            end += printNameLength(end);
            for (let i = 0, count = u16(p + 12); i < count; i++) end += printBinaryLength(end);
            for (let i = 0, count = u16(p + 14); i < count; i++) end += printBinaryLength(end);
            break;
          }
          default:
            unsupported = true;
        }
      }
    }
    if (packetLength !== length) text += ` [len: ${packetLength} != ${length}]`;
    if (!unsupported && end < packetLength) text += '[extra]';
  } catch (error) {
    if (error instanceof Truncated) return text + TRUNCATED;
    if (error instanceof Invalid) return text + INVALID;
    throw error;
  }
  return text;
}

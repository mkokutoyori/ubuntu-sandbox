import { hexPrintLines } from './TcpdumpHex';
import { bitTokens, ipv6Text, type BitToken } from './TcpdumpTokens';
import { Truncated } from './TcpdumpTruncated';

const HEADER_BYTES = 16;
const TYPE_HELLO = 1;
const TYPE_DD = 2;
const TYPE_LS_REQ = 3;
const TYPE_LS_UPDATE = 4;
const TYPE_LS_ACK = 5;
const LSA_HEADER_BYTES = 20;
const LLS_HEADER_BYTES = 4;
const AT_HEADER_BYTES = 16;
const OPTION_L = 0x0200;
const TYPE_MASK = 0x1fff;
const SCOPE_MASK = 0x6000;
const SCOPE_AREA = 0x2000;
const SCOPE_AS = 0x4000;
const SCOPE_LINK_LOCAL = 0x0000;
const U_BIT = 0x8000;
const METRIC_MASK = 0x00ffffff;
const FLAG_FORWARD = 0x02000000;
const FLAG_ROUTE_TAG = 0x01000000;
const FLAG_EXTERNAL_TYPE_2 = 0x80000000;
const TRUNCATED = ' [|ospf3]';

const OPTIONS: readonly BitToken[] = [
  [0x01, 'V6'], [0x02, 'External'], [0x04, 'Deprecated'], [0x08, 'NSSA'], [0x10, 'Router'], [0x20, 'Demand Circuit'],
  [0x0100, 'AFs Support'], [0x0200, 'LLS'], [0x0400, 'Authentication Trailer'],
];
const ROUTER_FLAGS: readonly BitToken[] = [
  [0x01, 'ABR'], [0x02, 'External'], [0x04, 'Virtual-Link Endpoint'], [0x08, 'Deprecated'], [0x10, 'NSSA Translator'],
];
const EXTERNAL_FLAGS: readonly BitToken[] = [
  [FLAG_EXTERNAL_TYPE_2, 'External Type 2'], [FLAG_FORWARD, 'Forwarding'], [FLAG_ROUTE_TAG, 'Tag'],
];
const DD_FLAGS: readonly BitToken[] = [[0x04, 'Init'], [0x02, 'More'], [0x01, 'Master'], [0x10, 'IPv6 MTU']];
const PREFIX_OPTIONS: readonly BitToken[] = [
  [0x01, 'No Unicast'], [0x02, 'Local address'], [0x04, 'Deprecated'], [0x08, 'Propagate'], [0x10, 'Down'], [0x20, 'N-bit'],
];
const PACKET_TYPES: Readonly<Record<number, string>> = {
  1: 'Hello', 2: 'Database Description', 3: 'LS-Request', 4: 'LS-Update', 5: 'LS-Ack',
};
const LSA_TYPES: Readonly<Record<number, string>> = {
  1: 'Router', 2: 'Network', 3: 'Inter-Area Prefix', 4: 'Inter-Area Router', 5: 'External', 6: 'Deprecated', 7: 'NSSA',
  8: 'Link', 9: 'Intra-Area Prefix', 10: 'Intra-Area TE', 11: 'Grace', 12: 'Router Information', 13: 'Inter-AS-TE', 14: 'Layer 1 VPN',
};
const SCOPES: Readonly<Record<number, string>> = { 0x0000: 'Link Local', 0x2000: 'Area Local', 0x4000: 'Domain Wide' };

export type AddressName = (address: string) => string;

function dotted(bytes: readonly number[], at: number): string {
  return [0, 1, 2, 3].map((i) => bytes[at + i]).join('.');
}

class Reader {
  constructor(readonly bytes: readonly number[]) {}

  u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new Truncated();
    return this.bytes[at];
  }

  u16(at: number): number {
    return (this.u8(at) << 8) | this.u8(at + 1);
  }

  u32(at: number): number {
    return ((this.u8(at) << 24) | (this.u8(at + 1) << 16) | (this.u8(at + 2) << 8) | this.u8(at + 3)) >>> 0;
  }

  id(at: number, name: AddressName): string {
    this.u32(at);
    return name(dotted(this.bytes, at));
  }

  check(at: number, length: number): void {
    if (length > 0) this.u8(at + length - 1);
  }
}

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, '0');
}

class Ospf6Printer {
  text = '';

  constructor(private readonly r: Reader, private readonly verbose: number, private readonly name: AddressName) {}

  private emit(piece: string): void {
    this.text += piece;
  }

  private unknownData(at: number, length: number, ident: string): void {
    this.r.check(at, length);
    this.emit(hexPrintLines(this.r.bytes.slice(at, at + length), ident));
  }

  private lsType(type: number, idAt: number): void {
    const scope = type & SCOPE_MASK;
    this.emit(`\n\t    ${LSA_TYPES[type & TYPE_MASK] ?? 'Unknown'} LSA (${type & TYPE_MASK}), ${SCOPES[scope] ?? 'Unknown'} Scope${type & U_BIT ? ', transitive' : ''}, LSA-ID ${this.r.id(idAt, this.name)}`);
  }

  private lsaHeader(at: number, dataEnd: number): void {
    const r = this.r;
    if (at + LSA_HEADER_BYTES > dataEnd) throw new Truncated();
    this.emit(`\n\t  Advertising Router ${r.id(at + 8, this.name)}, seq 0x${hex(r.u32(at + 12), 8)}, age ${r.u16(at)}s, length ${r.u16(at + 18) - LSA_HEADER_BYTES}`);
    this.lsType(r.u16(at + 2), at + 4);
  }

  private prefix(at: number, length: number): number {
    const r = this.r;
    if (length < 4) throw new Truncated();
    r.check(at, 4);
    const prefixLength = r.u8(at);
    const words = Math.floor((prefixLength + 31) / 32);
    if (words * 4 > 16) {
      this.emit(` bogus prefixlen /${prefixLength}`);
      throw new Truncated();
    }
    if (length - 4 < words * 4) throw new Truncated();
    const address = new Array<number>(16).fill(0);
    for (let i = 0; i < words * 4; i++) address[i] = r.u8(at + 4 + i);
    this.emit(`\n\t\t${ipv6Text(address, 0)}/${prefixLength}`);
    const options = r.u8(at + 1);
    if (options) this.emit(`, Options [${bitTokens(PREFIX_OPTIONS, options)}]`);
    this.emit(`, metric ${r.u16(at + 2)}`);
    return 4 + words * 4;
  }

  private prefixes(start: number, count: number, remaining: number): void {
    let at = start;
    let left = remaining;
    for (let i = count; i > 0; i--) {
      const used = this.prefix(at, left);
      left -= used;
      at += used;
    }
  }

  private lsa(at: number, dataEnd: number): number {
    const r = this.r;
    this.lsaHeader(at, dataEnd);
    const length = r.u16(at + 18);
    if (length < LSA_HEADER_BYTES || at + length > dataEnd) throw new Truncated();
    let left = length - LSA_HEADER_BYTES;
    let tptr = at + LSA_HEADER_BYTES;
    const type = r.u16(at + 2);
    const kind = type & TYPE_MASK;
    const scope = type & SCOPE_MASK;
    if (kind === 1 && scope === SCOPE_AREA) {
      if (left < 4) throw new Truncated();
      left -= 4;
      this.emit(`\n\t      Options [${bitTokens(OPTIONS, r.u32(tptr))}]`);
      this.emit(`, RLA-Flags [${bitTokens(ROUTER_FLAGS, r.u8(tptr))}]`);
      tptr += 4;
      while (left !== 0) {
        if (left < 16) throw new Truncated();
        left -= 16;
        r.check(tptr, 16);
        const linkType = r.u8(tptr);
        const neighborRouter = r.id(tptr + 12, this.name);
        const neighborInterface = r.id(tptr + 8, this.name);
        const interfaceId = r.id(tptr + 4, this.name);
        if (linkType === 4 || linkType === 1) {
          this.emit(`\n\t      ${linkType === 4 ? 'Virtual Link: ' : ''}Neighbor Router-ID ${neighborRouter}\n\t      Neighbor Interface-ID ${neighborInterface}, Interface ${interfaceId}`);
        } else if (linkType === 2) {
          this.emit(`\n\t      Neighbor Network-ID ${neighborRouter}\n\t      Neighbor Interface-ID ${neighborInterface}, Interface ${interfaceId}`);
        } else {
          this.emit(`\n\t      Unknown Router Links Type 0x${hex(linkType, 2)}`);
          return length;
        }
        this.emit(`, metric ${r.u16(tptr + 2)}`);
        tptr += 16;
      }
    } else if (kind === 2 && scope === SCOPE_AREA) {
      if (left < 4) throw new Truncated();
      left -= 4;
      this.emit(`\n\t      Options [${bitTokens(OPTIONS, r.u32(tptr))}]`);
      this.emit('\n\t      Connected Routers:');
      tptr += 4;
      while (left !== 0) {
        if (left < 4) throw new Truncated();
        left -= 4;
        this.emit(`\n\t\t${r.id(tptr, this.name)}`);
        tptr += 4;
      }
    } else if (kind === 3 && scope === SCOPE_AREA) {
      if (left < 4) throw new Truncated();
      left -= 4;
      this.emit(`, metric ${r.u32(tptr) & METRIC_MASK}`);
      tptr += 4;
      while (left !== 0) {
        const used = this.prefix(tptr, left);
        left -= used;
        tptr += used;
      }
    } else if (kind === 5 && scope === SCOPE_AS) {
      if (left < 4) throw new Truncated();
      left -= 4;
      const flags = r.u32(tptr);
      this.emit(`\n\t     Flags [${bitTokens(EXTERNAL_FLAGS, flags)}]`);
      this.emit(` metric ${flags & METRIC_MASK}`);
      tptr += 4;
      const prefixAt = tptr;
      const used = this.prefix(tptr, left);
      left -= used;
      tptr += used;
      if (flags & FLAG_FORWARD) {
        if (left < 16) throw new Truncated();
        left -= 16;
        const forward: number[] = [];
        for (let i = 0; i < 16; i++) forward.push(r.u8(tptr + i));
        this.emit(` forward ${ipv6Text(forward, 0)}`);
        tptr += 16;
      }
      if (flags & FLAG_ROUTE_TAG) {
        if (left < 4) throw new Truncated();
        left -= 4;
        this.emit(` tag ${r.id(tptr, this.name)}`);
        tptr += 4;
      }
      if (r.u8(prefixAt + 2)) {
        if (left < 4) throw new Truncated();
        left -= 4;
        this.emit(` RefLSID: ${r.id(tptr, this.name)}`);
        tptr += 4;
      }
    } else if (kind === 8 && scope === SCOPE_LINK_LOCAL) {
      if (left < 4) throw new Truncated();
      left -= 4;
      r.check(tptr, 4);
      this.emit(`\n\t      Options [${bitTokens(OPTIONS, r.u32(tptr))}]`);
      if (left < 20) throw new Truncated();
      left -= 20;
      const prefixCount = r.u32(tptr + 20);
      const address: number[] = [];
      for (let i = 0; i < 16; i++) address.push(r.u8(tptr + 4 + i));
      this.emit(`\n\t      Priority ${r.u8(tptr)}, Link-local address ${ipv6Text(address, 0)}, Prefixes ${prefixCount}:`);
      this.prefixes(tptr + 24, prefixCount, left);
    } else if (kind === 9 && scope === SCOPE_AREA) {
      if (left < 4) throw new Truncated();
      left -= 4;
      r.check(tptr + 8, 4);
      this.lsType(r.u16(tptr + 2), tptr + 4);
      if (left < 2) throw new Truncated();
      left -= 2;
      const prefixCount = r.u16(tptr);
      this.emit(`\n\t      Prefixes ${prefixCount}:`);
      this.prefixes(tptr + 12, prefixCount, left);
    } else if ((kind === 11 || kind === 10) && scope === SCOPE_LINK_LOCAL) {
      throw new Truncated();
    } else {
      this.unknownData(tptr, left, '\n\t      ');
    }
    return length;
  }

  private llsText(at: number, length: number): number {
    const r = this.r;
    if (length === 0) return 0;
    if (length < LLS_HEADER_BYTES) throw new Truncated();
    this.emit(`\n\tLLS Checksum 0x${hex(r.u16(at), 4)}`);
    const dataLength = r.u16(at + 2);
    this.emit(`, Data Length ${dataLength}`);
    if (dataLength < LLS_HEADER_BYTES || dataLength > length) throw new Truncated();
    r.check(at + 4, dataLength - LLS_HEADER_BYTES);
    return dataLength;
  }

  private authenticationTrailer(at: number, length: number): void {
    const r = this.r;
    if (length === 0) return;
    if (length < AT_HEADER_BYTES) throw new Truncated();
    const type = r.u16(at);
    this.emit(`\n\tAuthentication Type ${type === 1 ? 'HMAC' : `unknown (0x${hex(type, 4)})`}`);
    const dataLength = r.u16(at + 2);
    this.emit(`, Length ${dataLength}`);
    if (dataLength < AT_HEADER_BYTES || dataLength > length) throw new Truncated();
    this.emit(`, SAID ${r.u16(at + 6)}`);
    this.emit(`, CSN 0x${hex(r.u32(at + 8), 8)}`);
    this.emit(`:${hex(r.u32(at + 12), 8)}`);
    r.check(at + 16, dataLength - AT_HEADER_BYTES);
    if (this.verbose > 1) this.unknownData(at + 16, dataLength - AT_HEADER_BYTES, '\n\tAuthentication Data ');
  }

  private body(type: number, dataEnd: number): void {
    const r = this.r;
    const at = HEADER_BYTES;
    if (type === TYPE_HELLO) {
      this.emit(`\n\tOptions [${bitTokens(OPTIONS, r.u32(at + 4) & 0xffffff)}]`);
      this.emit(`\n\t  Hello Timer ${r.u16(at + 8)}s, Dead Timer ${r.u16(at + 10)}s, Interface-ID ${r.id(at, this.name)}, Priority ${r.u8(at + 4)}`);
      if (r.u32(at + 12) !== 0) this.emit(`\n\t  Designated Router ${r.id(at + 12, this.name)}`);
      if (r.u32(at + 16) !== 0) this.emit(`, Backup Designated Router ${r.id(at + 16, this.name)}`);
      if (this.verbose > 1) {
        this.emit('\n\t  Neighbor List:');
        for (let neighbor = at + 20; neighbor < dataEnd; neighbor += 4) this.emit(`\n\t    ${r.id(neighbor, this.name)}`);
      }
    } else if (type === TYPE_DD) {
      this.emit(`\n\tOptions [${bitTokens(OPTIONS, r.u32(at))}]`);
      this.emit(`, DD Flags [${bitTokens(DD_FLAGS, r.u8(at + 7))}]`);
      this.emit(`, MTU ${r.u16(at + 4)}, DD-Sequence 0x${hex(r.u32(at + 8), 8)}`);
      if (this.verbose > 1) for (let header = at + 12; header < dataEnd; header += LSA_HEADER_BYTES) this.lsaHeader(header, dataEnd);
    } else if (type === TYPE_LS_REQ) {
      if (this.verbose > 1) {
        for (let request = at; request < dataEnd; request += 12) {
          r.check(request, 12);
          this.emit(`\n\t  Advertising Router ${r.id(request + 8, this.name)}`);
          this.lsType(r.u16(request + 2), request + 4);
        }
      }
    } else if (type === TYPE_LS_UPDATE) {
      if (this.verbose > 1) {
        let count = r.u32(at);
        let lsa = at + 4;
        while (lsa < dataEnd && count-- > 0) lsa += this.lsa(lsa, dataEnd);
      }
    } else if (type === TYPE_LS_ACK) {
      if (this.verbose > 1) for (let header = at; header < dataEnd; header += LSA_HEADER_BYTES) this.lsaHeader(header, dataEnd);
    }
  }

  packet(length: number): void {
    const r = this.r;
    const type = r.u8(1);
    const label = PACKET_TYPES[type] ?? `unknown packet type (${type})`;
    this.emit(`OSPFv${r.u8(0)}, ${label}, length ${length}`);
    if (label.startsWith('u')) return;
    if (!this.verbose) return;
    const dataLength = r.u16(2);
    if (dataLength > length) {
      this.emit(` [len ${dataLength}]`);
      return;
    }
    this.emit(`\n\tRouter-ID ${r.id(4, this.name)}`);
    this.emit(r.u32(8) !== 0 ? `, Area ${r.id(8, this.name)}` : ', Backbone Area');
    if (r.u8(14)) this.emit(`, Instance ${r.u8(14)}`);
    if (r.u8(0) === 3) {
      this.body(type, dataLength);
      let at = dataLength;
      let left = length - dataLength;
      const options = type === TYPE_HELLO ? r.u32(HEADER_BYTES + 4) : type === TYPE_DD ? r.u32(HEADER_BYTES) : 0;
      if (((type === TYPE_HELLO || type === TYPE_DD) && (options & OPTION_L))) {
        const used = this.llsText(at, left);
        at += used;
        left -= used;
      }
      this.authenticationTrailer(at, left);
    }
  }
}

export function ospf6Text(bytes: readonly number[], length: number, verbose: number, name: AddressName): string {
  const printer = new Ospf6Printer(new Reader(bytes), verbose, name);
  try {
    printer.packet(length);
  } catch (error) {
    if (error instanceof Truncated) return printer.text + TRUNCATED;
    throw error;
  }
  return printer.text;
}

import { IPv6Address } from '@/network/core/types';
import { transportChecksum, WIRE_PROTOCOLS } from './CaptureWire';
import { fqdnText } from './TcpdumpDomain';
import { hexPrintLines, printableByte } from './TcpdumpHex';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const TYPE_NAMES: Readonly<Record<number, string>> = {
  1: 'destination unreachable', 2: 'packet too big', 3: 'time exceeded in-transit', 4: 'parameter problem',
  128: 'echo request', 129: 'echo reply', 130: 'multicast listener query', 131: 'multicast listener report',
  132: 'multicast listener done', 133: 'router solicitation', 134: 'router advertisement',
  135: 'neighbor solicitation', 136: 'neighbor advertisement', 137: 'redirect', 138: 'router renumbering',
  141: 'inverse neighbor solicitation', 142: 'inverse neighbor advertisement', 143: 'multicast listener report v2',
  144: 'ha discovery request', 145: 'ha discovery reply', 146: 'mobile router solicitation',
  147: 'mobile router advertisement', 139: 'who-are-you request', 140: 'who-are-you reply',
  200: 'mtrace response', 201: 'mtrace message', 155: 'RPL',
};

const OPTION_NAMES: Readonly<Record<number, string>> = {
  1: 'source link-address', 2: 'destination link-address', 3: 'prefix info', 4: 'redirected header', 5: 'mtu',
  25: 'rdnss', 31: 'dnssl', 7: 'advertisement interval', 8: 'homeagent information', 24: 'route info',
};

const DST_UNREACH_NAMES: Readonly<Record<number, string>> = {
  0: 'unreachable route', 1: ' unreachable prohibited', 2: 'beyond scope', 3: 'unreachable address', 4: 'unreachable port',
};

const LENGTH_AFTER_TYPE = new Set([133, 134, 136, 135, 137, 145, 147]);
const ROUTER_PREFERENCE = ['medium', 'high', 'rsv', 'low'];
const RPL_MODES = ['nonstoring', 'storing', 'nonstoring-multicast', 'storing-multicast'];
const RPL_OPTIONS: Readonly<Record<number, string>> = {
  0: 'pad1', 1: 'padN', 2: 'metrics', 3: 'routinginfo', 4: 'config', 5: 'rpltarget', 6: 'transitinfo', 8: 'destprefix', 9: 'rpltargetdesc',
};
const MLDV2_RECORDS: Readonly<Record<number, string>> = { 1: 'is_in', 2: 'is_ex', 3: 'to_in', 4: 'to_ex', 5: 'allow', 6: 'block' };
const ICMP6_HEADER_BYTES = 8;
const IPV6_BYTES = 16;
const IPV6_HEADER_BYTES = 40;
const MLD_MINLEN = 24;
const MLDV2_MINLEN = 28;
const NODEINFO_BYTES = 16;
const RPL_DIO_BYTES = 24;
const DAGID_BYTES = 16;
const NA_ROUTER = 0x80000000;
const NA_SOLICITED = 0x40000000;
const NA_OVERRIDE = 0x20000000;
const TCP = 6;
const UDP = 17;
const HOP_BY_HOP = 0;
const ROUTING = 43;
const FRAGMENT = 44;
const DESTINATION = 60;
const AUTHENTICATION = 51;

class TooShort extends Error {}

export interface Icmp6Context {
  readonly verbose: number;
  readonly sourceIp: string;
  readonly destinationIp: string;
  readonly fragmented: boolean;
  readonly host: (address: string) => string;
  readonly port: (port: number, protocol: 'tcp' | 'udp') => string;
}

function flagNames(value: number, table: ReadonlyArray<readonly [number, string]>): string {
  const names = table.filter(([bit]) => (value & bit) !== 0).map(([, name]) => name);
  return names.length === 0 ? 'none' : names.join(', ');
}

function lifetime(value: number): string {
  return value === 0xffffffff ? 'infinity' : `${value}s`;
}

function routerPreference(value: number): string {
  return ROUTER_PREFERENCE[(value & 0x18) >> 3];
}

export function icmp6Checksum(message: readonly number[], sourceIp: string, destinationIp: string): { stored: number; sum: number } {
  const stored = (message[2] << 8) | message[3];
  const complement = transportChecksum(sourceIp, destinationIp, WIRE_PROTOCOLS.icmpv6, message.slice());
  const total = stored + complement;
  return { stored, sum: complement === 0 ? 0 : ((total & 0xffff) + (total >>> 16)) & 0xffff };
}

class Printer {
  out = '';

  constructor(private readonly bytes: readonly number[], private readonly length: number, private readonly ctx: Icmp6Context) {}

  private emit(text: string): void {
    this.out += text;
  }

  private u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new LongjmpTruncated();
    return this.bytes[at];
  }

  private u16(at: number): number {
    return (this.u8(at) << 8) | this.u8(at + 1);
  }

  private u32(at: number): number {
    return ((this.u8(at) << 24) | (this.u8(at + 1) << 16) | (this.u8(at + 2) << 8) | this.u8(at + 3)) >>> 0;
  }

  private check(at: number, length: number): void {
    if (at + length > this.bytes.length) throw new Truncated();
  }

  private ipv6(at: number): string {
    const hextets: number[] = [];
    for (let index = 0; index < 8; index++) hextets.push(this.u16(at + index * 2));
    return this.ctx.host(new IPv6Address(hextets).toString().replace(/%.*$/, ''));
  }

  private ipv4(at: number): string {
    return this.ctx.host(`${this.u8(at)}.${this.u8(at + 1)}.${this.u8(at + 2)}.${this.u8(at + 3)}`);
  }

  private unknownData(at: number, length: number, ident: string): void {
    if (at > this.bytes.length) {
      this.emit(`${ident}Dissector error: print_unknown_data called with pointer past end of packet`);
      return;
    }
    this.emit(hexPrintLines(this.bytes.slice(at, at + Math.min(length, this.bytes.length - at)), ident));
  }

  private lladdress(at: number, length: number): void {
    const parts: string[] = [];
    for (let index = 0; index < length; index++) parts.push(this.u8(at + index).toString(16).padStart(2, '0'));
    this.emit(parts.join(':'));
  }

  private upperLayer(at: number): { port: number; protocol: number } | null {
    if (at + 6 >= this.bytes.length) return null;
    let next = this.bytes[at + 6];
    let cursor = at;
    let headerBytes = IPV6_HEADER_BYTES;
    while (cursor < this.bytes.length) {
      cursor += headerBytes;
      switch (next) {
        case UDP:
        case TCP:
          return cursor + 3 < this.bytes.length ? { port: (this.bytes[cursor + 2] << 8) | this.bytes[cursor + 3], protocol: next } : null;
        case HOP_BY_HOP:
        case DESTINATION:
        case ROUTING:
          if (cursor + 1 >= this.bytes.length) return null;
          next = this.bytes[cursor];
          headerBytes = (this.bytes[cursor + 1] + 1) << 3;
          break;
        case FRAGMENT:
          if (cursor + 3 >= this.bytes.length) return null;
          if (((this.bytes[cursor + 2] << 8) | this.bytes[cursor + 3]) & 0xfff8) return null;
          next = this.bytes[cursor];
          headerBytes = 8;
          break;
        case AUTHENTICATION:
          if (cursor + 1 >= this.bytes.length) return null;
          next = this.bytes[cursor];
          headerBytes = (this.bytes[cursor + 1] + 2) << 2;
          break;
        default:
          return null;
      }
    }
    return null;
  }

  private options(from: number, resid: number): void {
    let cursor = from;
    let remaining = resid;
    while (cursor < this.bytes.length) {
      this.check(cursor + 1, 1);
      if (remaining <= 0) return;
      const type = this.u8(cursor);
      const units = this.u8(cursor + 1);
      if (units === 0) throw new Truncated();
      if (cursor + (units << 3) > this.bytes.length) throw new Truncated();
      this.emit(`\n\t  ${OPTION_NAMES[type] ?? 'unknown'} option (${type}), length ${units << 3} (${units}): `);
      let handled = true;
      switch (type) {
        case 1:
        case 2:
          this.lladdress(cursor + 2, (units << 3) - 2);
          break;
        case 3:
          this.emit(`${this.ipv6(cursor + 16)}/${this.u8(cursor + 2)}${units !== 4 ? 'badlen' : ''}, Flags [${flagNames(this.u8(cursor + 3), [[0x80, 'onlink'], [0x40, 'auto'], [0x20, 'router']])}], valid time ${lifetime(this.u32(cursor + 4))}`);
          this.emit(`, pref. time ${lifetime(this.u32(cursor + 8))}`);
          break;
        case 4:
          this.unknownData(from, units << 3, '\n\t    ');
          break;
        case 5:
          this.emit(` ${this.u32(cursor + 4)}${units !== 1 ? 'bad option length' : ''}`);
          break;
        case 25: {
          this.emit(` lifetime ${this.u32(cursor + 4)}s,`);
          const count = Math.floor((units - 1) / 2);
          for (let index = 0; index < count; index++) this.emit(` addr: ${this.ipv6(cursor + 8 + index * IPV6_BYTES)}`);
          break;
        }
        case 31: {
          this.emit(` lifetime ${this.u32(cursor + 4)}s, domain(s):`);
          let domain = cursor + 8;
          while (domain < cursor + (units << 3) && this.u8(domain) !== 0) {
            this.emit(' ');
            const name = fqdnText(this.bytes, domain, from);
            this.emit(name.text);
            if (name.next === null) throw new Truncated();
            domain = name.next;
          }
          break;
        }
        case 7:
          this.emit(` ${this.u32(cursor + 4)}ms`);
          break;
        case 8:
          this.emit(` preference ${this.u16(cursor + 4)}, lifetime ${this.u16(cursor + 6)}`);
          break;
        case 24: {
          this.check(cursor + 4, 4);
          if (units < 1 || units > 3) throw new Truncated();
          const hextets = new Array<number>(8).fill(0);
          const prefixBytes = units === 1 ? 0 : units === 2 ? 8 : 16;
          for (let index = 0; index < prefixBytes; index += 2) hextets[index / 2] = this.u16(cursor + 8 + index);
          this.emit(` ${this.ctx.host(new IPv6Address(hextets).toString())}/${this.u8(cursor + 2)}`);
          this.emit(`, pref=${routerPreference(this.u8(cursor + 3))}`);
          this.emit(`, lifetime=${lifetime(this.u32(cursor + 4))}`);
          break;
        }
        default:
          handled = false;
          if (this.ctx.verbose <= 1) {
            this.unknownData(cursor + 2, (units << 3) - 2, '\n\t  ');
            return;
          }
      }
      if (this.ctx.verbose > 1) this.unknownData(cursor + 2, (units << 3) - 2, '\n\t    ');
      if (!handled && this.ctx.verbose <= 1) return;
      cursor += units << 3;
      remaining -= units << 3;
    }
  }

  private mld(): void {
    if (this.bytes.length < MLD_MINLEN) return;
    this.emit(`max resp delay: ${this.u16(4)} `);
    this.emit(`addr: ${this.ipv6(8)}`);
  }

  private mldv2Report(): void {
    if (this.length < 8) {
      this.emit(` [invalid len ${this.length}]`);
      return;
    }
    const groups = this.u16(6);
    this.emit(`, ${groups} group record(s)`);
    if (this.ctx.verbose === 0) return;
    let group = 8;
    for (let index = 0; index < groups; index++) {
      if (this.length < group + 20) {
        this.emit(' [invalid number of groups]');
        return;
      }
      this.emit(` [gaddr ${this.ipv6(group + 4)}`);
      const recordType = this.u8(group);
      this.emit(` ${MLDV2_RECORDS[recordType] ?? ` [v2-report-#${recordType}]`}`);
      const sources = this.u16(group + 2);
      if (this.length < group + 20 + sources * IPV6_BYTES) {
        this.emit(` [invalid number of sources ${sources}]`);
        return;
      }
      if (this.ctx.verbose === 1) {
        this.emit(`, ${sources} source(s)`);
      } else {
        this.emit(' {');
        for (let source = 0; source < sources; source++) this.emit(` ${this.ipv6(group + 20 + source * IPV6_BYTES)}`);
        this.emit(' }');
      }
      group += 20 + sources * IPV6_BYTES;
      this.emit(']');
    }
  }

  private mldv2Query(): void {
    if (this.length < MLDV2_MINLEN) {
      this.emit(` [invalid len ${this.length}]`);
      return;
    }
    const code = this.u16(4);
    const delay = code < 32768 ? code : ((code & 0x0fff) | 0x1000) << (((code & 0x7000) >> 12) + 3);
    if (this.ctx.verbose > 0) this.emit(` [max resp delay=${delay}]`);
    this.emit(` [gaddr ${this.ipv6(8)}`);
    if (this.ctx.verbose > 0) {
      if (this.u8(24) & 0x08) this.emit(' sflag');
      if (this.u8(24) & 0x07) this.emit(` robustness=${this.u8(24) & 0x07}`);
      const interval = this.u8(25) < 128 ? this.u8(25) : ((this.u8(25) & 0x0f) | 0x10) << (((this.u8(25) & 0x70) >> 4) + 3);
      this.emit(` qqi=${interval}`);
    }
    const sources = this.u16(26);
    if (sources > 0) {
      if (this.length < MLDV2_MINLEN + sources * IPV6_BYTES) this.emit(' [invalid number of sources]');
      else if (this.ctx.verbose > 1) {
        this.emit(' {');
        for (let index = 0; index < sources; index++) this.emit(` ${this.ipv6(MLDV2_MINLEN + index * IPV6_BYTES)}`);
        this.emit(' }');
      } else this.emit(`, ${sources} source(s)`);
    }
    this.emit(']');
  }

  private dnsName(from: number): void {
    const end = this.bytes.length;
    let cursor = from;
    this.emit(', "');
    while (cursor < end) {
      let count = this.u8(cursor);
      cursor++;
      if (count !== 0) {
        if (count > end - cursor) {
          this.emit('???');
          break;
        }
        while (count-- > 0 && cursor < end) {
          this.emit(printableByte(this.u8(cursor)));
          cursor++;
        }
        if (cursor + 1 < end && this.u8(cursor) !== 0) this.emit('.');
      } else {
        if (cursor === end) this.emit('.');
        else if (!(cursor + 1 === end && this.u8(cursor) === 0)) this.emit('???');
        break;
      }
    }
    this.emit('"');
  }

  private pascalOrDnsName(from: number): void {
    if (this.u8(from) === this.bytes.length - from - 1) {
      if (this.ctx.verbose > 0) this.emit(', 03 draft');
      this.emit(', "');
      for (let cursor = from + 1; cursor < this.bytes.length; cursor++) this.emit(printableByte(this.u8(cursor)));
      this.emit('"');
    } else {
      this.dnsName(from);
    }
  }

  private nodeAddressFlags(flags: number, withTruncate: boolean): string {
    return `${flags & 0x40 ? 'a' : ''}${flags & 0x20 ? 'G' : ''}${flags & 0x10 ? 'S' : ''}${flags & 0x08 ? 'L' : ''}${flags & 0x04 ? 'C' : ''}${flags & 0x02 ? 'A' : ''}${withTruncate && flags & 0x01 ? 'T' : ''}`;
  }

  private nodeInfo(): void {
    this.localTruncation(() => this.nodeInfoBody());
  }

  private localTruncation(body: () => void): void {
    try {
      body();
    } catch (error) {
      if (!(error instanceof Truncated) || error instanceof LongjmpTruncated) throw error;
      this.emit(' [|icmp6]');
    }
  }

  private nodeInfoBody(): void {
    const size = this.bytes.length;
    const type = this.u8(0);
    if (type === 139) {
      if (size === ICMP6_HEADER_BYTES + 4) {
        this.emit(' who-are-you request');
        return;
      }
      this.emit(' node information query');
      this.check(0, NODEINFO_BYTES);
      this.emit(' (');
      const qtype = this.u16(4);
      const flags = this.u16(6);
      switch (qtype) {
        case 0:
          this.emit('noop');
          break;
        case 1:
          this.emit('supported qtypes');
          if (flags) this.emit(` [${flags & 0x01 ? 'C' : ''}]`);
          break;
        case 2:
          this.emit('DNS name');
          break;
        case 3:
          this.emit('node addresses');
          if (flags) this.emit(` [${this.nodeAddressFlags(flags, false)}]`);
          break;
        default:
          this.emit('unknown');
      }
      if (qtype === 0 || qtype === 1) {
        if (size !== NODEINFO_BYTES && this.ctx.verbose > 0) this.emit(', invalid len');
        this.emit(')');
        return;
      }
      if (size === NODEINFO_BYTES) {
        this.emit(', 03 draft');
        this.emit(')');
        return;
      }
      const subject = NODEINFO_BYTES;
      switch (this.u8(1)) {
        case 0:
          if (this.bytes.length < NODEINFO_BYTES + IPV6_BYTES) break;
          if (size !== NODEINFO_BYTES + IPV6_BYTES) {
            if (this.ctx.verbose > 0) this.emit(', invalid subject len');
            break;
          }
          this.emit(`, subject=${this.ipv6(subject)}`);
          break;
        case 1:
          this.emit(', subject=DNS name');
          this.pascalOrDnsName(subject);
          break;
        case 2:
          if (this.bytes.length < NODEINFO_BYTES + 4) break;
          if (size !== NODEINFO_BYTES + 4) {
            if (this.ctx.verbose > 0) this.emit(', invalid subject len');
            break;
          }
          this.emit(`, subject=${this.ipv4(subject)}`);
          break;
        default:
          this.emit(', unknown subject');
      }
      this.emit(')');
      return;
    }
    if (type === 140) {
      if (this.length > size) throw new Truncated();
      let comma = false;
      this.check(0, NODEINFO_BYTES);
      this.emit(' node information reply');
      this.emit(' (');
      const code = this.u8(1);
      if (code === 0) {
        if (this.ctx.verbose > 0) {
          this.emit('success');
          comma = true;
        }
      } else if (code === 1 || code === 2) {
        this.emit(code === 1 ? 'refused' : 'unknown');
        comma = true;
        if (size !== NODEINFO_BYTES && this.ctx.verbose > 0) this.emit(', invalid length');
      }
      if (code !== 0) {
        this.emit(')');
        return;
      }
      const separator = (): void => {
        if (comma) this.emit(', ');
      };
      const flags = this.u16(6);
      switch (this.u16(4)) {
        case 0:
          separator();
          this.emit('noop');
          if (size !== NODEINFO_BYTES && this.ctx.verbose > 0) this.emit(', invalid length');
          break;
        case 1:
          separator();
          this.emit('supported qtypes');
          if (flags) this.emit(` [${flags & 0x01 ? 'C' : ''}]`);
          break;
        case 2:
          separator();
          this.emit('DNS name');
          this.pascalOrDnsName(NODEINFO_BYTES + 4);
          if ((flags & 0x01) !== 0) this.emit(` [TTL=${this.u32(NODEINFO_BYTES)}]`);
          break;
        case 3: {
          separator();
          this.emit('node addresses');
          let at = NODEINFO_BYTES;
          while (at < size) {
            if (at + 4 + IPV6_BYTES > size) break;
            this.emit(` ${this.ipv6(at + 4)}(${this.u32(at)})`);
            at += 4 + IPV6_BYTES;
          }
          if (flags) this.emit(` [${this.nodeAddressFlags(flags, true)}]`);
          break;
        }
        default:
          separator();
          this.emit('unknown');
      }
      this.emit(')');
    }
  }

  private routerRenumbering(): void {
    this.localTruncation(() => this.routerRenumberingBody());
  }

  private routerRenumberingBody(): void {
    this.check(12, 4);
    const code = this.u8(1);
    this.emit(code === 0 ? ', command' : code === 1 ? ', result' : code === 255 ? ', sequence number reset' : `, code-#${code}`);
    this.emit(`, seq=${this.u32(4)}`);
    if (this.ctx.verbose > 0) {
      const flags = this.u8(9);
      this.emit('[');
      if (flags) this.emit(`${flags & 0x80 ? 'T' : ''}${flags & 0x40 ? 'R' : ''}${flags & 0x20 ? 'A' : ''}${flags & 0x10 ? 'S' : ''}${flags & 0x08 ? 'P' : ''},`);
      this.emit(`seg=${this.u8(8)},`);
      this.emit(`maxdelay=${this.u16(10)}`);
      if (this.u32(12)) this.emit(`rsvd=0x${this.u32(12).toString(16)}`);
      this.emit(']');
    }
    if (code !== 0) return;
    const match = 16;
    this.check(match + 8, IPV6_BYTES);
    this.emit(this.ctx.verbose > 1 ? '\n\t' : ' ');
    this.emit('match(');
    const matchCode = this.u8(match);
    this.emit(matchCode === 1 ? 'add' : matchCode === 2 ? 'change' : matchCode === 3 ? 'setglobal' : `#${matchCode}`);
    if (this.ctx.verbose > 0) this.emit(`,ord=${this.u8(match + 2)},min=${this.u8(match + 4)},max=${this.u8(match + 5)}`);
    this.emit(`,${this.ipv6Plain(match + 8)}/${this.u8(match + 3)})`);
    let uses = this.u8(match + 1) - 3;
    if (uses % 4 !== 0) throw new Truncated();
    uses /= 4;
    let cursor = match + 24;
    while (uses-- > 0) {
      this.check(cursor + 16, IPV6_BYTES);
      this.emit(this.ctx.verbose > 1 ? '\n\t' : ' ');
      this.emit('use(');
      const flags = this.u8(cursor + 12);
      if (flags) this.emit(`${flags & 0x80 ? 'V' : ''}${flags & 0x40 ? 'P' : ''},`);
      if (this.ctx.verbose > 0) {
        this.emit(`mask=0x${this.u8(cursor + 2).toString(16)},`);
        this.emit(`raflags=0x${this.u8(cursor + 3).toString(16)},`);
        this.emit(this.u32(cursor + 4) === 0xffffffff ? 'vltime=infty,' : `vltime=${this.u32(cursor + 4)},`);
        this.emit(this.u32(cursor + 8) === 0xffffffff ? 'pltime=infty,' : `pltime=${this.u32(cursor + 8)},`);
      }
      this.emit(`${this.ipv6Plain(cursor + 16)}/${this.u8(cursor)}/${this.u8(cursor + 1)})`);
      cursor += 32;
    }
  }

  private ipv6Plain(at: number): string {
    const hextets: number[] = [];
    for (let index = 0; index < 8; index++) hextets.push(this.u16(at + index * 2));
    return new IPv6Address(hextets).toString().replace(/%.*$/, '');
  }

  private rplOptions(from: number, length: number): void {
    let at = from;
    let remaining = length;
    try {
      while (remaining !== 0) {
        const type = this.u8(at);
        let size: number;
        if (type === 0) {
          size = 1;
          this.emit(' opt:pad1');
        } else {
          if (remaining < 2) throw new Truncated();
          size = this.u8(at + 1) + 2;
          this.emit(` opt:${RPL_OPTIONS[type] ?? `subopt:${type}`} len:${size} `);
          this.check(at, size);
          if (remaining < size) throw new Truncated();
          if (this.ctx.verbose > 2) this.emit(hexPrintLines(this.bytes.slice(at + 2, at + size), ' '));
        }
        at += size;
        remaining -= size;
      }
    } catch (error) {
      if (!(error instanceof Truncated) || error instanceof LongjmpTruncated) throw error;
      this.emit(' [|icmp6]');
    }
  }

  private rplDio(at: number, length: number): void {
    if (length < RPL_DIO_BYTES) {
      this.emit(` [length ${length} < ${RPL_DIO_BYTES}] (invalid)`);
      return;
    }
    const mopPrf = this.u8(at + 4);
    this.emit(` [dagid:${this.ipv6(at + 8)},seq:${this.u8(at + 5)},instance:${this.u8(at)},rank:${this.u16(at + 2)},${mopPrf & 0x80 ? 'grounded,' : ''}mop:${RPL_MODES[(mopPrf & 0x38) >> 3] ?? `mop${(mopPrf & 0x38) >> 3}`},prf:${mopPrf & 0x07}]`);
    if (this.ctx.verbose > 1) this.rplOptions(at + RPL_DIO_BYTES, length - RPL_DIO_BYTES);
  }

  private rplWithDagid(at: number, length: number, minimum: number, checked: number, flagsAt: number, dagBit: number, label: string): void {
    let rest = at + minimum;
    let remaining = length - minimum;
    let dagid = '<elided>';
    try {
      this.check(at, checked);
      if (length < minimum) throw new TooShort();
      if ((this.u8(at + flagsAt) & dagBit) !== 0) {
        this.check(rest, DAGID_BYTES);
        if (remaining < DAGID_BYTES) throw new TooShort();
        dagid = this.ipv6(rest);
        rest += DAGID_BYTES;
        remaining -= DAGID_BYTES;
      }
      const flags = this.u8(at + flagsAt);
      if (label === 'dao') {
        this.emit(` [dagid:${dagid},seq:${this.u8(at + 3)},instance:${this.u8(at)}${flags & 0x80 ? ',acK' : ''}${flags & 0x40 ? ',Dagid' : ''},flags:${flags.toString(16).padStart(2, '0')}]`);
      } else {
        this.emit(` [dagid:${dagid},seq:${this.u8(at + 2)},instance:${this.u8(at)},status:${this.u8(at + 3)}]`);
      }
      if (this.ctx.verbose > 1) this.rplOptions(rest, remaining);
    } catch (error) {
      if (error instanceof Truncated && !(error instanceof LongjmpTruncated)) {
        this.emit(' [|icmp6]');
        return;
      }
      if (error instanceof TooShort) {
        this.emit(label === 'dao' ? ' [|length too short]' : ' [|dao-length too short]');
        return;
      }
      throw error;
    }
  }

  private rpl(code: number, at: number, length: number): void {
    if (code & 0x80) {
      this.emit(', (SEC) [worktodo]');
      return;
    }
    this.emit(', (CLR)');
    switch (code & 0x7f) {
      case 0:
        this.emit('DODAG Information Solicitation');
        break;
      case 1:
        this.emit('DODAG Information Object');
        if (this.ctx.verbose > 0) this.rplDio(at, length);
        break;
      case 2:
        this.emit('Destination Advertisement Object');
        if (this.ctx.verbose > 0) this.rplWithDagid(at, length, 4, 20, 1, 0x40, 'dao');
        break;
      case 3:
        this.emit('Destination Advertisement Object Ack');
        if (this.ctx.verbose > 0) this.rplWithDagid(at, length, 4, 4, 1, 0x80, 'daoack');
        break;
      default:
        this.emit(`RPL message, unknown code ${code}`);
    }
  }

  private checksum(): void {
    if (this.ctx.verbose === 0 || this.ctx.fragmented || this.bytes.length < this.length) return;
    this.u16(2);
    const { stored, sum } = icmp6Checksum(this.bytes.slice(0, this.length), this.ctx.sourceIp, this.ctx.destinationIp);
    this.emit(sum === 0 ? '[icmp6 sum ok] ' : `[bad icmp6 cksum 0x${stored.toString(16).padStart(4, '0')} -> 0x${sum.toString(16).padStart(4, '0')}!] `);
  }

  private body(type: number, code: number): boolean {
    const verbose = this.ctx.verbose;
    switch (type) {
      case 1: {
        this.emit(`, ${DST_UNREACH_NAMES[code] ?? `unknown unreach code (${code})`}`);
        if (code === 0 || code === 1 || code === 3) this.emit(` ${this.ipv6(ICMP6_HEADER_BYTES + 24)}`);
        else if (code === 2) this.emit(` ${this.ipv6(ICMP6_HEADER_BYTES + 24)}, source address ${this.ipv6(ICMP6_HEADER_BYTES + 8)}`);
        else if (code === 4) {
          const upper = this.upperLayer(ICMP6_HEADER_BYTES);
          if (upper === null) throw new Truncated();
          const destination = this.ipv6(ICMP6_HEADER_BYTES + 24);
          this.emit(`, ${destination} ${upper.protocol === TCP ? 'tcp' : 'udp'} port ${this.ctx.port(upper.port, upper.protocol === TCP ? 'tcp' : 'udp')}`);
        } else if (verbose <= 1) {
          this.unknownData(0, this.length, '\n\t');
          return false;
        }
        break;
      }
      case 2:
        this.emit(`, mtu ${this.u32(4)}`);
        break;
      case 3:
        if (code === 0) this.emit(` for ${this.ipv6(ICMP6_HEADER_BYTES + 24)}`);
        else if (code === 1) this.emit(' (reassembly)');
        else this.emit(`, unknown code (${code})`);
        break;
      case 4: {
        this.check(ICMP6_HEADER_BYTES + 24, IPV6_BYTES);
        const names = [', erroneous', ', next header', ', option', ', incomplete header chain'];
        this.emit(code < names.length ? `${names[code]} - octet ${this.u32(4)}` : `, code-#${code}`);
        break;
      }
      case 128:
      case 129:
        this.emit(`, id ${this.u16(4)}, seq ${this.u16(6)}`);
        break;
      case 130:
        if (this.length === MLD_MINLEN) this.mld();
        else if (this.length >= MLDV2_MINLEN) {
          this.emit(' v2');
          this.mldv2Query();
        } else this.emit(` unknown-version (len ${this.length}) `);
        break;
      case 131:
      case 132:
        this.mld();
        break;
      case 133:
        if (verbose > 0) this.options(8, this.length - 8);
        break;
      case 134:
        if (verbose > 0) {
          const flags = this.u8(5);
          this.emit(`\n\thop limit ${this.u8(4)}, Flags [${flagNames(flags, [[0x80, 'managed'], [0x40, 'other stateful'], [0x20, 'home agent'], [0x02, 'ipv6 only']])}]`);
          this.emit(`, pref ${routerPreference(flags)}, router lifetime ${this.u16(6)}s, reachable time ${this.u32(8)}ms, retrans timer ${this.u32(12)}ms`);
          this.options(16, this.length - 16);
        }
        break;
      case 135:
        this.emit(`, who has ${this.ipv6(8)}`);
        if (verbose > 0) this.options(24, this.length - 24);
        break;
      case 136:
        this.emit(`, tgt is ${this.ipv6(8)}`);
        if (verbose > 0) {
          this.emit(`, Flags [${flagNames(this.u32(4), [[NA_ROUTER, 'router'], [NA_SOLICITED, 'solicited'], [NA_OVERRIDE, 'override']])}]`);
          this.options(24, this.length - 24);
        }
        break;
      case 137:
        this.emit(`, ${this.ipv6(24)}`);
        this.emit(` to ${this.ipv6(8)}`);
        if (verbose > 0) this.options(40, this.length - 40);
        break;
      case 138:
        this.routerRenumbering();
        break;
      case 139:
      case 140:
        this.nodeInfo();
        break;
      case 141:
      case 142:
        break;
      case 143:
        this.mldv2Report();
        break;
      case 146:
      case 144:
        this.emit(`, id 0x${this.u16(4).toString(16).padStart(4, '0')}`);
        break;
      case 145:
        if (verbose > 0) {
          this.emit(`, id 0x${this.u16(4).toString(16).padStart(4, '0')}`);
          for (let at = ICMP6_HEADER_BYTES; at < this.length; at += IPV6_BYTES) this.emit(`, ${this.ipv6(at)}`);
        }
        break;
      case 147:
        if (verbose > 0) {
          this.emit(`, id 0x${this.u16(4).toString(16).padStart(4, '0')}`);
          const flags = this.u16(6);
          if (flags & 0xc000) this.emit(' ');
          if (flags & 0x8000) this.emit('M');
          if (flags & 0x4000) this.emit('O');
          this.options(8, this.length - 8);
        }
        break;
      case 155:
        this.rpl(code, 4, this.length - ICMP6_HEADER_BYTES + 4);
        break;
      default:
        this.emit(`, length ${this.length}`);
        if (verbose <= 1) this.unknownData(0, this.length, '\n\t');
        return false;
    }
    return true;
  }

  print(): string {
    if (this.length === 0) {
      this.emit('ICMP6, length 0 (invalid)');
      return this.out;
    }
    try {
      this.checksum();
      const type = this.u8(0);
      this.emit(`ICMP6, ${TYPE_NAMES[type] ?? `unknown icmp6 type (${type})`}`);
      if (this.ctx.verbose > 0 && LENGTH_AFTER_TYPE.has(type)) this.emit(`, length ${this.length}`);
      if (this.body(type, this.u8(1)) && this.ctx.verbose === 0) this.emit(`, length ${this.length}`);
    } catch (error) {
      if (!(error instanceof Truncated)) throw error;
      this.emit(' [|icmp6]');
    }
    return this.out;
  }
}

export function icmp6Text(bytes: readonly number[], length: number, context: Icmp6Context): string {
  return new Printer(bytes, length, context).print();
}

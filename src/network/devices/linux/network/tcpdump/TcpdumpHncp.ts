import { decodePrefix6 } from './TcpdumpBgp';
import { fqdnText } from './TcpdumpDomain';
import { printableByte } from './TcpdumpHex';
import { ipv6Text } from './TcpdumpTokens';
import { Truncated } from './TcpdumpTruncated';

const HNCP_PORT = 8231;
const INVALID = ' (invalid)';
const TRUNCATED = ' [|hncp]';
const IPV4_MAPPED_HEADING = 12;
const RANGE_RESERVED = 0x10000;
const RANGE_UNASSIGNED = 0x10001;
const RANGE_PRIVATE_USE = 0x10002;
const RANGE_FUTURE_USE = 0x10003;

const TYPE_NAMES: ReadonlyMap<number, string> = new Map([
  [1, 'Request network state'], [2, 'Request node state'], [3, 'Node endpoint'], [4, 'Network state'], [5, 'Node state'], [8, 'Peer'],
  [9, 'Keep-alive interval'], [10, 'Trust-Verdict'], [32, 'HNCP-Version'], [33, 'External-Connection'], [34, 'Delegated-Prefix'],
  [43, 'Prefix-Policy'], [37, 'DHCPv4-Data'], [38, 'DHCPv6-Data'], [35, 'Assigned-Prefix'], [36, 'Node-Address'], [39, 'DNS-Delegated-Zone'],
  [40, 'Domain-Name'], [41, 'Node-Name'], [42, 'Managed-PSK'],
  [RANGE_RESERVED, 'Reserved'], [RANGE_UNASSIGNED, 'Unassigned'], [RANGE_PRIVATE_USE, 'Private use'], [RANGE_FUTURE_USE, 'Future use'],
]);
const DEFINED_TYPES: readonly number[] = [1, 2, 3, 4, 5, 8, 9, 10, 32, 33, 34, 43, 37, 38, 35, 36, 39, 40, 41, 42];
const DHCPV4_OPTIONS: Readonly<Record<number, string>> = { 6: 'DNS-server', 42: 'NTP-server', 119: 'DNS-search' };
const DHCPV6_OPTIONS: Readonly<Record<number, string>> = { 23: 'DNS-server', 24: 'DNS-search-list', 31: 'SNTP-servers' };

export interface HncpNames {
  host(address: string): string;
}

export function isHncpPort(port: number): boolean {
  return port === HNCP_PORT;
}

function roundup4(value: number): number {
  return (value + 3) & ~3;
}

class Printer {
  out = '';

  constructor(private readonly bytes: readonly number[], private readonly verbose: number, private readonly names: HncpNames) {}

  private u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new Truncated();
    return this.bytes[at];
  }

  private u16(at: number): number {
    return (this.u8(at) << 8) | this.u8(at + 1);
  }

  private u32(at: number): number {
    return ((this.u8(at) << 24) | (this.u8(at + 1) << 16) | (this.u8(at + 2) << 8) | this.u8(at + 3)) >>> 0;
  }

  private hex(at: number, length: number): string {
    let text = '';
    for (let i = 0; i < length; i++) text += this.u8(at + i).toString(16).padStart(2, '0');
    return text;
  }

  private hex32(value: number): string {
    return value.toString(16).padStart(8, '0');
  }

  private fits(at: number, length: number): boolean {
    return length === 0 || at + length <= this.bytes.length;
  }

  private nid(at: number): string {
    return [0, 1, 2, 3].map((i) => this.u8(at + i).toString(16).padStart(2, '0')).join(':');
  }

  private interval(value: number): string {
    return `${Math.floor(value / 1000)}.${String(value % 1000).padStart(3, '0')}s`;
  }

  private jnp(at: number, length: number): string {
    let text = '';
    for (let i = 0; i < length; i++) {
      const c = this.u8(at + i);
      if (c === 0) break;
      text += printableByte(c);
    }
    return text;
  }

  private mapped(at: number): boolean {
    for (let i = 0; i < IPV4_MAPPED_HEADING; i++) if (this.u8(at + i) !== (i >= 10 ? 0xff : 0)) return false;
    return true;
  }

  private address4(at: number): string {
    return this.names.host(`${this.u8(at)}.${this.u8(at + 1)}.${this.u8(at + 2)}.${this.u8(at + 3)}`);
  }

  private address6(at: number): string {
    return this.mapped(at) ? this.address4(at + IPV4_MAPPED_HEADING) : this.names.host(ipv6Text(this.bytes, at));
  }

  private prefix(at: number, maximum: number): number {
    let text: string;
    let size: number;
    if (this.u8(at) >= 96 && maximum >= IPV4_MAPPED_HEADING + 1 && this.mapped(at + 1)) {
      const plen = this.u8(at) - 96;
      if (plen > 32) return -1;
      const left = maximum - 1;
      const bytesNeeded = Math.floor((plen + 7) / 8);
      if (left < bytesNeeded + IPV4_MAPPED_HEADING) return -3;
      const address = [0, 0, 0, 0];
      for (let i = 0; i < bytesNeeded; i++) address[i] = this.u8(at + IPV4_MAPPED_HEADING + 1 + i);
      if (plen % 8) address[bytesNeeded - 1] &= (0xff00 >> (plen % 8)) & 0xff;
      text = `${this.names.host(address.join('.'))}/${plen}`;
      size = bytesNeeded + 1 + IPV4_MAPPED_HEADING;
    } else {
      const decoded = decodePrefix6(this.bytes, at, maximum);
      if (typeof decoded === 'number') return decoded;
      text = decoded.text;
      size = decoded.advance;
    }
    this.out += text;
    return size;
  }

  private dnsLabel(at: number, maximum: number): number {
    let length = 0;
    while (length < maximum) {
      const labelLength = this.u8(at + length);
      length++;
      if (labelLength === 0) return length;
      if (length > 1) this.out += '.';
      if (length + labelLength > maximum) {
        this.out += this.jnp(at + length, maximum - length);
        break;
      }
      this.out += this.jnp(at + length, labelLength);
      length += labelLength;
    }
    this.out += '[|DNS]';
    return -1;
  }

  private names4(at: number, end: number): boolean {
    let tp = at;
    while (tp < end) {
      this.out += ' ';
      const name = fqdnText(this.bytes, tp, end);
      this.out += name.text;
      if (name.next === null) return false;
      tp = name.next;
    }
    return true;
  }

  private dhcpv4(at: number, length: number, indent: number): number {
    let i = 0;
    while (i < length) {
      if (i + 2 > length) return -1;
      const type = this.u8(at + i);
      const optionLength = this.u8(at + i + 1);
      const value = at + i + 2;
      this.out += `\n${'\t'.repeat(indent)}${DHCPV4_OPTIONS[type] ?? 'Unknown'} (${optionLength + 2})`;
      if (i + 2 + optionLength > length) return -1;
      if (type === 6 || type === 42) {
        if (optionLength < 4 || optionLength % 4 !== 0) return -1;
        for (let t = 0; t < optionLength; t += 4) this.out += ` ${this.address4(value + t)}`;
      } else if (type === 119 && !this.names4(value, value + optionLength)) {
        return -1;
      }
      i += 2 + optionLength;
    }
    return 0;
  }

  private dhcpv6(at: number, length: number, indent: number): number {
    let i = 0;
    while (i < length) {
      if (i + 4 > length) return -1;
      const type = this.u16(at + i);
      const optionLength = this.u16(at + i + 2);
      const value = at + i + 4;
      this.out += `\n${'\t'.repeat(indent)}${DHCPV6_OPTIONS[type] ?? 'Unknown'} (${optionLength + 4})`;
      if (i + 4 + optionLength > length) return -1;
      if (type === 23 || type === 31) {
        if (optionLength % 16 !== 0) {
          this.out += INVALID;
          return -1;
        }
        for (let t = 0; t < optionLength; t += 16) this.out += ` ${this.names.host(ipv6Text(this.bytes, value + t))}`;
      } else if (type === 24 && !this.names4(value, value + optionLength)) {
        return -1;
      }
      i += 4 + optionLength;
    }
    return 0;
  }

  private typeInLine(type: number, count: number, indent: number, first: { value: boolean }): void {
    if (count <= 0) return;
    if (first.value) {
      first.value = false;
      this.out += indent > 1 ? `\n${'\t'.repeat(indent)}` : ' ';
    } else {
      this.out += ', ';
    }
    this.out += TYPE_NAMES.get(type) ?? 'Easter Egg';
    if (count > 1) this.out += ` (x${count})`;
  }

  record(at: number, length: number, indent: number): void {
    const inLine = indent - 1 >= this.verbose && this.verbose < 3;
    const first = { value: true };
    let lastMask = 0xffffffff;
    let lastCount = -1;
    let i = 0;
    while (i < length) {
      const tlv = at + i;
      if (!inLine) this.out += `\n${'\t'.repeat(indent)}`;
      if (!this.fits(tlv, 4)) {
        this.out += TRUNCATED;
        return;
      }
      if (i + 4 > length) {
        this.out += INVALID;
        return;
      }
      const type = this.u16(tlv);
      const bodyLength = this.u16(tlv + 2);
      const value = tlv + 4;
      if (!this.fits(value, bodyLength)) {
        this.out += TRUNCATED;
        return;
      }
      if (i + bodyLength + 4 > length) {
        this.out += INVALID;
        return;
      }
      let mask: number = type === 0 ? RANGE_RESERVED
        : type >= 44 && type <= 511 ? RANGE_UNASSIGNED
          : type >= 768 && type <= 1023 ? RANGE_PRIVATE_USE : RANGE_FUTURE_USE;
      if (type === 6 || type === 7) mask = RANGE_FUTURE_USE;
      if (DEFINED_TYPES.includes(type)) mask = type;
      if (inLine) {
        if (lastMask === mask) {
          lastCount++;
        } else {
          this.typeInLine(lastMask, lastCount, indent, first);
          lastMask = mask;
          lastCount = 1;
        }
      } else if (!this.body(mask, type, value, bodyLength, indent)) {
        return;
      }
      i += 4 + roundup4(bodyLength);
    }
    this.typeInLine(lastMask, lastCount, indent, first);
  }

  private body(mask: number, type: number, value: number, bodyLength: number, indent: number): boolean {
    this.out += TYPE_NAMES.get(mask) ?? 'Easter Egg (42)';
    if (mask > 0xffff) this.out += `: type=${type}`;
    this.out += ` (${bodyLength + 4})`;
    switch (mask) {
      case 1:
        if (bodyLength !== 0) this.out += INVALID;
        break;
      case 2:
        if (bodyLength !== 4) this.out += INVALID;
        else this.out += ` NID: ${this.nid(value)}`;
        break;
      case 3:
        if (bodyLength !== 8) this.out += INVALID;
        else this.out += ` NID: ${this.nid(value)} EPID: ${this.hex32(this.u32(value + 4))}`;
        break;
      case 4:
        if (bodyLength !== 8) this.out += INVALID;
        else this.out += ` hash: ${this.hex(value, 8)}`;
        break;
      case 5:
        if (bodyLength < 20) {
          this.out += INVALID;
        } else {
          this.out += ` NID: ${this.nid(value)} seqno: ${this.u32(value + 4)} ${this.interval(this.u32(value + 8))} hash: ${this.hex(value + 12, 8)}`;
          this.record(value + 20, bodyLength - 20, indent + 1);
        }
        break;
      case 8:
        if (bodyLength !== 12) this.out += INVALID;
        else this.out += ` Peer-NID: ${this.nid(value)} Peer-EPID: ${this.hex32(this.u32(value + 4))} Local-EPID: ${this.hex32(this.u32(value + 8))}`;
        break;
      case 9:
        if (bodyLength < 8) this.out += INVALID;
        else this.out += ` EPID: ${this.hex32(this.u32(value))} Interval: ${this.interval(this.u32(value + 4))}`;
        break;
      case 10:
        if (bodyLength <= 36) {
          this.out += INVALID;
        } else {
          this.out += ` Verdict: ${this.u8(value)} Fingerprint: ${this.hex(value + 4, 32)} Common Name: ${this.jnp(value + 36, bodyLength - 36)}`;
        }
        break;
      case 32:
        if (bodyLength < 5) {
          this.out += INVALID;
        } else {
          const capabilities = this.u16(value + 2);
          this.out += ` M: ${(capabilities >> 12) & 0xf} P: ${(capabilities >> 8) & 0xf} H: ${(capabilities >> 4) & 0xf} L: ${capabilities & 0xf} User-agent: ${this.jnp(value + 4, bodyLength - 4)}`;
        }
        break;
      case 33:
        this.record(value, bodyLength, indent + 1);
        break;
      case 34: return this.delegatedPrefix(value, bodyLength, indent);
      case 43: this.prefixPolicy(value, bodyLength); break;
      case 37:
        if (bodyLength === 0) {
          this.out += INVALID;
        } else if (this.dhcpv4(value, bodyLength, indent + 1) !== 0) {
          this.out += INVALID;
          return false;
        }
        break;
      case 38:
        if (bodyLength === 0 || this.dhcpv6(value, bodyLength, indent + 1) !== 0) this.out += INVALID;
        break;
      case 35: this.assignedPrefix(value, bodyLength, indent); break;
      case 36:
        if (bodyLength < 20) {
          this.out += INVALID;
        } else {
          this.out += ` EPID: ${this.hex32(this.u32(value))} IP Address: ${this.address6(value + 4)}`;
          this.record(value + 20, bodyLength - 20, indent + 1);
        }
        break;
      case 39: this.delegatedZone(value, bodyLength, indent); break;
      case 40:
        if (bodyLength === 0) {
          this.out += INVALID;
        } else {
          this.out += ' Domain: ';
          this.dnsLabel(value, bodyLength);
        }
        break;
      case 41: this.nodeName(value, bodyLength, indent); break;
      case 42:
        if (bodyLength < 32) {
          this.out += INVALID;
        } else {
          this.out += ` PSK: ${this.hex(value, 32)}`;
          this.record(value + 32, bodyLength - 32, indent + 1);
        }
        break;
      default:
        break;
    }
    return true;
  }

  private delegatedPrefix(value: number, bodyLength: number, indent: number): boolean {
    if (bodyLength < 9 || bodyLength < 9 + Math.floor((this.u8(value + 8) + 7) / 8)) {
      this.out += INVALID;
      return true;
    }
    this.out += ` VLSO: ${this.interval(this.u32(value))} PLSO: ${this.interval(this.u32(value + 4))} Prefix: `;
    let length = this.prefix(value + 8, bodyLength - 8);
    if (length === -1) {
      this.out += '(length is invalid)';
      return true;
    }
    if (length < 0) {
      this.out += INVALID;
      return true;
    }
    length += 8 + (-length & 3);
    if (bodyLength >= length) this.record(value + length, bodyLength - length, indent + 1);
    return true;
  }

  private prefixPolicy(value: number, bodyLength: number): void {
    if (bodyLength < 1) {
      this.out += INVALID;
      return;
    }
    const policy = this.u8(value);
    this.out += ' type: ';
    if (policy === 0) {
      if (bodyLength !== 1) this.out += INVALID;
      else this.out += 'Internet connectivity';
    } else if (policy >= 1 && policy <= 128) {
      this.out += 'Dest-Prefix: ';
      const length = this.prefix(value, bodyLength);
      if (length === -1) this.out += '(length is invalid)';
      else if (length < 0) this.out += INVALID;
    } else if (policy === 129) {
      this.out += 'DNS domain: ';
      this.dnsLabel(value + 1, bodyLength - 1);
    } else if (policy === 130) {
      this.out += `Opaque UTF-8: ${this.jnp(value + 1, bodyLength - 1)}`;
    } else if (policy === 131) {
      if (bodyLength !== 1) this.out += INVALID;
      else this.out += 'Restrictive assignment';
    } else if (policy >= 132) {
      this.out += `Unknown (${policy})`;
    }
  }

  private assignedPrefix(value: number, bodyLength: number, indent: number): void {
    if (bodyLength < 6 || bodyLength < 6 + Math.floor((this.u8(value + 5) + 7) / 8)) {
      this.out += INVALID;
      return;
    }
    this.out += ` EPID: ${this.hex32(this.u32(value))} Prty: ${this.u8(value + 4) & 0xf} Prefix: `;
    let length = this.prefix(value + 5, bodyLength - 5);
    if (length < 0) {
      this.out += INVALID;
      return;
    }
    length += 5;
    length += -length & 3;
    if (bodyLength >= length) this.record(value + length, bodyLength - length, indent + 1);
  }

  private delegatedZone(value: number, bodyLength: number, indent: number): void {
    if (bodyLength < 17) {
      this.out += INVALID;
      return;
    }
    const flags = this.u8(value + 16);
    this.out += ` IP-Address: ${this.address6(value)} ${flags & 4 ? 'l' : '-'}${flags & 2 ? 'b' : '-'}${flags & 1 ? 's' : '-'} `;
    let length = this.dnsLabel(value + 17, bodyLength - 17);
    if (length < 0) {
      this.out += INVALID;
      return;
    }
    length += 17;
    length += -length & 3;
    if (bodyLength >= length) this.record(value + length, bodyLength - length, indent + 1);
  }

  private nodeName(value: number, bodyLength: number, indent: number): void {
    if (bodyLength < 17) {
      this.out += INVALID;
      return;
    }
    let nameLength = this.u8(value + 16);
    if (bodyLength < 17 + nameLength) {
      this.out += INVALID;
      return;
    }
    this.out += ` IP-Address: ${this.address6(value)} Name: `;
    if (nameLength < 64) this.out += `"${this.jnp(value + 17, nameLength)}"`;
    else this.out += INVALID;
    nameLength += 17;
    nameLength = roundup4(nameLength);
    if (bodyLength >= nameLength) this.record(value + nameLength, bodyLength - nameLength, indent + 1);
  }
}

export function hncpText(bytes: readonly number[], length: number, verbose: number, names: HncpNames): string {
  const printer = new Printer(bytes, verbose, names);
  printer.out = `hncp (${length})`;
  try {
    printer.record(0, length, 1);
  } catch (error) {
    if (error instanceof Truncated) return printer.out + TRUNCATED;
    throw error;
  }
  return printer.out;
}

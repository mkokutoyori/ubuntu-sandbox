import { DIFFSERV_TE_BANDWIDTH_MODELS, GMPLS_ENCODINGS, GMPLS_LINK_PROTECTION, GMPLS_SWITCHING } from './TcpdumpGmpls';
import { hexPrintLines } from './TcpdumpHex';
import { bitTokens, fixedText, type BitToken } from './TcpdumpTokens';

export const OPAQUE_TYPE_TRAFFIC_ENGINEERING = 1;
export const OPAQUE_TYPE_GRACE = 3;
export const OPAQUE_TYPE_ROUTER_INFORMATION = 4;

export const OPAQUE_TYPES: Readonly<Record<number, string>> = {
  [OPAQUE_TYPE_TRAFFIC_ENGINEERING]: 'Traffic Engineering', [OPAQUE_TYPE_GRACE]: 'Graceful restart', [OPAQUE_TYPE_ROUTER_INFORMATION]: 'Router Information',
};

const INVALID = ' (invalid)';

const TE_TLVS: Readonly<Record<number, string>> = { 1: 'Router Address', 2: 'Link' };
const TE_LINK_SUBTLVS: Readonly<Record<number, string>> = {
  1: 'Link Type', 2: 'Link ID', 3: 'Local Interface IP address', 4: 'Remote Interface IP address', 5: 'Traffic Engineering Metric', 6: 'Maximum Bandwidth',
  7: 'Maximum Reservable Bandwidth', 8: 'Unreserved Bandwidth', 9: 'Administrative Group', 11: 'Link Local/Remote Identifier', 14: 'Link Protection Type',
  15: 'Interface Switching Capability', 16: 'Shared Risk Link Group', 17: 'Bandwidth Constraints',
};
const TE_LINK_TYPES: Readonly<Record<number, string>> = { 1: 'Point-to-point', 2: 'Multi-Access' };
const GRACE_TLVS: Readonly<Record<number, string>> = { 1: 'Grace Period', 2: 'Graceful restart Reason', 3: 'IPv4 interface address' };
const GRACE_REASONS: Readonly<Record<number, string>> = { 0: 'Unknown', 1: 'Software Restart', 2: 'Software Reload/Upgrade', 3: 'Control Processor Switch' };
const ROUTER_INFORMATION_TLVS: Readonly<Record<number, string>> = { 1: 'Router Capabilities' };
const ROUTER_CAPABILITIES: readonly BitToken[] = [
  [1, 'Reserved'], [2, 'Reserved'], [4, 'Reserved'], [8, 'Reserved'], [16, 'graceful restart capable'], [32, 'graceful restart helper'],
  [64, 'Stub router support'], [128, 'Traffic engineering'], [256, 'p2p over LAN'], [512, 'path computation server'],
];

export class OpaqueTruncated extends Error {}

export interface OpaqueOutcome {
  readonly text: string;
  readonly complete: boolean;
}

function megabits(bits: number): string {
  const value = new DataView(new ArrayBuffer(4));
  value.setUint32(0, bits >>> 0);
  const scaled = Math.fround(Math.fround(value.getFloat32(0) * 8) / 1000000);
  if (Number.isNaN(scaled)) return bits >>> 31 === 1 ? '-nan' : 'nan';
  if (!Number.isFinite(scaled)) return scaled < 0 ? '-inf' : 'inf';
  return fixedText(scaled, 3);
}

class OpaquePrinter {
  text = '';

  constructor(private readonly bytes: readonly number[], private readonly verbose: number, private readonly name: (address: string) => string) {}

  private byteAt(index: number): number {
    if (index >= this.bytes.length) throw new OpaqueTruncated();
    return this.bytes[index];
  }

  private u16(index: number): number {
    return (this.byteAt(index) << 8) | this.byteAt(index + 1);
  }

  private u32(index: number): number {
    return ((this.byteAt(index) << 24) | (this.byteAt(index + 1) << 16) | (this.byteAt(index + 2) << 8) | this.byteAt(index + 3)) >>> 0;
  }

  private address(index: number): string {
    return this.name(`${this.byteAt(index)}.${this.byteAt(index + 1)}.${this.byteAt(index + 2)}.${this.byteAt(index + 3)}`);
  }

  private within(at: number, count: number): boolean {
    return at + count <= this.bytes.length;
  }

  unknownData(at: number, length: number, ident: string): boolean {
    if (at > this.bytes.length) {
      this.text += `${ident}Dissector error: print_unknown_data called with pointer past end of packet`;
      return false;
    }
    this.text += hexPrintLines(this.bytes.slice(at, at + Math.min(length, this.bytes.length - at)), ident);
    return true;
  }

  graceful(start: number, total: number): boolean {
    let at = start;
    let left = total;
    while (left > 0) {
      if (!this.within(at, 4)) return false;
      if (left < 4) {
        this.text += `\n\t    Remaining LS length ${left} < 4`;
        return false;
      }
      const type = this.u16(at);
      let length = this.u16(at + 2);
      at += 4;
      left -= 4;
      this.text += `\n\t    ${GRACE_TLVS[type] ?? 'unknown'} TLV (${type}), length ${length}, value: `;
      if (length > left) {
        this.text += `\n\t    Bogus length ${length} > ${left}`;
        return false;
      }
      if (type === 0 || length === 0) return false;
      if (!this.within(at, length)) return false;
      switch (type) {
        case 1:
          if (length !== 4) {
            this.text += `\n\t    Bogus length ${length} != 4`;
            return false;
          }
          this.text += `${this.u32(at)}s`;
          break;
        case 2:
          if (length !== 1) {
            this.text += `\n\t    Bogus length ${length} != 1`;
            return false;
          }
          this.text += `${GRACE_REASONS[this.byteAt(at)] ?? 'Unknown'} (${this.byteAt(at)})`;
          break;
        case 3:
          if (length !== 4) {
            this.text += `\n\t    Bogus length ${length} != 4`;
            return false;
          }
          this.text += this.address(at);
          break;
        default:
          if (this.verbose <= 1 && !this.unknownData(at, length, '\n\t      ')) return false;
      }
      if (length % 4 !== 0) length += 4 - (length % 4);
      left = (left - length) >>> 0;
      at += length;
    }
    return true;
  }

  routerInformation(start: number, total: number): boolean {
    let at = start;
    let left = total;
    while (left !== 0) {
      if (!this.within(at, 4)) return false;
      if (left < 4) {
        this.text += `\n\t    Remaining LS length ${left} < 4`;
        return false;
      }
      const type = this.u16(at);
      const length = this.u16(at + 2);
      at += 4;
      left -= 4;
      this.text += `\n\t    ${ROUTER_INFORMATION_TLVS[type] ?? 'unknown'} TLV (${type}), length: ${length}, value: `;
      if (length > left) {
        this.text += `\n\t    Bogus length ${length} > remaining LS length ${left}`;
        return false;
      }
      if (!this.within(at, length)) return false;
      if (type === 1) {
        if (length !== 4) {
          this.text += `\n\t    Bogus length ${length} != 4`;
          return false;
        }
        this.text += `Capabilities: ${bitTokens(ROUTER_CAPABILITIES, this.u32(at), 'Unknown')}`;
      } else if (this.verbose <= 1 && !this.unknownData(at, length, '\n\t      ')) return false;
      at += length;
      left -= length;
    }
    return true;
  }

  trafficEngineering(start: number, total: number): boolean {
    let at = start;
    let left = total;
    while (left !== 0) {
      if (!this.within(at, 4)) return false;
      if (left < 4) {
        this.text += `\n\t    Remaining LS length ${left} < 4`;
        return false;
      }
      const type = this.u16(at);
      let length = this.u16(at + 2);
      at += 4;
      left -= 4;
      this.text += `\n\t    ${TE_TLVS[type] ?? 'unknown'} TLV (${type}), length: ${length}`;
      if (length > left) {
        this.text += `\n\t    Bogus length ${length} > ${left}`;
        return false;
      }
      if (type === 0 || length === 0) return false;
      if (type === 2) {
        while (length !== 0) {
          if (length < 4) {
            this.text += `\n\t    Remaining TLV length ${length} < 4`;
            return false;
          }
          const subType = this.u16(at);
          let subLength = this.u16(at + 2);
          at += 4;
          length -= 4;
          if (subType === 0 || subLength === 0) {
            this.text += INVALID;
            return false;
          }
          this.text += `\n\t      ${TE_LINK_SUBTLVS[subType] ?? 'unknown'} subTLV (${subType}), length: ${subLength}`;
          if (length < subLength) {
            this.text += `\n\t    Remaining TLV length ${length + 4} < ${subLength + 4}`;
            return false;
          }
          if (!this.within(at, subLength)) return false;
          if (!this.subTlv(subType, at, subLength)) return false;
          if (subType === 16) at += subLength;
          if (subLength % 4 !== 0) subLength += 4 - (subLength % 4);
          if (length < subLength) {
            this.text += `\n\t    Remaining TLV length ${length + 4} < ${subLength + 4}`;
            return false;
          }
          length -= subLength;
          at += subLength;
        }
      } else if (type === 1) {
        if (length < 4) {
          this.text += `\n\t    TLV length ${length} < 4`;
          return false;
        }
        this.text += `, ${this.address(at)}`;
      } else if (this.verbose <= 1 && !this.unknownData(at, length, '\n\t      ')) return false;
      if (length % 4 !== 0) length += 4 - (length % 4);
      if (length > left) {
        this.text += `\n\t    Bogus padded length ${length} > ${left}`;
        return false;
      }
      left -= length;
      at += length;
    }
    return true;
  }

  private subTlv(type: number, at: number, length: number): boolean {
    const wrong = (rest: string): boolean => {
      this.text += `${rest}${INVALID}`;
      return false;
    };
    switch (type) {
      case 9:
        if (length !== 4) return wrong(' != 4');
        this.text += `, 0x${this.u32(at).toString(16).padStart(8, '0')}`;
        return true;
      case 2: case 11:
        if (length !== 4 && length !== 8) return wrong(' != 4 && != 8');
        this.text += `, ${this.address(at)} (0x${this.u32(at).toString(16).padStart(8, '0')})`;
        if (length === 8) this.text += `, ${this.address(at + 4)} (0x${this.u32(at + 4).toString(16).padStart(8, '0')})`;
        return true;
      case 3: case 4:
        if (length !== 4) return wrong(' != 4');
        this.text += `, ${this.address(at)}`;
        return true;
      case 6: case 7:
        if (length !== 4) return wrong(' != 4');
        this.text += `, ${megabits(this.u32(at))} Mbps`;
        return true;
      case 8:
        if (length !== 32) return wrong(' != 32');
        for (let teClass = 0; teClass < 8; teClass++) this.text += `\n\t\tTE-Class ${teClass}: ${megabits(this.u32(at + teClass * 4))} Mbps`;
        return true;
      case 17: {
        if (length < 4) return wrong(' < 4');
        const model = this.byteAt(at);
        this.text += `\n\t\tBandwidth Constraints Model ID: ${DIFFSERV_TE_BANDWIDTH_MODELS[model] ?? 'unknown'} (${model})`;
        if (length % 4 !== 0) {
          this.text += `\n\t\tlength ${length} != N x 4`;
          return wrong('');
        }
        if (length > 36) {
          this.text += `\n\t\tlength ${length} > 36`;
          return wrong('');
        }
        for (let teClass = 0; teClass < (length - 4) / 4; teClass++) this.text += `\n\t\t  Bandwidth constraint CT${teClass}: ${megabits(this.u32(at + 4 + teClass * 4))} Mbps`;
        return true;
      }
      case 5:
        if (length !== 4) return wrong(' != 4');
        this.text += `, Metric ${this.u32(at)}`;
        return true;
      case 14:
        if (length !== 4) return wrong(' != 4');
        this.text += `, ${bitTokens(GMPLS_LINK_PROTECTION, this.byteAt(at))}`;
        return true;
      case 15:
        if (length < 36) return wrong(' < 36');
        this.text += `\n\t\tInterface Switching Capability: ${GMPLS_SWITCHING[this.byteAt(at)] ?? 'Unknown'}`;
        this.text += `\n\t\tLSP Encoding: ${GMPLS_ENCODINGS[this.byteAt(at + 1)] ?? 'Unknown'}\n\t\tMax LSP Bandwidth:`;
        for (let level = 0; level < 8; level++) this.text += `\n\t\t  priority level ${level}: ${megabits(this.u32(at + 4 + level * 4))} Mbps`;
        return true;
      case 1:
        if (length !== 1) return wrong(' != 1');
        this.text += `, ${TE_LINK_TYPES[this.byteAt(at)] ?? 'unknown'} (${this.byteAt(at)})`;
        return true;
      case 16: {
        if (length % 4 !== 0) return wrong(' != N x 4');
        let count = length / 4;
        if (count !== 0) this.text += '\n\t\t  Shared risk group: ';
        for (let cursor = at; count > 0; cursor += 4, count--) {
          this.text += `${this.u32(cursor)}`;
          if (count > 1) this.text += ', ';
        }
        return true;
      }
      default:
        return this.verbose > 1 || this.unknownData(at, length, '\n\t\t');
    }
  }
}

export function opaqueLsaText(opaqueType: number, bytes: readonly number[], at: number, length: number, verbose: number, name: (address: string) => string): OpaqueOutcome {
  const printer = new OpaquePrinter(bytes, verbose, name);
  let complete: boolean;
  switch (opaqueType) {
    case OPAQUE_TYPE_ROUTER_INFORMATION:
      complete = printer.routerInformation(at, length);
      break;
    case OPAQUE_TYPE_GRACE:
      complete = printer.graceful(at, length);
      break;
    case OPAQUE_TYPE_TRAFFIC_ENGINEERING:
      complete = printer.trafficEngineering(at, length);
      break;
    default:
      complete = verbose > 1 || printer.unknownData(at, length, '\n\t    ');
  }
  return { text: printer.text, complete };
}

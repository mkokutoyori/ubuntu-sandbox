import { hexPrintLines, nullPaddedText } from './TcpdumpHex';
import { DIFFSERV_TE_BANDWIDTH_MODELS, GMPLS_ENCODINGS, GMPLS_LINK_PROTECTION, GMPLS_PSC_FIRST, GMPLS_PSC_LAST, GMPLS_SWITCHING, GMPLS_TSC, GMPLS_TSC_INDICATIONS, megabitsPerSecond } from './TcpdumpGmpls';
import * as T from './TcpdumpIsisTables';
import { ouiName } from './TcpdumpOui';
import { bitTokens, ipv6Text, maskToPrefixLength, type BitToken } from './TcpdumpTokens';
import { LongjmpTruncated, Truncated, signalLongjmp } from './TcpdumpTruncated';

type AddressName = (address: string) => string;

export interface IsisOptions {
  readonly verbose: number;
  readonly linkLevel: boolean;
  readonly quiet?: boolean;
  readonly name: AddressName;
  readonly ether?: (mac: string) => string;
  readonly delegate?: (nlpid: number, bytes: readonly number[], length: number) => string | null;
}

const CLNP_HEADER = 9;
const ESIS_HEADER = 9;
const CLNP_PDU_ER = 1;
const CLNP_PDU_ERP = 31;
const CLNP_PDU_NAMES: Readonly<Record<number, string>> = { 1: 'Error Report', 29: 'MD', 28: 'Data', 30: 'Echo Request', 31: 'Echo Response' };
const ESIS_PDU_NAMES: Readonly<Record<number, string>> = { 6: 'redirect', 2: 'ESH', 4: 'ISH' };
const CLNP_FLAGS: readonly BitToken[] = [[0x80, 'Segmentation permitted'], [0x40, 'more Segments'], [0x20, 'request Error Report']];
const CLNP_OPTION_NAMES: Readonly<Record<number, string>> = {
  193: 'Discard Reason', 205: 'Priority', 195: 'QoS Maintenance', 197: 'Security', 200: 'Source Routing', 203: 'Route Recording', 204: 'Padding',
};
const CLNP_RFD_CLASSES: Readonly<Record<number, string>> = { 0: 'General', 8: 'Address', 9: 'Source Routeing', 10: 'Lifetime', 11: 'PDU Discarded', 12: 'Reassembly' };
const CLNP_RFD_ERRORS: Readonly<Record<number, Readonly<Record<number, string>>>> = {
  0: {
    0: 'Reason not specified', 1: 'Protocol procedure error', 2: 'Incorrect checksum', 3: 'PDU discarded due to congestion',
    4: 'Header syntax error (cannot be parsed)', 5: 'Segmentation needed but not permitted', 6: 'Incomplete PDU received', 7: 'Duplicate option',
  },
  8: { 0: 'Destination address unreachable', 1: 'Destination address unknown' },
  9: { 0: 'Unspecified source routeing error', 1: 'Syntax error in source routeing field', 2: 'Unknown address in source routeing field', 3: 'Path not acceptable' },
  10: { 0: 'Lifetime expired while data unit in transit', 1: 'Lifetime expired during reassembly' },
  11: { 0: 'Unsupported option not specified', 1: 'Unsupported protocol version', 2: 'Unsupported security option', 3: 'Unsupported source routeing option', 4: 'Unsupported recording of route option' },
  12: { 0: 'Reassembly interference' },
};
const CLNP_SCOPE_VALUES: Readonly<Record<number, string>> = { 0x40: 'Source Address Specific', 0x80: 'Destination Address Specific', 0xc0: 'Globally unique' };
const CLNP_SR_RR_VALUES: Readonly<Record<number, string>> = { 0: 'partial', 1: 'complete' };
const CLNP_SR_RR_NAMES: Readonly<Record<number, string>> = { 200: 'source routing', 203: 'recording of route in progress' };
const CLNP_QOS_GLOBAL: readonly BitToken[] = [[0x20, 'reserved'], [0x10, 'sequencing vs. delay'], [0x08, 'congested'], [0x04, 'delay vs. cost'], [0x02, 'error vs. delay'], [0x01, 'error vs. cost']];
const ESIS_OPTION_NAMES: Readonly<Record<number, string>> = {
  129: 'Protocols supported', 195: 'QoS Maintenance', 197: 'Security', 198: 'ES Configuration Time', 205: 'Priority', 225: 'Addressk Mask', 226: 'SNPA Mask',
};
const ISIS_VERSION = 1;
const COMMON_HEADER = 8;
const IIH_LAN_HEADER = 19;
const IIH_PTP_HEADER = 12;
const LSP_HEADER = 19;
const CSNP_HEADER = 25;
const PSNP_HEADER = 9;
const LAN_PRIORITY_MASK = 0x7f;
const AF_INET = 2;
const AF_INET6 = 10;
const IPV4_BYTES = 4;
const IPV6_BYTES = 16;
const METRIC_BLOCK = 4;

function hex(value: number, width: number): string {
  return (value >>> 0).toString(16).padStart(width, '0');
}

function tokenOrFormat(table: Readonly<Record<number, string>>, value: number, fallback: (value: number) => string): string {
  return table[value] ?? fallback(value);
}

export function osiChecksum(data: readonly number[], offset: number, length: number): number {
  let c0 = 0;
  let c1 = 0;
  for (let index = 0; index < length; index++) {
    if (index === offset || index === offset + 1) {
      c1 += c0;
    } else {
      c0 += data[index];
      c1 += c0;
    }
  }
  c0 %= 255;
  c1 %= 255;
  const multiplied = (length - offset) * c0;
  let x = multiplied - c0 - c1;
  let y = c1 - multiplied - 1;
  if (y >= 0) y++;
  if (x < 0) x--;
  x %= 255;
  y %= 255;
  if (x === 0) x = 255;
  if (y === 0) y = 255;
  y &= 0x00ff;
  return ((x << 8) | y) & 0xffff;
}

export function nsapText(bytes: readonly number[], at: number, length: number): string {
  if (length < 1 || length > 20) return 'isonsap_string: illegal length';
  let text = '';
  for (let index = 0; index < length; index++) {
    text += hex(bytes[at + index], 2);
    if ((index & 1) === 0 && index + 1 < length) text += '.';
  }
  return text;
}

class IsisPrinter {
  text = '';
  protocol = 'isis';

  constructor(private readonly bytes: readonly number[], private readonly opt: IsisOptions) {}

  private get verbose(): number {
    return this.opt.verbose;
  }

  private emit(piece: string): void {
    this.text += piece;
  }

  private fits(at: number, length: number): boolean {
    return at >= 0 && at + length <= this.bytes.length;
  }

  private u8(at: number): number {
    if (!this.fits(at, 1)) throw new LongjmpTruncated();
    return this.bytes[at];
  }

  private u16(at: number): number {
    if (!this.fits(at, 2)) throw new LongjmpTruncated();
    return (this.bytes[at] << 8) | this.bytes[at + 1];
  }

  private u24(at: number): number {
    if (!this.fits(at, 3)) throw new LongjmpTruncated();
    return (this.bytes[at] << 16) | (this.bytes[at + 1] << 8) | this.bytes[at + 2];
  }

  private u32(at: number): number {
    if (!this.fits(at, 4)) throw new LongjmpTruncated();
    return ((this.bytes[at] << 24) | (this.bytes[at + 1] << 16) | (this.bytes[at + 2] << 8) | this.bytes[at + 3]) >>> 0;
  }

  private ipv4(at: number): string {
    if (!this.fits(at, IPV4_BYTES)) throw new LongjmpTruncated();
    return this.opt.name(`${this.bytes[at]}.${this.bytes[at + 1]}.${this.bytes[at + 2]}.${this.bytes[at + 3]}`);
  }

  private ipv6(at: number): string {
    if (!this.fits(at, IPV6_BYTES)) throw new LongjmpTruncated();
    return this.opt.name(ipv6Text(this.bytes, at));
  }

  private printTrunc(): void {
    this.emit(` [|${this.protocol}]`);
  }

  private printInvalid(): void {
    this.emit(' (invalid)');
  }

  private unknownData(at: number, length: number, ident: string): boolean {
    if (at > this.bytes.length) {
      this.emit(`${ident}Dissector error: print_unknown_data called with pointer past end of packet`);
      return false;
    }
    this.emit(hexPrintLines(this.bytes.slice(at, Math.min(at + length, this.bytes.length)), ident));
    return true;
  }

  private id(at: number, idLength: number): string {
    const length = idLength;
    let cursor = at;
    let text = '';
    const systemLength = Math.min(T.SYSTEM_ID_LEN, length);
    for (let index = 1; index <= systemLength; index++) {
      text += hex(this.u8(cursor), 2);
      cursor++;
      if (index === 2 || index === 4) text += '.';
    }
    if (length >= T.NODE_ID_LEN) {
      text += `.${hex(this.u8(cursor), 2)}`;
      cursor++;
    }
    if (length === T.LSP_ID_LEN) text += `-${hex(this.u8(cursor), 2)}`;
    return text;
  }

  private nsap(at: number, length: number): string {
    if (!this.fits(at, length)) throw new LongjmpTruncated();
    return nsapText(this.bytes, at, length);
  }

  private jnp(at: number, length: number): string {
    let text = '';
    const end = at + length;
    for (let cursor = at; cursor < end; cursor++) {
      const byte = this.u8(cursor);
      if (byte === 0) break;
      text += nullPaddedText([byte]);
    }
    return text;
  }

  private hexBytes(from: number): string {
    let text = '';
    for (let cursor = from; cursor < this.bytes.length; cursor++) text += hex(this.bytes[cursor], 2).toUpperCase();
    return text;
  }

  private metricValue(byte: number): number {
    return byte & 0x3f;
  }

  private metricText(byte: number): string {
    return (byte & 0x40) !== 0 ? 'External' : 'Internal';
  }

  private metricBlock(at: number): void {
    const block = [this.u8(at), this.u8(at + 1), this.u8(at + 2), this.u8(at + 3)];
    this.emit(`, Default Metric: ${this.metricValue(block[0])}, ${this.metricText(block[0])}`);
    if ((block[1] & 0x80) === 0) this.emit(`\n\t\t  Delay Metric: ${this.metricValue(block[1])}, ${this.metricText(block[1])}`);
    if ((block[2] & 0x80) === 0) this.emit(`\n\t\t  Expense Metric: ${this.metricValue(block[2])}, ${this.metricText(block[2])}`);
    if ((block[3] & 0x80) === 0) this.emit(`\n\t\t  Error Metric: ${this.metricValue(block[3])}, ${this.metricText(block[3])}`);
  }

  private mcid(at: number): void {
    if (!this.fits(at, T.SPB_MCID_LEN)) {
      this.printTrunc();
      return;
    }
    this.emit(`ID: ${this.u8(at)}, Name: `);
    this.emit(nullPaddedText(this.bytes.slice(at + 1, at + 33)));
    this.emit(`\n\t              Lvl: ${this.u16(at + 33)}`);
    this.emit(', Digest: ');
    for (let index = 0; index < 16; index++) this.emit(`${hex(this.u8(at + 35 + index), 2)} `);
  }

  private mtPortCapSubtlv(start: number, length: number): void {
    let tptr = start;
    let len = length;
    while (len > 2) {
      const type = this.u8(tptr);
      let subLength = this.u8(tptr + 1);
      this.emit(`\n\t       ${T.MT_PORT_CAP_SUBTLV_NAMES[type] ?? 'unknown'} subTLV #${type}, length: ${subLength}`);
      tptr += 2;
      len -= 2;
      if (len < subLength) {
        this.emit(' (> containing TLV length)');
        return;
      }
      if (!this.fits(tptr, subLength)) {
        this.printTrunc();
        return;
      }
      if (type === T.SPB_MCID) {
        if (subLength < T.SPB_MCID_MIN_LEN) {
          this.emit(' (too short)');
          return;
        }
        this.emit('\n\t         MCID: ');
        this.mcid(tptr);
        this.emit('\n\t         AUX-MCID: ');
        this.mcid(tptr + T.SPB_MCID_LEN);
        tptr += T.SPB_MCID_MIN_LEN;
        len -= T.SPB_MCID_MIN_LEN;
        subLength -= T.SPB_MCID_MIN_LEN;
      } else if (type === T.SPB_DIGEST) {
        if (subLength < T.SPB_DIGEST_MIN_LEN) {
          this.emit(' (too short)');
          return;
        }
        const first = this.u8(tptr);
        this.emit(`\n\t        RES: ${first >> 5} V: ${(first >> 4) & 1} A: ${(first >> 2) & 3} D: ${first & 3}`);
        tptr++;
        this.emit('\n\t         Digest: ');
        for (let index = 1; index <= 8; index++) {
          this.emit(`${hex(this.u32(tptr), 8)} `);
          if (index % 4 === 0 && index !== 8) this.emit('\n\t                 ');
          tptr += 4;
        }
        len -= T.SPB_DIGEST_MIN_LEN;
        subLength -= T.SPB_DIGEST_MIN_LEN;
      } else if (type === T.SPB_BVID) {
        while (subLength !== 0) {
          if (subLength < 4) {
            this.emit(' (too short)');
            return;
          }
          this.emit(`\n\t           ECT: ${hex(this.u32(tptr), 8)}`);
          tptr += 4;
          len -= 4;
          subLength -= 4;
          if (subLength < 2) {
            this.emit(' (too short)');
            return;
          }
          const word = this.u16(tptr);
          this.emit(` BVID: ${word >> 4}, U:${hex((word >> 3) & 1, 1)} M:${hex((word >> 2) & 1, 1)} `);
          tptr += 2;
          len -= 2;
          subLength -= 2;
        }
      }
      tptr += subLength;
      len -= subLength;
    }
  }

  private mtCapabilitySubtlv(start: number, length: number): void {
    let tptr = start;
    let len = length;
    while (len > 2) {
      const type = this.u8(tptr);
      let subLength = this.u8(tptr + 1);
      tptr += 2;
      len -= 2;
      this.emit(`\n\t      ${T.MT_CAPABILITY_SUBTLV_NAMES[type] ?? 'unknown'} subTLV #${type}, length: ${subLength}`);
      if (len < subLength) {
        this.emit(' (> containing TLV length)');
        return;
      }
      if (!this.fits(tptr, subLength)) {
        this.printTrunc();
        return;
      }
      if (type === T.SPB_INSTANCE) {
        if (subLength < T.SPB_INSTANCE_MIN_LEN) {
          this.emit(' (too short)');
          return;
        }
        this.emit(`\n\t        CIST Root-ID: ${hex(this.u32(tptr), 8)}`);
        tptr += 4;
        this.emit(` ${hex(this.u32(tptr), 8)}`);
        tptr += 4;
        this.emit(`, Path Cost: ${hex(this.u32(tptr), 8)}`);
        tptr += 4;
        this.emit(`, Prio: ${this.u16(tptr)}`);
        tptr += 2;
        this.emit(`\n\t        RES: ${this.u16(tptr) >> 5}`);
        this.emit(`, V: ${(this.u16(tptr) >> 4) & 1}`);
        this.emit(`, SPSource-ID: ${this.u32(tptr) & 0x000fffff}`);
        tptr += 4;
        this.emit(`, No of Trees: ${hex(this.u8(tptr), 1)}`);
        let trees = this.u8(tptr);
        tptr++;
        len -= T.SPB_INSTANCE_MIN_LEN;
        subLength -= T.SPB_INSTANCE_MIN_LEN;
        while (trees !== 0) {
          if (subLength < T.SPB_INSTANCE_VLAN_TUPLE_LEN) {
            this.printTrunc();
            return;
          }
          const flags = this.u8(tptr);
          this.emit(`\n\t         U:${flags >> 7}, M:${(flags >> 6) & 1}, A:${(flags >> 5) & 1}, RES:${flags & 0x1f}`);
          tptr++;
          this.emit(`, ECT: ${hex(this.u32(tptr), 8)}`);
          tptr += 4;
          const vlans = this.u24(tptr);
          this.emit(`, BVID: ${(vlans >> 12) & 0xfff}, SPVID: ${vlans & 0xfff}`);
          tptr += 3;
          len -= T.SPB_INSTANCE_VLAN_TUPLE_LEN;
          subLength -= T.SPB_INSTANCE_VLAN_TUPLE_LEN;
          trees--;
        }
      } else if (type === T.SPBM_SI) {
        if (subLength < 8) {
          this.printTrunc();
          return;
        }
        this.emit(`\n\t        BMAC: ${hex(this.u32(tptr), 8)}`);
        tptr += 4;
        this.emit(hex(this.u16(tptr), 4));
        tptr += 2;
        this.emit(`, RES: ${this.u16(tptr) >> 12}, VID: ${this.u16(tptr) & 0x0fff}`);
        tptr += 2;
        len -= 8;
        subLength -= 8;
        while (subLength >= 4) {
          const word = this.u32(tptr);
          this.emit(`\n\t        T: ${word >>> 31}, R: ${(word >>> 30) & 1}, RES: ${(word >>> 24) & 0x3f}, ISID: ${word & 0xffffff}`);
          tptr += 4;
          len -= 4;
          subLength -= 4;
        }
      }
      tptr += subLength;
      len -= subLength;
    }
  }

  private tlvIpReach(start: number, ident: string, length: number): boolean {
    let remaining = length;
    let tptr = start;
    while (remaining > 0) {
      if (remaining < 12) {
        this.emit(`short IPv4 Reachability (${remaining} vs 12)`);
        return false;
      }
      if (!this.fits(tptr, 12)) return false;
      const mask = this.u32(tptr + 8);
      const prefixLength = maskToPrefixLength(mask);
      const prefix = this.ipv4(tptr + 4);
      if (prefixLength === -1) this.emit(`${ident}IPv4 prefix: ${prefix} mask ${this.ipv4(tptr + 8)}`);
      else this.emit(`${ident}IPv4 prefix: ${prefix.padStart(15)}/${prefixLength}`);
      const block = [this.u8(tptr), this.u8(tptr + 1), this.u8(tptr + 2), this.u8(tptr + 3)];
      this.emit(`, Distribution: ${(block[0] & 0x80) !== 0 ? 'down' : 'up'}, Metric: ${this.metricValue(block[0])}, ${this.metricText(block[0])}`);
      if ((block[1] & 0x80) === 0) this.emit(`${ident}  Delay Metric: ${this.metricValue(block[1])}, ${this.metricText(block[1])}`);
      if ((block[2] & 0x80) === 0) this.emit(`${ident}  Expense Metric: ${this.metricValue(block[2])}, ${this.metricText(block[2])}`);
      if ((block[3] & 0x80) === 0) this.emit(`${ident}  Error Metric: ${this.metricValue(block[3])}, ${this.metricText(block[3])}`);
      remaining -= 12;
      tptr += 12;
    }
    return true;
  }

  private ipReachSubtlv(start: number, type: number, subLength: number, ident: string): boolean {
    let tptr = start;
    let length = subLength;
    this.emit(`${ident}${T.EXT_IP_REACH_SUBTLV_NAMES[type] ?? 'unknown'} subTLV #${type}, length: ${length}`);
    if (!this.fits(tptr, length)) return false;
    switch (type) {
      case T.EXTD_IP_REACH_MGMT_PREFIX_COLOR:
      case T.EXTD_IP_REACH_ADMIN_TAG32:
        while (length >= 4) {
          this.emit(`, 0x${hex(this.u32(tptr), 8)} (=${this.u32(tptr)})`);
          tptr += 4;
          length -= 4;
        }
        break;
      case T.EXTD_IP_REACH_ADMIN_TAG64:
        while (length >= 8) {
          this.emit(`, 0x${hex(this.u32(tptr), 8)}${hex(this.u32(tptr + 4), 8)}`);
          tptr += 8;
          length -= 8;
        }
        break;
      case T.EXTD_IP_REACH_PREFIX_SID: {
        const flags = this.u8(tptr);
        const algorithm = this.u8(tptr + 1);
        let sid: number;
        if ((flags & T.PREFIX_SID_FLAG_V) !== 0) {
          if (length < 5) {
            this.printTrunc();
            return false;
          }
          sid = this.u24(tptr + 2);
        } else {
          if (length < 6) {
            this.printTrunc();
            return false;
          }
          sid = this.u32(tptr + 2);
        }
        this.emit(`, Flags [${bitTokens(T.PREFIX_SID_FLAGS, flags, 'None')}], Algo ${T.PREFIX_SID_ALGORITHMS[algorithm] ?? 'Unknown'} (${algorithm}), ${(flags & T.PREFIX_SID_FLAG_V) !== 0 ? 'label' : 'index'} ${sid}`);
        break;
      }
      default:
        if (!this.unknownData(tptr, length, '\n\t\t    ')) return false;
        break;
    }
    return true;
  }

  private extIsReach(start: number, startIdent: string, tlvType: number, remainingStart: number): number {
    let tptr = start;
    let ident = startIdent;
    let remaining = remainingStart;
    let processed = 0;
    if (!this.fits(tptr, T.NODE_ID_LEN)) return 0;
    if (remaining < T.NODE_ID_LEN) return 0;
    this.emit(`${ident}IS Neighbor: ${this.id(tptr, T.NODE_ID_LEN)}`);
    tptr += T.NODE_ID_LEN;
    remaining -= T.NODE_ID_LEN;
    processed += T.NODE_ID_LEN;
    if (tlvType !== T.TLV_IS_ALIAS_ID) {
      if (!this.fits(tptr, 3)) return 0;
      if (remaining < 3) return 0;
      this.emit(`, Metric: ${this.u24(tptr)}`);
      tptr += 3;
      remaining -= 3;
      processed += 3;
    }
    if (!this.fits(tptr, 1)) return 0;
    if (remaining < 1) return 0;
    let subSum = this.u8(tptr);
    tptr++;
    remaining--;
    processed++;
    this.emit(`, ${subSum !== 0 ? '' : 'no '}sub-TLVs present`);
    if (subSum !== 0) {
      this.emit(` (${subSum})`);
      ident = `${ident}  `;
      while (subSum !== 0) {
        if (!this.fits(tptr, 2)) return 0;
        if (remaining < 2) {
          this.emit(`${ident}Remaining data in TLV shorter than a subTLV header`);
          processed += remaining;
          break;
        }
        if (subSum < 2) {
          this.emit(`${ident}Remaining data in subTLVs shorter than a subTLV header`);
          processed += subSum;
          break;
        }
        const subType = this.u8(tptr);
        let subLength = this.u8(tptr + 1);
        tptr += 2;
        remaining -= 2;
        subSum -= 2;
        processed += 2;
        this.emit(`${ident}${T.EXT_IS_REACH_SUBTLV_NAMES[subType] ?? 'unknown'} subTLV #${subType}, length: ${subLength}`);
        if (subSum < subLength) {
          this.emit(' (remaining data in subTLVs shorter than the current subTLV)');
          processed += subSum;
          break;
        }
        if (remaining < subLength) {
          this.emit(' (> remaining tlv length)');
          processed += remaining;
          break;
        }
        if (!this.fits(tptr, subLength)) return 0;
        switch (subType) {
          case T.EXT_IS_REACH_ADMIN_GROUP:
          case T.EXT_IS_REACH_LINK_LOCAL_REMOTE_ID:
          case T.EXT_IS_REACH_LINK_REMOTE_ID:
            if (subLength >= 4) {
              this.emit(`, 0x${hex(this.u32(tptr), 8)}`);
              if (subLength === 8) this.emit(`, 0x${hex(this.u32(tptr + 4), 8)}`);
            }
            break;
          case T.EXT_IS_REACH_IPV4_INTF_ADDR:
          case T.EXT_IS_REACH_IPV4_NEIGHBOR_ADDR:
            if (subLength >= IPV4_BYTES) this.emit(`, ${this.ipv4(tptr)}`);
            break;
          case T.EXT_IS_REACH_MAX_LINK_BW:
          case T.EXT_IS_REACH_RESERVABLE_BW:
            if (subLength >= 4) this.emit(`, ${megabitsPerSecond(this.u32(tptr))} Mbps`);
            break;
          case T.EXT_IS_REACH_UNRESERVED_BW:
            if (subLength >= 32) {
              for (let teClass = 0; teClass < 8; teClass++) {
                this.emit(`${ident}  TE-Class ${teClass}: ${megabitsPerSecond(this.u32(tptr))} Mbps`);
                tptr += 4;
                subLength -= 4;
                subSum -= 4;
                processed += 4;
              }
            }
            break;
          case T.EXT_IS_REACH_BW_CONSTRAINTS:
          case T.EXT_IS_REACH_BW_CONSTRAINTS_OLD: {
            if (subLength === 0) break;
            const model = this.u8(tptr);
            this.emit(`${ident}Bandwidth Constraints Model ID: ${DIFFSERV_TE_BANDWIDTH_MODELS[model] ?? 'unknown'} (${model})`);
            tptr++;
            subLength--;
            subSum--;
            processed++;
            for (let teClass = 0; subLength !== 0; teClass++) {
              if (subLength < 4) break;
              this.emit(`${ident}  Bandwidth constraint CT${teClass}: ${megabitsPerSecond(this.u32(tptr))} Mbps`);
              tptr += 4;
              subLength -= 4;
              subSum -= 4;
              processed += 4;
            }
            break;
          }
          case T.EXT_IS_REACH_TE_METRIC:
            if (subLength >= 3) this.emit(`, ${this.u24(tptr)}`);
            break;
          case T.EXT_IS_REACH_LINK_ATTRIBUTE:
            if (subLength === 2) this.emit(`, [ ${bitTokens(T.LINK_ATTRIBUTE_FLAGS, this.u16(tptr), 'Unknown')} ] (0x${hex(this.u16(tptr), 4)})`);
            break;
          case T.EXT_IS_REACH_LINK_PROTECTION_TYPE:
            if (subLength >= 2) this.emit(`, ${bitTokens(GMPLS_LINK_PROTECTION, this.u8(tptr), 'none')}, Priority ${this.u8(tptr + 1)}`);
            break;
          case T.SPB_METRIC:
            if (subLength >= 6) {
              this.emit(`, LM: ${this.u24(tptr)}`);
              tptr += 3;
              subLength -= 3;
              subSum -= 3;
              processed += 3;
              this.emit(`, P: ${this.u8(tptr)}`);
              tptr++;
              subLength--;
              subSum--;
              processed++;
              this.emit(`, P-ID: ${this.u16(tptr)}`);
            }
            break;
          case T.EXT_IS_REACH_INTF_SW_CAP_DESCR:
            if (subLength >= 36) {
              const capability = this.u8(tptr);
              this.emit(`${ident}  Interface Switching Capability:${GMPLS_SWITCHING[capability] ?? 'Unknown'}`);
              this.emit(`, LSP Encoding: ${GMPLS_ENCODINGS[this.u8(tptr + 1)] ?? 'Unknown'}`);
              tptr += 4;
              subLength -= 4;
              subSum -= 4;
              processed += 4;
              this.emit(`${ident}  Max LSP Bandwidth:`);
              for (let level = 0; level < 8; level++) {
                this.emit(`${ident}    priority level ${level}: ${megabitsPerSecond(this.u32(tptr))} Mbps`);
                tptr += 4;
                subLength -= 4;
                subSum -= 4;
                processed += 4;
              }
              if (capability >= GMPLS_PSC_FIRST && capability <= GMPLS_PSC_LAST) {
                if (subLength >= 6) {
                  this.emit(`${ident}  Min LSP Bandwidth: ${megabitsPerSecond(this.u32(tptr))} Mbps`);
                  this.emit(`${ident}  Interface MTU: ${this.u16(tptr + 4)}`);
                }
              } else if (capability === GMPLS_TSC) {
                if (subLength >= 8) {
                  this.emit(`${ident}  Min LSP Bandwidth: ${megabitsPerSecond(this.u32(tptr))} Mbps`);
                  const indication = this.u8(tptr + 4);
                  this.emit(`${ident}  Indication ${GMPLS_TSC_INDICATIONS[indication] ?? `Unknown (${indication})`}`);
                }
              } else if (subLength !== 0) {
                if (!this.unknownData(tptr, subLength, '\n\t\t    ')) return 0;
              }
            }
            break;
          case T.EXT_IS_REACH_LAN_ADJ_SEGMENT_ID:
            if (subLength >= 8) {
              const flags = this.u8(tptr);
              this.emit(`${ident}  Flags: [${bitTokens(T.LAN_ADJ_SID_FLAGS, flags, 'none')}]`);
              const vFlag = (flags & 0x20) !== 0;
              const lFlag = (flags & 0x10) !== 0;
              tptr++;
              subLength--;
              subSum--;
              processed++;
              this.emit(`${ident}  Weight: ${this.u8(tptr)}`);
              tptr++;
              subLength--;
              subSum--;
              processed++;
              if (subLength >= T.SYSTEM_ID_LEN) {
                if (!this.fits(tptr, T.SYSTEM_ID_LEN)) return 0;
                this.emit(`${ident}  Neighbor System-ID: ${this.id(tptr, T.SYSTEM_ID_LEN)}`);
              }
              if (vFlag && lFlag) this.emit(`${ident}  Label: ${this.u24(tptr + T.SYSTEM_ID_LEN)}`);
              else if (!vFlag && !lFlag) this.emit(`${ident}  Index: ${this.u32(tptr + T.SYSTEM_ID_LEN)}`);
              else this.printInvalid();
            }
            break;
          default:
            if (!this.unknownData(tptr, subLength, '\n\t\t    ')) return 0;
            break;
        }
        tptr += subLength;
        remaining -= subLength;
        subSum -= subLength;
        processed += subLength;
      }
    }
    return processed;
  }

  private mtid(at: number, ident: string, remaining: number): number {
    if (remaining < 2) return 0;
    const word = this.u16(at);
    const mtid = word & 0x0fff;
    this.emit(`${ident}${T.MT_NAMES[mtid] ?? 'Reserved for IETF Consensus'}`);
    this.emit(` Topology (0x${hex(mtid, 3)}), Flags: [${bitTokens(T.MT_FLAGS, word & 0xf000, 'none')}]`);
    return 2;
  }

  private extdIpReach(start: number, ident: string, afi: number): number {
    let tptr = start;
    const metric = this.u32(tptr);
    let processed = 4;
    tptr += 4;
    let statusByte: number;
    let bitLength: number;
    if (afi === AF_INET) {
      statusByte = this.u8(tptr);
      tptr++;
      bitLength = statusByte & 0x3f;
      if (bitLength > 32) {
        this.emit(`${ident}IPv4 prefix: bad bit length ${bitLength}`);
        return 0;
      }
      processed++;
    } else if (afi === AF_INET6) {
      statusByte = this.u8(tptr);
      bitLength = this.u8(tptr + 1);
      if (bitLength > 128) {
        this.emit(`${ident}IPv6 prefix: bad bit length ${bitLength}`);
        return 0;
      }
      tptr += 2;
      processed += 2;
    } else {
      return 0;
    }
    const byteLength = Math.floor((bitLength + 7) / 8);
    const prefix = new Array<number>(IPV6_BYTES).fill(0);
    for (let index = 0; index < byteLength; index++) prefix[index] = this.u8(tptr + index);
    tptr += byteLength;
    processed += byteLength;
    if (afi === AF_INET) this.emit(`${ident}IPv4 prefix: ${this.opt.name(`${prefix[0]}.${prefix[1]}.${prefix[2]}.${prefix[3]}`).padStart(15)}/${bitLength}`);
    else this.emit(`${ident}IPv6 prefix: ${this.opt.name(ipv6Text(prefix, 0))}/${bitLength}`);
    this.emit(`, Distribution: ${(statusByte & 0x80) !== 0 ? 'down' : 'up'}, Metric: ${metric}`);
    if (afi === AF_INET && (statusByte & 0x40) !== 0) this.emit(', sub-TLVs present');
    else if (afi === AF_INET6) this.emit(`, ${(statusByte & 0x40) !== 0 ? 'External' : 'Internal'}${(statusByte & 0x20) !== 0 ? ', sub-TLVs present' : ''}`);
    if ((afi === AF_INET && (statusByte & 0x40) !== 0) || (afi === AF_INET6 && (statusByte & 0x20) !== 0)) {
      let subLength = this.u8(tptr);
      tptr++;
      processed += subLength + 1;
      this.emit(` (${subLength})`);
      while (subLength > 0) {
        const type = this.u8(tptr);
        const length = this.u8(tptr + 1);
        tptr += 2;
        if (!this.ipReachSubtlv(tptr, type, length, `${ident}  `)) return 0;
        tptr += length;
        subLength = (subLength - (length + 2)) >>> 0;
      }
    }
    return processed;
  }

  private routerCapSubtlv(start: number, length: number): void {
    let tptr = start;
    let remaining = length & 0xff;
    while (remaining >= 2) {
      const type = this.u8(tptr);
      const subLength = this.u8(tptr + 1);
      remaining -= 2;
      tptr += 2;
      this.emit(`\n\t\t${T.ROUTER_CAPABILITY_SUBTLV_NAMES[type] ?? 'unknown'} subTLV #${type}, length: ${subLength}`);
      if (subLength > remaining) break;
      if (!this.fits(tptr, subLength)) return;
      if (type === T.SUBTLV_ROUTER_CAP_SR) {
        const flags = this.u8(tptr);
        const range = this.u24(tptr + 1);
        this.emit(`, Flags [${bitTokens(T.ROUTER_CAPABILITY_SR_FLAGS, flags, 'None')}], Range ${range}`);
        let sidPointer = tptr + 4;
        let sidRemaining = (subLength - 4) & 0xff;
        while (sidRemaining >= 5) {
          const sidType = this.u8(sidPointer);
          const sidLength = this.u8(sidPointer + 1);
          sidRemaining -= 2;
          sidPointer += 2;
          if (sidLength > sidRemaining) break;
          if (sidType === 1) {
            if (sidLength === 3) this.emit(`, SID value ${this.u24(sidPointer)}`);
            else if (sidLength === 4) this.emit(`, SID value ${this.u32(sidPointer)}`);
            else this.emit(`, Unknown SID length${sidLength}`);
          } else {
            this.unknownData(sidPointer, sidLength, '\n\t\t  ');
          }
          sidPointer += sidLength;
          sidRemaining -= sidLength;
        }
      } else {
        this.unknownData(tptr, subLength, '\n\t\t');
      }
      remaining -= subLength;
      tptr += subLength;
    }
  }

  private checksum(at: number, checksum: number, offset: number, length: number): void {
    if (checksum === 0 || offset < 0 || !this.fits(at + offset, 2) || offset > length || !this.fits(at, length)) {
      this.emit(' (unverified)');
      return;
    }
    const calculated = osiChecksum(this.bytes.slice(at, at + length), offset, length);
    this.emit(calculated === checksum ? ' (correct)' : ` (incorrect should be 0x${hex(calculated, 4)})`);
  }

  private repeatExtIs(first: number, tlvType: number, tlen: number): { tptr: number; tlen: number; failed: boolean } {
    let tptr = first;
    let remaining = tlen;
    while (remaining !== 0) {
      const processed = this.extIsReach(tptr, '\n\t      ', tlvType, remaining);
      if (processed === 0) return { tptr, tlen: remaining, failed: true };
      if (remaining < processed) {
        this.emit(` [remaining tlv length ${remaining} < ${processed}]`);
        this.printInvalid();
        break;
      }
      remaining = (remaining - (processed & 0xff)) & 0xff;
      tptr += processed & 0xff;
    }
    return { tptr, tlen: remaining, failed: false };
  }

  private repeatExtdIp(first: number, afi: number, tlen: number): { tptr: number; tlen: number; failed: boolean } {
    let tptr = first;
    let remaining = tlen;
    while (remaining !== 0) {
      const processed = this.extdIpReach(tptr, '\n\t      ', afi);
      if (processed === 0) return { tptr, tlen: remaining, failed: true };
      if (remaining < processed) {
        this.emit(` [remaining tlv length ${remaining} < ${processed}]`);
        this.printInvalid();
        break;
      }
      remaining = (remaining - (processed & 0xff)) & 0xff;
      tptr += processed & 0xff;
    }
    return { tptr, tlen: remaining, failed: false };
  }

  clnp(start: number, length: number): boolean {
    this.protocol = 'clnp';
    let pptr = start;
    if (!this.fits(pptr, CLNP_HEADER)) throw new Truncated();
    const li = this.u8(pptr + 1);
    let liRemaining = li;
    const optr = pptr;
    if (!this.opt.linkLevel) this.emit('CLNP');
    const version = this.u8(pptr + 2);
    if (version !== 1) {
      this.emit(`version ${version} packet not supported`);
      return false;
    }
    if (li > length) {
      this.emit(` length indicator(${li}) > PDU size (${length})!`);
      return false;
    }
    if (li < CLNP_HEADER) {
      this.emit(` length indicator ${li} < min PDU size:`);
      this.emit(this.hexBytes(pptr));
      return false;
    }
    const pduType = this.u8(pptr + 4) & 0x1f;
    const flags = this.u8(pptr + 4) & 0xe0;
    pptr += CLNP_HEADER;
    liRemaining -= CLNP_HEADER;
    const tooShort = 'li < size of fixed part of CLNP header and addresses';
    if (liRemaining < 1) {
      this.emit(tooShort);
      return false;
    }
    const destinationLength = this.u8(pptr);
    pptr += 1;
    liRemaining -= 1;
    if (liRemaining < destinationLength) {
      this.emit(tooShort);
      return false;
    }
    if (!this.fits(pptr, destinationLength)) throw new Truncated();
    const destination = pptr;
    pptr += destinationLength;
    liRemaining -= destinationLength;
    if (liRemaining < 1) {
      this.emit(tooShort);
      return false;
    }
    let sourceLength = this.u8(pptr);
    pptr += 1;
    liRemaining -= 1;
    if (liRemaining < sourceLength) {
      this.emit(tooShort);
      return false;
    }
    if (!this.fits(pptr, sourceLength)) throw new Truncated();
    let source = pptr;
    pptr += sourceLength;
    liRemaining -= sourceLength;
    const separator = this.opt.linkLevel ? '' : ', ';
    const pduName = tokenOrFormat(CLNP_PDU_NAMES, pduType, (value) => `unknown (${value})`);
    if (this.verbose < 1) {
      this.emit(`${separator}${this.nsap(source, sourceLength)} > ${this.nsap(destination, destinationLength)}, ${pduName}, length ${length}`);
      return true;
    }
    this.emit(`${separator}length ${length}`);
    const lifetime = this.u8(optr + 3);
    this.emit(`\n\t${pduName} PDU, hlen: ${this.u8(optr + 1)}, v: ${this.u8(optr + 2)}, lifetime: ${Math.floor(lifetime / 2)}.${(lifetime % 2) * 5}s, Segment PDU length: ${this.u16(optr + 5)}, checksum: 0x${hex(this.u16(optr + 7), 4)}`);
    this.checksum(optr, this.u16(optr + 7), 7, this.u8(optr + 1));
    this.emit(`\n\tFlags [${bitTokens(CLNP_FLAGS, flags, 'none')}]`);
    this.emit(`\n\tsource address (length ${sourceLength}): ${this.nsap(source, sourceLength)}\n\tdest   address (length ${destinationLength}): ${this.nsap(destination, destinationLength)}`);
    if ((flags & 0x80) !== 0) {
      if (liRemaining < 6) {
        this.emit('li < size of fixed part of CLNP header, addresses, and segment part');
        return false;
      }
      if (!this.fits(pptr, 6)) throw new Truncated();
      this.emit(`\n\tData Unit ID: 0x${hex(this.u16(pptr), 4)}, Segment Offset: ${this.u16(pptr + 2)}, Total PDU Length: ${this.u16(pptr + 4)}`);
      pptr += 6;
      liRemaining -= 6;
    }
    while (liRemaining !== 0) {
      if (liRemaining < 2) {
        this.emit(', bad opts/li');
        return false;
      }
      const op = this.u8(pptr);
      const optionLength = this.u8(pptr + 1);
      pptr += 2;
      liRemaining -= 2;
      if (optionLength > liRemaining) {
        this.emit(`, opt (${op}) too long`);
        return false;
      }
      if (!this.fits(pptr, optionLength)) throw new Truncated();
      liRemaining -= optionLength;
      let tptr = pptr;
      let tlen = optionLength;
      this.emit(`\n\t  ${CLNP_OPTION_NAMES[op] ?? 'Unknown'} Option #${op}, length ${optionLength}, value: `);
      const badLength = ', bad opt len';
      switch (op) {
        case 203:
        case 200: {
          if (tlen < 2) {
            this.emit(badLength);
            return false;
          }
          this.emit(`${CLNP_SR_RR_VALUES[this.u8(tptr)] ?? 'Unknown'} ${CLNP_SR_RR_NAMES[op] ?? `Unknown Option ${op}`}`);
          let nsapOffset = this.u8(tptr + 1);
          if (nsapOffset === 0) {
            this.emit(' Bad NSAP offset (0)');
            break;
          }
          nsapOffset -= 1;
          if (nsapOffset > tlen) {
            this.emit(' Bad NSAP offset (past end of option)');
            break;
          }
          tptr += nsapOffset;
          tlen -= nsapOffset;
          while (tlen > 0) {
            sourceLength = this.u8(tptr);
            if (tlen < sourceLength + 1) {
              this.emit('\n\t    NSAP address goes past end of option');
              break;
            }
            if (sourceLength > 0) {
              source = tptr + 1;
              this.emit(`\n\t    NSAP address (length ${sourceLength}): ${this.nsap(source, sourceLength)}`);
            }
            tlen -= sourceLength + 1;
          }
          break;
        }
        case 205:
          if (tlen < 1) {
            this.emit(badLength);
            return false;
          }
          this.emit(`0x${hex(this.u8(tptr) & 0x0f, 1)}`);
          break;
        case 195:
          if (tlen < 1) {
            this.emit(badLength);
            return false;
          }
          this.emit(`\n\t    Format Code: ${CLNP_SCOPE_VALUES[this.u8(tptr) & 0xc0] ?? 'Reserved'}`);
          if ((this.u8(tptr) & 0xc0) === 0xc0) this.emit(`\n\t    QoS Flags [${bitTokens(CLNP_QOS_GLOBAL, this.u8(tptr) & 0x3f, 'none')}]`);
          break;
        case 197:
          if (tlen < 2) {
            this.emit(badLength);
            return false;
          }
          this.emit(`\n\t    Format Code: ${CLNP_SCOPE_VALUES[this.u8(tptr) & 0xc0] ?? 'Reserved'}, Security-Level ${this.u8(tptr + 1)}`);
          break;
        case 193: {
          if (tlen < 1) {
            this.emit(badLength);
            return false;
          }
          const error = this.u8(tptr);
          const major = (error & 0xf0) >> 4;
          const minor = error & 0x0f;
          this.emit(`\n\t    Class: ${CLNP_RFD_CLASSES[major] ?? 'Unknown'} Error (0x${hex(major, 1)}), ${(CLNP_RFD_ERRORS[major] ?? {})[minor] ?? 'Unknown'} (0x${hex(minor, 1)})`);
          break;
        }
        case 204:
          this.emit('padding data');
          break;
        default:
          this.unknownData(tptr, optionLength, '\n\t  ');
          break;
      }
      if (this.verbose > 1) this.unknownData(pptr, optionLength, '\n\t  ');
      pptr += optionLength;
    }
    if ((pduType === CLNP_PDU_ER || pduType === CLNP_PDU_ERP) && this.u8(pptr) === 0x81) {
      this.emit('\n\t-----original packet-----\n\t');
      this.clnp(pptr, length - li);
      this.protocol = 'clnp';
      return true;
    }
    if (length > pptr - optr) {
      this.emit(`\n\t  undecoded non-header data, length ${length - li}`);
      this.unknownData(pptr, length - (pptr - optr), '\n\t  ');
    }
    return true;
  }

  esis(start: number, length: number): void {
    this.protocol = 'esis';
    let pptr = start;
    if (!this.opt.linkLevel) this.emit('ES-IS');
    if (length <= 2) {
      this.emit(this.opt.quiet === true ? 'bad pkt!' : 'no header at all!');
      return;
    }
    if (!this.fits(pptr, ESIS_HEADER)) throw new Truncated();
    let li = this.u8(pptr + 1);
    const optr = pptr;
    if (this.u8(pptr) !== 0x82) {
      this.emit(` nlpid 0x${hex(this.u8(pptr), 2)} packet not supported`);
      return;
    }
    const version = this.u8(pptr + 2);
    if (version !== 1) {
      this.emit(` version ${version} packet not supported`);
      return;
    }
    if (li > length) {
      this.emit(` length indicator(${li}) > PDU size (${length})!`);
      return;
    }
    if (li < ESIS_HEADER + 2) {
      this.emit(` length indicator ${li} < min PDU size:`);
      this.emit(this.hexBytes(pptr));
      return;
    }
    const pduType = this.u8(pptr + 4) & 0x1f;
    const separator = this.opt.linkLevel ? '' : ', ';
    if (this.verbose < 1) {
      this.emit(`${separator}${tokenOrFormat(ESIS_PDU_NAMES, pduType, (value) => `unknown type (${value})`)}, length ${length}`);
      return;
    }
    this.emit(`${separator}length ${length}\n\t${tokenOrFormat(ESIS_PDU_NAMES, pduType, (value) => `unknown type: ${value}`)} (${pduType})`);
    this.emit(`, v: ${version}${version === 1 ? '' : 'unsupported'}`);
    this.emit(`, checksum: 0x${hex(this.u16(pptr + 7), 4)}`);
    this.checksum(pptr, this.u16(pptr + 7), 7, li);
    this.emit(`, holding time: ${this.u16(pptr + 5)}s, length indicator: ${li}`);
    if (this.verbose > 1) this.unknownData(optr, ESIS_HEADER, '\n\t');
    pptr += ESIS_HEADER;
    li -= ESIS_HEADER;
    const need = (what: string): boolean => {
      if (li < 1) {
        this.emit(`, bad ${what}/li`);
        return false;
      }
      return true;
    };
    switch (pduType) {
      case 6: {
        if (!this.fits(pptr, 1)) throw new Truncated();
        if (!need('redirect')) return;
        const destinationLength = this.u8(pptr);
        pptr++;
        li--;
        if (!this.fits(pptr, destinationLength)) throw new Truncated();
        if (li < destinationLength) {
          this.emit(', bad redirect/li');
          return;
        }
        const destination = pptr;
        pptr += destinationLength;
        li -= destinationLength;
        this.emit(`\n\t  ${this.nsap(destination, destinationLength)}`);
        if (!this.fits(pptr, 1)) throw new Truncated();
        if (!need('redirect')) return;
        const snpaLength = this.u8(pptr);
        pptr++;
        li--;
        if (!this.fits(pptr, snpaLength)) throw new Truncated();
        if (li < snpaLength) {
          this.emit(', bad redirect/li');
          return;
        }
        const snpa = pptr;
        pptr += snpaLength;
        li -= snpaLength;
        if (!this.fits(pptr, 1)) throw new Truncated();
        if (!need('redirect')) return;
        const netLength = this.u8(pptr);
        pptr++;
        if (!this.fits(pptr, netLength)) throw new Truncated();
        if (li < netLength) {
          this.emit(', bad redirect/li');
          return;
        }
        const net = pptr;
        pptr += netLength;
        li -= netLength;
        const snpaBytes = this.bytes.slice(snpa, snpa + snpaLength);
        const snpaText = snpaLength === 6 ? (this.opt.ether ?? ((mac: string) => mac))(snpaBytes.map((byte) => hex(byte, 2)).join(':')) : snpaLength === 0 ? '<empty>' : snpaBytes.map((byte) => hex(byte, 2)).join(':');
        this.emit(`\n\t  SNPA (length: ${snpaLength}): ${snpaText}`);
        if (netLength !== 0) this.emit(`\n\t  NET (length: ${netLength}) ${this.nsap(net, netLength)}`);
        break;
      }
      case 2: {
        if (!this.fits(pptr, 1)) throw new Truncated();
        if (!need('esh')) return;
        let sources = this.u8(pptr);
        pptr++;
        li--;
        this.emit(`\n\t  Number of Source Addresses: ${sources}`);
        while (sources > 0) {
          if (!this.fits(pptr, 1)) throw new Truncated();
          if (!need('esh')) return;
          const sourceLength = this.u8(pptr);
          pptr++;
          li--;
          if (!this.fits(pptr, sourceLength)) throw new Truncated();
          if (li < sourceLength) {
            this.emit(', bad esh/li');
            return;
          }
          this.emit(`\n\t  NET (length: ${sourceLength}): ${this.nsap(pptr, sourceLength)}`);
          pptr += sourceLength;
          li -= sourceLength;
          sources--;
        }
        break;
      }
      case 4: {
        if (!this.fits(pptr, 1)) throw new Truncated();
        if (!need('ish')) return;
        const sourceLength = this.u8(pptr);
        pptr++;
        li--;
        if (!this.fits(pptr, sourceLength)) throw new Truncated();
        if (li < sourceLength) {
          this.emit(', bad ish/li');
          return;
        }
        this.emit(`\n\t  NET (length: ${sourceLength}): ${this.nsap(pptr, sourceLength)}`);
        pptr += sourceLength;
        li -= sourceLength;
        break;
      }
      default:
        if (this.verbose <= 1 && this.fits(pptr, 1)) this.unknownData(pptr, this.bytes.length - pptr, '\n\t  ');
        return;
    }
    while (li !== 0) {
      if (li < 2) {
        this.emit(', bad opts/li');
        return;
      }
      const op = this.u8(pptr);
      let optionLength = this.u8(pptr + 1);
      pptr += 2;
      li -= 2;
      if (optionLength > li) {
        this.emit(`, opt (${op}) too long`);
        return;
      }
      li -= optionLength;
      let tptr = pptr;
      const total = optionLength;
      this.emit(`\n\t  ${ESIS_OPTION_NAMES[op] ?? 'Unknown'} Option #${op}, length ${optionLength}, value: `);
      switch (op) {
        case 198:
          if (optionLength === 2) {
            if (!this.fits(pptr, 2)) throw new Truncated();
            this.emit(`${this.u16(tptr)}s`);
          } else {
            this.emit('(bad length)');
          }
          break;
        case 129:
          while (optionLength > 0) {
            this.emit(`${T.NLPID_NAMES[this.u8(tptr)] ?? 'unknown'} (0x${hex(this.u8(tptr), 2)})`);
            if (optionLength > 1) this.emit(', ');
            tptr++;
            optionLength--;
          }
          break;
        default:
          this.unknownData(tptr, optionLength, '\n\t  ');
          break;
      }
      if (this.verbose > 1) this.unknownData(pptr, total, '\n\t  ');
      pptr += total;
    }
  }

  print(length: number): boolean {
    const p = 0;
    let packetLength = length;
    let remainingLength = length;
    if (!this.fits(0, COMMON_HEADER) || length < COMMON_HEADER) throw new Truncated();
    let pptr = p + COMMON_HEADER;
    const eflag = this.opt.linkLevel;
    if (!eflag) this.emit('IS-IS');
    const version = this.u8(p + 2);
    if (version !== ISIS_VERSION) {
      this.emit(`version ${version} packet not supported`);
      return false;
    }
    const pduIdLength = this.u8(p + 3);
    if (pduIdLength !== T.SYSTEM_ID_LEN && pduIdLength !== 0) {
      this.emit(`system ID length of ${pduIdLength} is not supported`);
      return false;
    }
    const pduVersion = this.u8(p + 5);
    if (pduVersion !== ISIS_VERSION) {
      this.emit(`version ${pduVersion} packet not supported`);
      return false;
    }
    const fixedLength = this.u8(p + 1);
    if (remainingLength < fixedLength) {
      this.emit(`fixed header length ${fixedLength} > packet length ${remainingLength}`);
      return false;
    }
    if (fixedLength < COMMON_HEADER) {
      this.emit(`fixed header length ${fixedLength} < minimum header size ${COMMON_HEADER}`);
      return false;
    }
    const pduMaxArea = this.u8(p + 7);
    let maxArea: number;
    if (pduMaxArea === 0) {
      maxArea = 3;
    } else if (pduMaxArea === 255) {
      this.emit('bad packet -- 255 areas');
      return false;
    } else {
      maxArea = pduMaxArea;
    }
    const idLength = pduIdLength === 0 ? 6 : pduIdLength;
    if (idLength !== 6) {
      this.emit(`bad packet -- illegal sys-ID length (${idLength})`);
      return false;
    }
    const pduType = this.u8(p + 4);
    const separator = eflag ? '' : ', ';
    if (this.verbose === 0) {
      this.emit(`${separator}${T.PDU_NAMES[pduType] ?? `unknown PDU-Type ${pduType}`}`);
    } else {
      this.emit(`${separator}length ${length}`);
      this.emit(`\n\t${T.PDU_NAMES[pduType] ?? `unknown, type ${pduType}`}, hlen: ${fixedLength}, v: ${version}, pdu-v: ${pduVersion}, sys-id-len: ${idLength} (${pduIdLength}), max-area: ${maxArea} (${pduMaxArea})`);
      if (this.verbose > 1 && !this.unknownData(p, 8, '\n\t')) return false;
    }
    const decrement = (size: number): boolean => {
      if (packetLength < size) {
        this.emit(` [packet length ${packetLength} < ${size}]`);
        this.printInvalid();
        return false;
      }
      packetLength -= size;
      return true;
    };
    switch (pduType) {
      case T.PDU_L1_LAN_IIH:
      case T.PDU_L2_LAN_IIH: {
        if (fixedLength !== COMMON_HEADER + IIH_LAN_HEADER) {
          this.emit(`, bogus fixed header length ${fixedLength} should be ${COMMON_HEADER + IIH_LAN_HEADER}`);
          return false;
        }
        if (!this.fits(pptr, IIH_LAN_HEADER)) throw new Truncated();
        if (remainingLength < COMMON_HEADER + IIH_LAN_HEADER) throw new Truncated();
        if (this.verbose === 0) {
          this.emit(`, src-id ${this.id(pptr + 1, T.SYSTEM_ID_LEN)}`);
          this.emit(`, lan-id ${this.id(pptr + 12, T.NODE_ID_LEN)}, prio ${this.u8(pptr + 11)}`);
          this.emit(`, length ${remainingLength}`);
          return true;
        }
        const pduLength = this.u16(pptr + 9);
        if (packetLength > pduLength) {
          packetLength = pduLength;
          remainingLength = pduLength;
        }
        const circuit = this.u8(pptr);
        this.emit(`\n\t  source-id: ${this.id(pptr + 1, T.SYSTEM_ID_LEN)},  holding time: ${this.u16(pptr + 7)}s, Flags: [${tokenOrFormat(T.IIH_CIRCUIT_TYPES, circuit, (value) => `unknown circuit type 0x${hex(value, 2)}`)}]`);
        this.emit(`\n\t  lan-id:    ${this.id(pptr + 12, T.NODE_ID_LEN)}, Priority: ${this.u8(pptr + 11) & LAN_PRIORITY_MASK}, PDU length: ${pduLength}`);
        if (this.verbose > 1 && !this.unknownData(pptr, IIH_LAN_HEADER, '\n\t  ')) return false;
        if (!decrement(COMMON_HEADER + IIH_LAN_HEADER)) return true;
        pptr = p + COMMON_HEADER + IIH_LAN_HEADER;
        break;
      }
      case T.PDU_PTP_IIH: {
        if (fixedLength !== COMMON_HEADER + IIH_PTP_HEADER) {
          this.emit(`, bogus fixed header length ${fixedLength} should be ${COMMON_HEADER + IIH_PTP_HEADER}`);
          return false;
        }
        if (!this.fits(pptr, IIH_PTP_HEADER)) throw new Truncated();
        if (remainingLength < COMMON_HEADER + IIH_PTP_HEADER) throw new Truncated();
        if (this.verbose === 0) {
          this.emit(`, src-id ${this.id(pptr + 1, T.SYSTEM_ID_LEN)}`);
          this.emit(`, length ${remainingLength}`);
          return true;
        }
        const pduLength = this.u16(pptr + 9);
        if (packetLength > pduLength) {
          packetLength = pduLength;
          remainingLength = pduLength;
        }
        const circuit = this.u8(pptr);
        this.emit(`\n\t  source-id: ${this.id(pptr + 1, T.SYSTEM_ID_LEN)}, holding time: ${this.u16(pptr + 7)}s, Flags: [${tokenOrFormat(T.IIH_CIRCUIT_TYPES, circuit, (value) => `unknown circuit type 0x${hex(value, 2)}`)}]`);
        this.emit(`\n\t  circuit-id: 0x${hex(this.u8(pptr + 11), 2)}, PDU length: ${pduLength}`);
        if (this.verbose > 1 && !this.unknownData(pptr, IIH_PTP_HEADER, '\n\t  ')) return false;
        if (!decrement(COMMON_HEADER + IIH_PTP_HEADER)) return true;
        pptr = p + COMMON_HEADER + IIH_PTP_HEADER;
        break;
      }
      case T.PDU_L1_LSP:
      case T.PDU_L2_LSP: {
        if (fixedLength !== COMMON_HEADER + LSP_HEADER) {
          this.emit(`, bogus fixed header length ${fixedLength} should be ${LSP_HEADER}`);
          return false;
        }
        if (!this.fits(pptr, LSP_HEADER)) throw new Truncated();
        if (remainingLength < COMMON_HEADER + LSP_HEADER) throw new Truncated();
        if (this.verbose === 0) {
          this.emit(`, lsp-id ${this.id(pptr + 4, T.LSP_ID_LEN)}, seq 0x${hex(this.u32(pptr + 12), 8)}, lifetime ${String(this.u16(pptr + 2)).padStart(5)}s`);
          this.emit(`, length ${remainingLength}`);
          return true;
        }
        const pduLength = this.u16(pptr);
        if (packetLength > pduLength) {
          packetLength = pduLength;
          remainingLength = pduLength;
        }
        this.emit(`\n\t  lsp-id: ${this.id(pptr + 4, T.LSP_ID_LEN)}, seq: 0x${hex(this.u32(pptr + 12), 8)}, lifetime: ${String(this.u16(pptr + 2)).padStart(5)}s\n\t  chksum: 0x${hex(this.u16(pptr + 16), 4)}`);
        this.checksum(pptr + 4, this.u16(pptr + 16), 12, remainingLength - 12);
        const typeBlock = this.u8(pptr + 18);
        this.emit(`, PDU length: ${pduLength}, Flags: [ ${(typeBlock & 0x4) !== 0 ? 'Overload bit set, ' : ''}`);
        if ((typeBlock & 0x78) !== 0) {
          this.emit((typeBlock & 0x8) !== 0 ? 'default ' : '');
          this.emit((typeBlock & 0x10) !== 0 ? 'delay ' : '');
          this.emit((typeBlock & 0x20) !== 0 ? 'expense ' : '');
          this.emit((typeBlock & 0x40) !== 0 ? 'error ' : '');
          this.emit('ATT bit set, ');
        }
        this.emit((typeBlock & 0x80) !== 0 ? 'P bit set, ' : '');
        this.emit(`${tokenOrFormat(T.LSP_IS_TYPES, typeBlock & 0x3, (value) => `Unknown(0x${value.toString(16)})`)} ]`);
        if (this.verbose > 1 && !this.unknownData(pptr, LSP_HEADER, '\n\t  ')) return false;
        if (!decrement(COMMON_HEADER + LSP_HEADER)) return true;
        pptr = p + COMMON_HEADER + LSP_HEADER;
        break;
      }
      case T.PDU_L1_CSNP:
      case T.PDU_L2_CSNP: {
        if (fixedLength !== COMMON_HEADER + CSNP_HEADER) {
          this.emit(`, bogus fixed header length ${fixedLength} should be ${COMMON_HEADER + CSNP_HEADER}`);
          return false;
        }
        if (!this.fits(pptr, CSNP_HEADER)) throw new Truncated();
        if (remainingLength < COMMON_HEADER + CSNP_HEADER) throw new Truncated();
        if (this.verbose === 0) {
          this.emit(`, src-id ${this.id(pptr + 2, T.NODE_ID_LEN)}`);
          this.emit(`, length ${remainingLength}`);
          return true;
        }
        const pduLength = this.u16(pptr);
        if (packetLength > pduLength) {
          packetLength = pduLength;
          remainingLength = pduLength;
        }
        this.emit(`\n\t  source-id:    ${this.id(pptr + 2, T.NODE_ID_LEN)}, PDU length: ${pduLength}`);
        this.emit(`\n\t  start lsp-id: ${this.id(pptr + 9, T.LSP_ID_LEN)}`);
        this.emit(`\n\t  end lsp-id:   ${this.id(pptr + 17, T.LSP_ID_LEN)}`);
        if (this.verbose > 1 && !this.unknownData(pptr, CSNP_HEADER, '\n\t  ')) return false;
        if (!decrement(COMMON_HEADER + CSNP_HEADER)) return true;
        pptr = p + COMMON_HEADER + CSNP_HEADER;
        break;
      }
      case T.PDU_L1_PSNP:
      case T.PDU_L2_PSNP: {
        if (fixedLength !== COMMON_HEADER + PSNP_HEADER) {
          this.emit(`- bogus fixed header length ${fixedLength} should be ${COMMON_HEADER + PSNP_HEADER}`);
          return false;
        }
        if (!this.fits(pptr, PSNP_HEADER)) throw new Truncated();
        if (remainingLength < COMMON_HEADER + PSNP_HEADER) throw new Truncated();
        if (this.verbose === 0) {
          this.emit(`, src-id ${this.id(pptr + 2, T.NODE_ID_LEN)}`);
          this.emit(`, length ${remainingLength}`);
          return true;
        }
        const pduLength = this.u16(pptr);
        if (packetLength > pduLength) {
          packetLength = pduLength;
          remainingLength = pduLength;
        }
        this.emit(`\n\t  source-id:    ${this.id(pptr + 2, T.NODE_ID_LEN)}, PDU length: ${pduLength}`);
        if (this.verbose > 1 && !this.unknownData(pptr, PSNP_HEADER, '\n\t  ')) return false;
        if (!decrement(COMMON_HEADER + PSNP_HEADER)) return true;
        pptr = p + COMMON_HEADER + PSNP_HEADER;
        break;
      }
      default:
        if (this.verbose === 0) {
          this.emit(`, length ${remainingLength}`);
          return true;
        }
        this.unknownData(pptr, remainingLength, '\n\t  ');
        return false;
    }
    return this.tlvs(p, pptr, packetLength, remainingLength);
  }

  private tlvs(optr: number, start: number, startPacketLength: number, length: number): boolean {
    let pptr = start;
    let packetLength = startPacketLength;
    try {
      while (packetLength > 0) {
        if (!this.fits(pptr, 2)) throw new Truncated();
        if (packetLength < 2) throw new Truncated();
        const tlvType = this.u8(pptr);
        const tlvLength = this.u8(pptr + 1);
        pptr += 2;
        packetLength -= 2;
        let tlen = tlvLength;
        let tptr = pptr;
        this.emit(`\n\t    ${T.TLV_NAMES[tlvType] ?? 'unknown'} TLV #${tlvType}, length: ${tlvLength}`);
        if (packetLength < tlvLength) throw new Truncated();
        const outcome = this.oneTlv(optr, pptr, tlvType, tlvLength, length, tptr, tlen);
        if (outcome === 'stop') return true;
        if (outcome === 'fail') return false;
        if (this.verbose > 1 && !this.unknownData(pptr, tlvLength, '\n\t      ')) return false;
        pptr += tlvLength;
        packetLength -= tlvLength;
        tptr = pptr;
        tlen = 0;
      }
      if (packetLength !== 0) this.emit(`\n\t      ${packetLength} straggler bytes`);
      return true;
    } catch (error) {
      if (error instanceof Truncated) {
        this.printTrunc();
        return true;
      }
      throw error;
    }
  }

  private oneTlv(optr: number, pptr: number, tlvType: number, tlvLength: number, length: number, startPointer: number, startLength: number): 'next' | 'stop' | 'fail' {
    let tptr = startPointer;
    let tlen = startLength;
    const trunc = (): never => {
      throw new Truncated();
    };
    const tlvTrunc = (): 'next' => 'next';
    switch (tlvType) {
      case T.TLV_AREA_ADDR:
        while (tlen !== 0) {
          const addressLength = this.u8(tptr);
          tptr++;
          tlen--;
          if (tlen < addressLength) return tlvTrunc();
          this.emit(`\n\t      Area address (length: ${addressLength}): ${this.nsap(tptr, addressLength)}`);
          tptr += addressLength;
          tlen -= addressLength;
        }
        break;
      case T.TLV_ISNEIGH:
        while (tlen !== 0) {
          if (tlen < 6) return tlvTrunc();
          if (!this.fits(tptr, 6)) trunc();
          this.emit(`\n\t      SNPA: ${this.id(tptr, 6)}`);
          tlen -= 6;
          tptr += 6;
        }
        break;
      case T.TLV_INSTANCE_ID: {
        if (tlen < 4) return tlvTrunc();
        const values = (tlen - 2) >> 1;
        this.emit(`\n\t      Instance ID: ${this.u16(tptr)}, ITIDs(${values})${values !== 0 ? ':' : ''} `);
        tptr += 2;
        tlen -= 2;
        for (let index = 0; index < values; index++) {
          this.emit(`${this.u16(tptr)}`);
          if (index < values - 1) this.emit(', ');
          tptr += 2;
          tlen -= 2;
        }
        break;
      }
      case T.TLV_PADDING:
        break;
      case T.TLV_MT_IS_REACH: {
        const mtLength = this.mtid(tptr, '\n\t      ', tlen);
        if (mtLength === 0) trunc();
        tptr += mtLength;
        tlen -= mtLength;
        if (this.repeatExtIs(tptr, tlvType, tlen).failed) trunc();
        break;
      }
      case T.TLV_IS_ALIAS_ID:
      case T.TLV_EXT_IS_REACH:
        if (this.repeatExtIs(tptr, tlvType, tlen).failed) trunc();
        break;
      case T.TLV_IS_REACH:
        if (tlen < 1) return tlvTrunc();
        this.emit(`\n\t      ${tokenOrFormat(T.IS_REACH_VIRTUAL, this.u8(tptr), (value) => `bogus virtual flag 0x${hex(value, 2)}`)}`);
        tptr++;
        tlen--;
        while (tlen !== 0) {
          if (tlen < 11) return tlvTrunc();
          if (!this.fits(tptr, 11)) trunc();
          this.emit(`\n\t      IS Neighbor: ${this.id(tptr + METRIC_BLOCK, T.NODE_ID_LEN)}`);
          this.metricBlock(tptr);
          tlen -= 11;
          tptr += 11;
        }
        break;
      case T.TLV_ESNEIGH:
        while (tlen !== 0) {
          if (tlen < 10) return tlvTrunc();
          if (!this.fits(tptr, 10)) trunc();
          this.emit(`\n\t      ES Neighbor: ${this.id(tptr + METRIC_BLOCK, T.SYSTEM_ID_LEN)}`);
          this.metricBlock(tptr);
          tlen -= 10;
          tptr += 10;
        }
        break;
      case T.TLV_INT_IP_REACH:
      case T.TLV_EXT_IP_REACH:
        if (!this.tlvIpReach(pptr, '\n\t      ', tlvLength)) return 'stop';
        break;
      case T.TLV_EXTD_IP_REACH:
        if (this.repeatExtdIp(tptr, AF_INET, tlen).failed) trunc();
        break;
      case T.TLV_MT_IP_REACH: {
        const mtLength = this.mtid(tptr, '\n\t      ', tlen);
        if (mtLength === 0) trunc();
        tptr += mtLength;
        tlen -= mtLength;
        if (this.repeatExtdIp(tptr, AF_INET, tlen).failed) trunc();
        break;
      }
      case T.TLV_IP6_REACH:
        if (this.repeatExtdIp(tptr, AF_INET6, tlen).failed) trunc();
        break;
      case T.TLV_MT_IP6_REACH: {
        const mtLength = this.mtid(tptr, '\n\t      ', tlen);
        if (mtLength === 0) trunc();
        tptr += mtLength;
        tlen -= mtLength;
        if (this.repeatExtdIp(tptr, AF_INET6, tlen).failed) trunc();
        break;
      }
      case T.TLV_IP6ADDR:
        while (tlen !== 0) {
          if (tlen < IPV6_BYTES) return tlvTrunc();
          this.emit(`\n\t      IPv6 interface address: ${this.ipv6(tptr)}`);
          tptr += IPV6_BYTES;
          tlen -= IPV6_BYTES;
        }
        break;
      case T.TLV_AUTH: {
        if (tlen < 1) return tlvTrunc();
        const authType = this.u8(tptr);
        tptr++;
        tlen--;
        this.emit(`\n\t      ${tokenOrFormat(T.AUTH_NAMES, authType, (value) => `unknown Authentication type 0x${hex(value, 2)}`)}: `);
        switch (authType) {
          case T.SUBTLV_AUTH_SIMPLE:
            this.emit(this.jnp(tptr, tlen));
            break;
          case T.SUBTLV_AUTH_MD5:
            for (let index = 0; index < tlen; index++) this.emit(hex(this.u8(tptr + index), 2));
            if (tlen !== T.SUBTLV_AUTH_MD5_LEN) this.emit(', (invalid subTLV) ');
            this.emit(' (unchecked)');
            break;
          case T.SUBTLV_AUTH_GENERIC:
            if (tlen < 2) return tlvTrunc();
            this.emit(`${this.u16(tptr)}, password: `);
            tptr += 2;
            tlen -= 2;
            for (let index = 0; index < tlen; index++) this.emit(hex(this.u8(tptr + index), 2));
            break;
          default:
            if (!this.unknownData(tptr, tlen, '\n\t\t  ')) return 'fail';
            break;
        }
        break;
      }
      case T.TLV_PTP_ADJ:
        if (tlen >= 1) {
          this.emit(`\n\t      Adjacency State: ${T.PTP_ADJACENCY_STATES[this.u8(tptr)] ?? 'unknown'} (${this.u8(tptr)})`);
          tlen--;
        }
        if (tlen > 4) {
          this.emit(`\n\t      Extended Local circuit-ID: 0x${hex(this.u32(tptr + 1), 8)}`);
          tlen -= 4;
        }
        if (tlen >= T.SYSTEM_ID_LEN) {
          if (!this.fits(tptr + 5, T.SYSTEM_ID_LEN)) trunc();
          this.emit(`\n\t      Neighbor System-ID: ${this.id(tptr + 5, T.SYSTEM_ID_LEN)}`);
          tlen -= T.SYSTEM_ID_LEN;
        }
        if (tlen >= 4) this.emit(`\n\t      Neighbor Extended Local circuit-ID: 0x${hex(this.u32(tptr + 11), 8)}`);
        break;
      case T.TLV_PROTOCOLS:
        this.emit('\n\t      NLPID(s): ');
        while (tlen !== 0) {
          this.emit(`${T.NLPID_NAMES[this.u8(tptr)] ?? 'unknown'} (0x${hex(this.u8(tptr), 2)})`);
          if (tlen > 1) this.emit(', ');
          tptr++;
          tlen--;
        }
        break;
      case T.TLV_MT_PORT_CAP: {
        if (tlen < 2) return tlvTrunc();
        const word = this.u16(tptr);
        this.emit(`\n\t       RES: ${word >> 12}, MTID(s): ${word & 0x0fff}`);
        tptr += 2;
        tlen -= 2;
        if (tlen !== 0) this.mtPortCapSubtlv(tptr, tlen);
        break;
      }
      case T.TLV_MT_CAPABILITY: {
        if (tlen < 2) return tlvTrunc();
        const word = this.u16(tptr);
        this.emit(`\n\t      O: ${(word >> 15) & 1}, RES: ${(word >> 12) & 7}, MTID(s): ${word & 0x0fff}`);
        tptr += 2;
        tlen -= 2;
        if (tlen !== 0) this.mtCapabilitySubtlv(tptr, tlen);
        break;
      }
      case T.TLV_TE_ROUTER_ID:
        if (tlen < IPV4_BYTES) return tlvTrunc();
        this.emit(`\n\t      Traffic Engineering Router ID: ${this.ipv4(pptr)}`);
        break;
      case T.TLV_IPADDR:
        while (tlen !== 0) {
          if (tlen < IPV4_BYTES) return tlvTrunc();
          this.emit(`\n\t      IPv4 interface address: ${this.ipv4(tptr)}`);
          tptr += IPV4_BYTES;
          tlen -= IPV4_BYTES;
        }
        break;
      case T.TLV_HOSTNAME:
        this.emit('\n\t      Hostname: ');
        this.emit(this.jnp(tptr, tlen));
        break;
      case T.TLV_SHARED_RISK_GROUP:
        if (tlen < T.NODE_ID_LEN) break;
        if (!this.fits(tptr, T.NODE_ID_LEN)) trunc();
        this.emit(`\n\t      IS Neighbor: ${this.id(tptr, T.NODE_ID_LEN)}`);
        tptr += T.NODE_ID_LEN;
        tlen -= T.NODE_ID_LEN;
        if (tlen < 1) break;
        this.emit(`, Flags: [${(this.u8(tptr) & 1) !== 0 ? 'numbered' : 'unnumbered'}]`);
        tptr++;
        tlen--;
        if (tlen < IPV4_BYTES) break;
        this.emit(`\n\t      IPv4 interface address: ${this.ipv4(tptr)}`);
        tptr += IPV4_BYTES;
        tlen -= IPV4_BYTES;
        if (tlen < IPV4_BYTES) break;
        this.emit(`\n\t      IPv4 neighbor address: ${this.ipv4(tptr)}`);
        tptr += IPV4_BYTES;
        tlen -= IPV4_BYTES;
        while (tlen !== 0) {
          if (tlen < 4) return tlvTrunc();
          this.emit(`\n\t      Link-ID: 0x${hex(this.u32(tptr), 8)}`);
          tptr += 4;
          tlen -= 4;
        }
        break;
      case T.TLV_LSP:
        while (tlen !== 0) {
          if (tlen < 16) return tlvTrunc();
          if (!this.fits(tptr + 2 + T.LSP_ID_LEN - 1, 1)) trunc();
          this.emit(`\n\t      lsp-id: ${this.id(tptr + 2, T.LSP_ID_LEN)}`);
          this.emit(`, seq: 0x${hex(this.u32(tptr + 10), 8)}`);
          this.emit(`, lifetime: ${String(this.u16(tptr)).padStart(5)}s`);
          this.emit(`, chksum: 0x${hex(this.u16(tptr + 14), 4)}`);
          tlen -= 16;
          tptr += 16;
        }
        break;
      case T.TLV_CHECKSUM:
        if (tlen < 2) break;
        if (!this.fits(tptr, 2)) trunc();
        this.emit(`\n\t      checksum: 0x${hex(this.u16(tptr), 4)} `);
        this.checksum(optr, this.u16(tptr), tptr - optr, length);
        break;
      case T.TLV_POI: {
        if (tlen < 1) return tlvTrunc();
        const systemIds = this.u8(tptr);
        tptr++;
        tlen--;
        if (systemIds === 0) {
          this.emit(' No system IDs supplied');
        } else {
          if (tlen < T.SYSTEM_ID_LEN) return tlvTrunc();
          if (!this.fits(tptr, T.SYSTEM_ID_LEN)) trunc();
          this.emit(`\n\t      Purge Originator System-ID: ${this.id(tptr, T.SYSTEM_ID_LEN)}`);
          tptr += T.SYSTEM_ID_LEN;
          tlen -= T.SYSTEM_ID_LEN;
          if (systemIds > 1) {
            if (tlen < T.SYSTEM_ID_LEN) return tlvTrunc();
            if (!this.fits(tptr, 2 * T.SYSTEM_ID_LEN + 1)) trunc();
            this.emit(`\n\t      Received from System-ID: ${this.id(tptr, T.SYSTEM_ID_LEN)}`);
          }
        }
        break;
      }
      case T.TLV_MT_SUPPORTED:
        while (tlen !== 0) {
          if (tlen !== 1) {
            const mtLength = this.mtid(tptr, '\n\t      ', tlen);
            if (mtLength === 0) trunc();
            tptr += mtLength;
            tlen -= mtLength;
          } else {
            this.emit('\n\t      invalid MT-ID');
            break;
          }
        }
        break;
      case T.TLV_RESTART_SIGNALING:
        if (tlen < 1) break;
        if (!this.fits(tptr, 1)) trunc();
        this.emit(`\n\t      Flags [${bitTokens(T.RESTART_FLAGS, this.u8(tptr), 'none')}]`);
        tptr += 1;
        tlen -= 1;
        if (tlen === 0) break;
        if (tlen < 2) break;
        if (!this.fits(tptr, 2)) trunc();
        this.emit(`, Remaining holding time ${this.u16(tptr)}s`);
        tptr += 2;
        tlen -= 2;
        if (tlen === T.SYSTEM_ID_LEN) {
          if (!this.fits(tptr, T.SYSTEM_ID_LEN)) trunc();
          this.emit(`, for ${this.id(tptr, T.SYSTEM_ID_LEN)}`);
        }
        break;
      case T.TLV_IDRP_INFO: {
        if (tlen < 1) break;
        const subtype = this.u8(tptr);
        this.emit(`\n\t      Inter-Domain Information Type: ${tokenOrFormat(T.IDRP_NAMES, subtype, (value) => `Unknown (0x${hex(value, 2)})`)}`);
        tptr++;
        tlen--;
        if (subtype === 2) {
          if (tlen < 2) return tlvTrunc();
          this.emit(`AS Number: ${this.u16(tptr)}`);
        } else if (!this.unknownData(tptr, tlen, '\n\t      ')) {
          return 'fail';
        }
        break;
      }
      case T.TLV_LSP_BUFFERSIZE:
        if (tlen < 2) break;
        this.emit(`\n\t      LSP Buffersize: ${this.u16(tptr)}`);
        break;
      case T.TLV_PART_DIS:
        while (tlen !== 0) {
          if (tlen < T.SYSTEM_ID_LEN) return tlvTrunc();
          if (!this.fits(tptr, T.SYSTEM_ID_LEN)) trunc();
          this.emit(`\n\t      ${this.id(tptr, T.SYSTEM_ID_LEN)}`);
          tptr += T.SYSTEM_ID_LEN;
          tlen -= T.SYSTEM_ID_LEN;
        }
        break;
      case T.TLV_PREFIX_NEIGH:
        if (tlen < METRIC_BLOCK) break;
        if (!this.fits(tptr, METRIC_BLOCK)) trunc();
        this.emit('\n\t      Metric Block');
        this.metricBlock(tptr);
        tptr += METRIC_BLOCK;
        tlen -= METRIC_BLOCK;
        while (tlen !== 0) {
          const prefixLength = this.u8(tptr);
          tptr++;
          tlen--;
          if (prefixLength < 2) {
            this.emit(`\n\t\tAddress: prefix length ${prefixLength} < 2`);
            break;
          }
          if (tlen < (prefixLength >> 1)) break;
          this.emit(`\n\t\tAddress: ${this.nsap(tptr, prefixLength >> 1)}/${prefixLength * 4}`);
          tptr += prefixLength >> 1;
          tlen -= prefixLength >> 1;
        }
        break;
      case T.TLV_IIH_SEQNR:
        if (tlen < 4) break;
        this.emit(`\n\t      Sequence number: ${this.u32(tptr)}`);
        break;
      case T.TLV_ROUTER_CAPABILITY:
        if (tlen < 5) {
          this.emit(` [object length ${tlen} < 5]`);
          this.printInvalid();
          break;
        }
        this.emit(`\n\t      Router-ID ${this.ipv4(tptr)}`);
        this.emit(`, Flags [${bitTokens(T.ROUTER_CAPABILITY_FLAGS, this.u8(tptr + 4), 'none')}]`);
        if (tlen > 5) this.routerCapSubtlv(tptr + 5, tlen - 5);
        break;
      case T.TLV_VENDOR_PRIVATE: {
        if (tlen < 3) break;
        const vendor = this.u24(tptr);
        this.emit(`\n\t      Vendor: ${ouiName(vendor) ?? 'Unknown'} (${vendor})`);
        tptr += 3;
        tlen -= 3;
        if (tlen !== 0 && !this.unknownData(tptr, tlen, '\n\t\t')) return 'fail';
        break;
      }
      default:
        if (this.verbose <= 1 && !this.unknownData(pptr, tlvLength, '\n\t\t')) return 'fail';
        break;
    }
    return 'next';
  }

}

export interface IsisResult {
  readonly text: string;
  readonly handled: boolean;
}

export function isisText(bytes: readonly number[], length: number, opt: IsisOptions): IsisResult {
  const printer = new IsisPrinter(bytes, opt);
  try {
    const handled = printer.print(length);
    return { text: printer.text, handled };
  } catch (error) {
    if (error instanceof Truncated) return { text: `${printer.text} [|${printer.protocol}]`, handled: true };
    throw error;
  }
}

const NLPID_NULLNS = 0x00;
const NLPID_CLNP = 0x81;
const NLPID_ESIS = 0x82;
const NLPID_ISIS = 0x83;
const NLPID_Q933 = 0x08;
const NLPID_IP = 0xcc;
const NLPID_IP6 = 0x8e;
const NLPID_PPP = 0xcf;

function runCatching(printer: IsisPrinter, run: () => boolean): boolean {
  try {
    return run();
  } catch (error) {
    if (error instanceof Truncated) {
      printer.text += ` [|${printer.protocol}]`;
      return true;
    }
    throw error;
  }
}

export function isoclnsText(bytes: readonly number[], length: number, opt: IsisOptions): string {
  const nlpid = bytes[0];
  if (nlpid === undefined) {
    signalLongjmp();
    return ' [|isoclns]';
  }
  const text = opt.linkLevel ? `OSI NLPID ${T.NLPID_NAMES[nlpid] ?? 'Unknown'} (0x${hex(nlpid, 2)}): ` : '';
  const unknownData = (): string => hexPrintLines(bytes.slice(0, Math.min(length, bytes.length)), '\n\t');
  switch (nlpid) {
    case NLPID_ISIS: {
      const result = isisText(bytes, length, opt);
      return `${text}${result.text}${result.handled ? '' : unknownData()}`;
    }
    case NLPID_NULLNS:
      return `${text}${opt.linkLevel ? '' : ', '}length: ${length}`;
    case NLPID_CLNP: {
      const printer = new IsisPrinter(bytes, opt);
      const run = (): boolean => printer.clnp(0, length);
      return `${text}${runCatching(printer, run) ? printer.text : `${printer.text}${unknownData()}`}`;
    }
    case NLPID_ESIS: {
      const printer = new IsisPrinter(bytes, opt);
      runCatching(printer, () => {
        printer.esis(0, length);
        return true;
      });
      return `${text}${printer.text}`;
    }
    case NLPID_Q933:
    case NLPID_IP:
    case NLPID_IP6:
    case NLPID_PPP: {
      const delegated = opt.delegate?.(nlpid, bytes.slice(1), length - 1) ?? null;
      if (delegated !== null) return `${text}${delegated}`;
      return `${text}${unknownNlpid(nlpid, length, opt, unknownData)}`;
    }
    default:
      return `${text}${unknownNlpid(nlpid, length, opt, unknownData)}`;
  }
}

function unknownNlpid(nlpid: number, length: number, opt: IsisOptions, unknownData: () => string): string {
  let text = opt.linkLevel ? '' : `OSI NLPID 0x${hex(nlpid, 2)} unknown`;
  text += `${opt.linkLevel ? '' : ', '}length: ${length}`;
  if (length > 1) text += unknownData();
  return text;
}

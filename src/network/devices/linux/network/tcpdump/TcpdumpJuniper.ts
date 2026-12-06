import { bitTokens, type BitToken } from './TcpdumpTokens';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

export interface JuniperContext {
  readonly verbose: number;
  readonly linkLevel: boolean;
  host(address: string): string;
  ether(bytes: readonly number[], length: number): string;
  chdlc(bytes: readonly number[], length: number): string;
  ppp(bytes: readonly number[], length: number): string;
  fr(bytes: readonly number[], length: number): string;
  mfr(bytes: readonly number[], length: number): string;
  ip(bytes: readonly number[], length: number): string;
  ip6(bytes: readonly number[], length: number): string;
  mpls(bytes: readonly number[], length: number): string;
  isoclns(bytes: readonly number[], length: number): string;
  llc(bytes: readonly number[], length: number): { text: string; handled: boolean };
  oam(bytes: readonly number[], length: number): string;
  ethertype(type: number, bytes: readonly number[], length: number): string | null;
}

export const JUNIPER_MLPPP = 130;
export const JUNIPER_MLFR = 131;
export const JUNIPER_ES = 132;
export const JUNIPER_GGSN = 133;
export const JUNIPER_MFR = 134;
export const JUNIPER_ATM2 = 135;
export const JUNIPER_SERVICES = 136;
export const JUNIPER_ATM1 = 137;
export const JUNIPER_MONITOR = 164;
export const JUNIPER_PPPOE = 167;
export const JUNIPER_PPPOE_ATM = 168;
export const JUNIPER_ETHER = 178;
export const JUNIPER_PPP = 179;
export const JUNIPER_FRELAY = 180;
export const JUNIPER_CHDLC = 181;

export const JUNIPER_LINK_TYPES: ReadonlySet<number> = new Set([
  JUNIPER_MLPPP, JUNIPER_MLFR, JUNIPER_ES, JUNIPER_GGSN, JUNIPER_MFR, JUNIPER_ATM2, JUNIPER_SERVICES, JUNIPER_ATM1,
  JUNIPER_MONITOR, JUNIPER_PPPOE, JUNIPER_PPPOE_ATM, JUNIPER_ETHER, JUNIPER_PPP, JUNIPER_FRELAY, JUNIPER_CHDLC,
]);

const BPF_PKT_IN = 0x1;
const BPF_NO_L2 = 0x2;
const BPF_EXT = 0x80;
const MGC_NUMBER = 0x4d4743;
const EXT_TLV_OVERHEAD = 2;
const LSQ_COOKIE_RE = 1 << 3;
const LSQ_COOKIE_DIR = 1 << 2;
const LSQ_L3_PROTO_MASK = 0x17 << 4;
const LSQ_L3_PROTO_IPV4 = 0;
const LSQ_L3_PROTO_IPV6 = 1 << 4;
const LSQ_L3_PROTO_MPLS = 2 << 4;
const LSQ_L3_PROTO_ISO = 3 << 4;
const AS_PIC_COOKIE_LEN = 8;
const LS_COOKIE_ID = 0x54;
const AS_COOKIE_ID = 0x47;
const ATM2_PKT_TYPE_MASK = 0x70;
const ATM2_GAP_COUNT_MASK = 0x3f;
const MFR_BE_MASK = 0xc0;
const PROTO_NULL = 1;
const PROTO_IPV4 = 2;
const PROTO_IPV6 = 6;
const PPP_OSI = 0x0023;
const PPP_ADDRESS_CONTROL = 0xff03;
const LLC_UI = 0x03;
const LLCSAP_ISONS = 0xfe;
const NLPID_Q933 = 0x08;
const NLPID_IP = 0xcc;
const NLPID_IP6 = 0x8e;

const FLAG_TOKENS: readonly BitToken[] = [[0x80, 'Ext'], [0x40, 'Filter'], [0x04, 'IIF'], [0x02, 'no-L2'], [0x01, 'In']];

const EXT_TLV_NAMES: Readonly<Record<number, string>> = {
  1: 'Device Interface Index', 2: 'Device Interface Name', 3: 'Device Media Type', 4: 'Logical Interface Index', 5: 'Logical Unit Number',
  6: 'Logical Interface Encapsulation', 7: 'TTP derived Device Media Type', 8: 'TTP derived Logical Interface Encapsulation',
};

const MEDIA_TYPES: Readonly<Record<number, string>> = {
  1: 'Ethernet', 2: 'FDDI', 3: 'Token-Ring', 4: 'PPP', 57: 'PPP-Subordinate', 5: 'Frame-Relay', 6: 'Cisco-HDLC', 7: 'SMDS-DXI', 8: 'ATM-PVC',
  9: 'PPP-CCC', 10: 'Frame-Relay-CCC', 48: 'Extended FR-CCC', 11: 'IP-over-IP', 12: 'GRE', 13: 'PIM-Encapsulator', 14: 'PIM-Decapsulator',
  15: 'Cisco-HDLC-CCC', 16: 'VLAN-CCC', 32: 'Extended-VLAN-CCC', 17: 'Multilink-PPP', 18: 'Multilink-FR', 39: 'Multilink-FR-UNI-NNI',
  19: 'Multilink', 40: 'LinkService', 20: 'LSI', 22: 'ATM-CCC-Cell-Relay', 23: 'IPSEC-over-IP', 24: 'GGSN', 27: 'PPP-TCC',
  28: 'Frame-Relay-TCC', 49: 'Extended FR-TCC', 29: 'Cisco-HDLC-TCC', 30: 'Ethernet-CCC', 31: 'VPN-Loopback-tunnel', 33: 'Ethernet-over-ATM',
  46: 'Ethernet-VPLS-over-ATM', 34: 'Monitor', 35: 'Ethernet-TCC', 36: 'VLAN-TCC', 37: 'Extended-VLAN-TCC', 38: 'Controller', 41: 'VPLS',
  42: 'VLAN-VPLS', 43: 'Extended-VLAN-VPLS', 44: 'Logical-tunnel', 45: 'General-Services', 56: 'PPPoE', 52: 'Flexible-Ethernet-Services',
  50: 'Flexible-FrameRelay', 53: 'Flow-collection', 60: 'PIC Peer', 59: 'Dynamic-Flow-Capture',
};

const ENCAPSULATIONS: Readonly<Record<number, string>> = {
  59: 'Aggregator', 9: 'CCC over ATM', 32: 'ATM CCC Cell Relay', 26: 'CISCO compatible NLPID', 56: 'Ethernet over ATM CCC', 41: 'Ethernet over ATM LLC',
  53: 'Ethernet VPLS over ATM LLC', 5: 'ATM LLC', 55: 'MLPPP over ATM LLC', 3: 'ATM NLPID', 61: 'PPPoE over ATM LLC', 8: 'PPP over FUNI',
  7: 'PPP over ATM LLC', 6: 'PPP over ATM VCMUX', 2: 'ATM SNAP', 43: 'ATM SNAP TCC', 35: 'ATM VCMUX TCC', 4: 'ATM VCMUX', 18: 'C-HDLC',
  25: 'C-HDLC CCC', 65: 'C-HDLC via dialer', 38: 'C-HDLC TCC', 58: 'Collector', 33: 'Crypto', 14: 'Ethernet', 39: 'Ethernet CCC',
  51: 'Extended VLAN VPLS', 62: 'PPPoE over Ethernet', 45: 'Ethernet TCC', 50: 'VLAN VPLS', 49: 'VPLS', 42: 'Extended VLAN CCC',
  47: 'Extended VLAN TCC', 13: 'FR CCC', 10: 'FR NLPID', 54: 'FR CCC', 12: 'FR PPP', 11: 'FR SNAP', 36: 'FR TCC', 34: 'GGSN', 22: 'GRE NULL',
  23: 'PPP over GRE', 20: 'IPIP', 60: 'LAPD', 30: 'LSI Null', 57: 'LT VLAN', 48: 'MFR', 29: 'MLFR', 28: 'MLPPP', 44: 'Monitor', 24: 'PIMd',
  21: 'PIM Null', 17: 'PPP', 63: 'PPPoE', 19: 'PPP CCC', 64: '', 37: 'PPP TCC', 52: 'General Services', 27: 'VLAN CCC', 46: 'VLAN TCC', 40: 'VT',
};

const IPSEC_TYPES: Readonly<Record<number, string>> = {
  1: 'ESP ENCR-AUTH', 2: 'ESP ENCR-AH AUTH', 3: 'ESP AUTH', 4: 'AH AUTH', 5: 'ESP ENCR',
};

const COOKIE_TABLE: ReadonlyMap<number, { length: number; name: string }> = new Map([
  [JUNIPER_ATM1, { length: 4, name: 'ATM1' }], [JUNIPER_ATM2, { length: 8, name: 'ATM2' }], [JUNIPER_MLPPP, { length: 2, name: 'MLPPP' }],
  [JUNIPER_MLFR, { length: 2, name: 'MLFR' }], [JUNIPER_MFR, { length: 4, name: 'MFR' }], [JUNIPER_PPPOE, { length: 0, name: 'PPPoE' }],
  [JUNIPER_PPPOE_ATM, { length: 0, name: 'PPPoE ATM' }], [JUNIPER_GGSN, { length: 8, name: 'GGSN' }], [JUNIPER_MONITOR, { length: 8, name: 'MONITOR' }],
  [JUNIPER_SERVICES, { length: 8, name: 'AS' }], [JUNIPER_ES, { length: 0, name: 'ES' }],
]);

const PROTOCOL_NAMES: Readonly<Record<number, string>> = { [PROTO_NULL]: 'Null', [PROTO_IPV4]: 'IPv4', [PROTO_IPV6]: 'IPv6' };

const PPP_HEURISTIC_PROTOCOLS: ReadonlySet<number> = new Set([
  0x0021, 0x0023, 0x0281, 0x0283, 0x8021, 0x8023, 0x8281, 0xc021, 0xc023, 0xc223, 0x003d, 0x0057, 0x8057,
]);

const PROTOCOL_NAME_BY_TYPE: Readonly<Record<number, string>> = {
  [JUNIPER_MLPPP]: 'juniper_mlppp', [JUNIPER_MLFR]: 'juniper_mlfr', [JUNIPER_ES]: 'juniper_es', [JUNIPER_GGSN]: 'juniper_ggsn',
  [JUNIPER_MFR]: 'juniper_mfr', [JUNIPER_ATM2]: 'juniper_atm2', [JUNIPER_SERVICES]: 'juniper_services', [JUNIPER_ATM1]: 'juniper_atm1',
  [JUNIPER_MONITOR]: 'juniper_monitor', [JUNIPER_PPPOE]: 'juniper_pppoe', [JUNIPER_PPPOE_ATM]: 'juniper_pppoe_atm', [JUNIPER_ETHER]: 'juniper_ether',
  [JUNIPER_PPP]: 'juniper_ppp', [JUNIPER_FRELAY]: 'juniper_frelay', [JUNIPER_CHDLC]: 'juniper_chdlc',
};

interface L2Info {
  length: number;
  caplen: number;
  pictype: number;
  direction: number;
  headerLength: number;
  cookieLength: number;
  cookieType: number;
  cookie: number[];
  bundle: number;
  proto: number;
  flags: number;
}

function hex(value: number, width: number): string {
  return (value >>> 0).toString(16).padStart(width, '0');
}

const ETHER_HEADER_BYTES = 14;
const ETHER_TYPE_OFFSET = 12;
const MAX_ETHERNET_LENGTH = 1500;
const LLC_HEADER_BYTES = 3;
const SNAP_HEADER_BYTES = 8;

class Printer {
  out = '';
  consumed = 0;
  protocol: string;
  private at = 0;

  constructor(private readonly bytes: readonly number[], private readonly originalLength: number, private readonly pictype: number, private readonly ctx: JuniperContext) {
    this.protocol = PROTOCOL_NAME_BY_TYPE[pictype];
  }

  private u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new LongjmpTruncated();
    return this.bytes[at];
  }

  private be(at: number, width: number): number {
    let value = 0;
    for (let i = 0; i < width; i++) value = value * 256 + this.u8(at + i);
    return value;
  }

  private check(at: number, length: number): void {
    if (at < 0 || at + length > this.bytes.length) throw new LongjmpTruncated();
  }

  private slice(at: number): readonly number[] {
    return this.bytes.slice(Math.max(0, at));
  }

  private readTlvValue(at: number, type: number, length: number): number {
    if (length < 1 || length > 4) return -1;
    if (type >= 128) return this.be(at, length);
    let value = 0;
    for (let i = length - 1; i >= 0; i--) value = value * 256 + this.u8(at + i);
    return value;
  }

  private ipHeuristic(at: number, length: number): boolean {
    const first = this.u8(at);
    if (first >= 0x45 && first <= 0x4f) {
      this.out += this.ctx.ip(this.slice(at), length);
      return true;
    }
    if (first >= 0x60 && first <= 0x6f) {
      this.out += this.ctx.ip6(this.slice(at), length);
      return true;
    }
    return false;
  }

  private etherHeaderBytes(at: number): number {
    const lengthOrType = this.be(at + ETHER_TYPE_OFFSET, 2);
    if (lengthOrType > MAX_ETHERNET_LENGTH || at + ETHER_HEADER_BYTES + LLC_HEADER_BYTES > this.bytes.length) return ETHER_HEADER_BYTES;
    const snap = this.u8(at + ETHER_HEADER_BYTES) === 0xaa && this.u8(at + ETHER_HEADER_BYTES + 1) === 0xaa;
    return ETHER_HEADER_BYTES + (snap ? SNAP_HEADER_BYTES : LLC_HEADER_BYTES);
  }

  private pppHeuristic(at: number, length: number): boolean {
    if (!PPP_HEURISTIC_PROTOCOLS.has(this.be(at, 2))) return false;
    this.out += this.ctx.ppp(this.slice(at), length);
    return true;
  }

  private parseHeader(): L2Info | null {
    const l2: L2Info = {
      length: this.originalLength >>> 0, caplen: this.bytes.length, pictype: this.pictype, direction: 0, headerLength: 0, cookieLength: 0,
      cookieType: 0, cookie: new Array<number>(8).fill(0), bundle: 0, proto: 0, flags: 0,
    };
    l2.flags = this.u8(3);
    l2.direction = l2.flags & BPF_PKT_IN;
    if (this.be(0, 3) !== MGC_NUMBER) {
      this.out += 'no magic-number found!';
      return null;
    }
    if (this.ctx.linkLevel) this.out += `${(l2.direction === 1 ? 'In' : 'Out').padStart(3)} `;

    let juniperLength = 4;
    if (this.ctx.verbose > 1) this.out += `\n\tJuniper PCAP Flags [${bitTokens(FLAG_TOKENS, l2.flags, 'none')}]`;

    if ((l2.flags & BPF_EXT) === BPF_EXT) {
      let pointer = juniperLength;
      let extensionLength = this.be(pointer, 2);
      juniperLength += 2;
      pointer += 2;
      juniperLength += extensionLength;
      if (this.ctx.verbose > 1) this.out += `, PCAP Extension(s) total length ${extensionLength}`;
      this.check(pointer, extensionLength);
      while (extensionLength > EXT_TLV_OVERHEAD) {
        const type = this.u8(pointer);
        pointer++;
        const length = this.u8(pointer);
        pointer++;
        if (type === 0 || length === 0) break;
        if (extensionLength < length + EXT_TLV_OVERHEAD) {
          this.out += ` [extension_length ${extensionLength} < ${length + EXT_TLV_OVERHEAD}]`;
          this.out += ' (invalid)';
          return null;
        }
        if (this.ctx.verbose > 1) this.out += `\n\t  ${EXT_TLV_NAMES[type] ?? 'Unknown'} Extension TLV #${type}, length ${length}, value `;
        const value = this.readTlvValue(pointer, type, length);
        if (value !== -1 && this.ctx.verbose > 1) {
          if (type === 3 || type === 7) this.out += `${MEDIA_TYPES[value] ?? 'Unknown'} (${value})`;
          else if (type === 6 || type === 8) this.out += `${ENCAPSULATIONS[value] ?? 'Unknown'} (${value})`;
          else if (type !== 2) this.out += `${value}`;
        }
        pointer += length;
        extensionLength -= length + EXT_TLV_OVERHEAD;
      }
      if (this.ctx.verbose > 1) this.out += '\n\t-----original packet-----\n\t';
    }

    if ((l2.flags & BPF_NO_L2) === BPF_NO_L2) {
      if (this.ctx.linkLevel) this.out += 'no-L2-hdr, ';
      this.check(juniperLength + 4, 1);
      if (!this.ipHeuristic(juniperLength + 4, (l2.length - (juniperLength + 4)) >>> 0)) this.out += 'no IP-hdr found!';
      this.consumed = juniperLength + 4;
      return null;
    }
    l2.headerLength = juniperLength;
    let p = l2.headerLength;
    l2.length = (l2.length - l2.headerLength) >>> 0;
    l2.caplen = (l2.caplen - l2.headerLength) >>> 0;

    const cookie = COOKIE_TABLE.get(l2.pictype);
    if (cookie !== undefined) {
      l2.cookieLength += cookie.length;
      const id = this.u8(p);
      if (id === LS_COOKIE_ID) {
        l2.cookieType = LS_COOKIE_ID;
        l2.cookieLength += 2;
      } else if (id === AS_COOKIE_ID) {
        l2.cookieType = AS_COOKIE_ID;
        l2.cookieLength = 8;
      } else {
        l2.bundle = l2.cookie[0];
      }
      if (l2.pictype === JUNIPER_MFR && (this.u8(p) & MFR_BE_MASK) === MFR_BE_MASK) l2.cookieLength = 0;
      l2.headerLength += l2.cookieLength;
      l2.length = (l2.length - l2.cookieLength) >>> 0;
      l2.caplen = (l2.caplen - l2.cookieLength) >>> 0;
      if (this.ctx.linkLevel) this.out += `${cookie.name}-PIC, cookie-len ${l2.cookieLength}`;
      if (l2.cookieLength > 8) {
        this.out += ' (invalid)';
        this.consumed = l2.headerLength;
        return null;
      }
      if (l2.cookieLength > 0) {
        this.check(p, l2.cookieLength);
        if (this.ctx.linkLevel) this.out += ', cookie 0x';
        for (let i = 0; i < l2.cookieLength; i++) {
          l2.cookie[i] = this.u8(p + i);
          if (this.ctx.linkLevel) this.out += hex(l2.cookie[i], 2);
        }
      }
      if (this.ctx.linkLevel) this.out += ': ';
      l2.proto = this.be(p + l2.cookieLength, 2);
    }
    p += l2.cookieLength;

    const bundleOf = (): number => (((l2.cookie[6] << 8) | l2.cookie[7]) >> 3) & 0xfff;
    const lsqProto = (): number => l2.cookie[5] & LSQ_L3_PROTO_MASK;
    switch (l2.pictype) {
      case JUNIPER_MLPPP:
        if (l2.cookieType === LS_COOKIE_ID) {
          l2.bundle = l2.cookie[1];
        } else if (l2.cookieType === AS_COOKIE_ID) {
          l2.bundle = bundleOf();
          l2.proto = lsqProto();
        } else {
          l2.bundle = l2.cookie[0];
        }
        break;
      case JUNIPER_MLFR:
        if (l2.cookieType === LS_COOKIE_ID) {
          l2.bundle = l2.cookie[1];
          l2.proto = this.be(p, 2);
          l2.headerLength += 2;
          l2.length = (l2.length - 2) >>> 0;
          l2.caplen = (l2.caplen - 2) >>> 0;
        } else if (l2.cookieType === AS_COOKIE_ID) {
          l2.bundle = bundleOf();
          l2.proto = lsqProto();
        } else {
          l2.bundle = l2.cookie[0];
          l2.headerLength += 2;
          l2.length = (l2.length - 2) >>> 0;
          l2.caplen = (l2.caplen - 2) >>> 0;
        }
        break;
      case JUNIPER_MFR:
        if (l2.cookieType === LS_COOKIE_ID) {
          l2.bundle = l2.cookie[1];
          l2.proto = this.be(p, 2);
          l2.headerLength += 2;
          l2.length = (l2.length - 2) >>> 0;
          l2.caplen = (l2.caplen - 2) >>> 0;
        } else if (l2.cookieType === AS_COOKIE_ID) {
          l2.bundle = bundleOf();
          l2.proto = lsqProto();
        } else {
          l2.bundle = l2.cookie[0];
        }
        break;
      case JUNIPER_ATM2:
        this.check(p, 4);
        if ((l2.cookie[7] & ATM2_PKT_TYPE_MASK) !== 0) {
          const controlWord = this.be(p, 4);
          if (controlWord === 0 || controlWord === 0x08000000 || controlWord === 0x08380000) l2.headerLength += 4;
          if (this.ctx.linkLevel) this.out += `control-word 0x${hex(controlWord, 8)} `;
        }
        break;
      default:
        break;
    }
    if (this.ctx.linkLevel) this.out += `hlen ${l2.headerLength}, proto 0x${hex(l2.proto, 4)}, `;
    return l2;
  }

  print(): void {
    const l2 = this.parseHeader();
    if (l2 === null) return;
    this.at = l2.headerLength;
    this.consumed = l2.headerLength;
    const rest = (): readonly number[] => this.slice(this.at);
    switch (this.pictype) {
      case JUNIPER_GGSN: this.ggsn(l2); break;
      case JUNIPER_ES: this.es(l2); break;
      case JUNIPER_MONITOR:
        this.check(this.at, 8);
        if (this.ctx.linkLevel) this.out += `service-id ${this.be(this.at + 4, 4)}, iif ${this.be(this.at + 2, 2)}, pkt-type ${this.u8(this.at)}: `;
        this.ipHeuristic(this.at, l2.length);
        break;
      case JUNIPER_SERVICES:
        this.check(this.at, 8);
        if (this.ctx.linkLevel) this.out += `service-id ${this.u8(this.at)} flags 0x${hex(this.u8(this.at + 1), 2)} service-set-id 0x${hex(this.be(this.at + 2, 2), 4)} iif ${this.be(this.at + 5, 3)}: `;
        this.ipHeuristic(this.at, l2.length);
        break;
      case JUNIPER_PPPOE:
        this.out += this.ctx.ether(rest(), l2.length);
        break;
      case JUNIPER_ETHER:
        this.out += this.ctx.ether(rest(), l2.length);
        this.consumed += this.etherHeaderBytes(this.at);
        break;
      case JUNIPER_PPP: this.out += this.ctx.ppp(rest(), l2.length); break;
      case JUNIPER_FRELAY: this.out += this.ctx.fr(rest(), l2.length); break;
      case JUNIPER_CHDLC: this.out += this.ctx.chdlc(rest(), l2.length); break;
      case JUNIPER_PPPOE_ATM: {
        const type = this.be(this.at, 2);
        const printed = this.ctx.ethertype(type, this.slice(this.at + 2), (l2.length - 2) >>> 0);
        if (printed === null) this.out += `unknown ethertype 0x${hex(type, 4)}`;
        else this.out += printed;
        break;
      }
      case JUNIPER_MLPPP: this.mlppp(l2); break;
      case JUNIPER_MFR: this.mfr(l2); break;
      case JUNIPER_MLFR: this.mlfr(l2); break;
      case JUNIPER_ATM1: this.atm1(l2); break;
      case JUNIPER_ATM2: this.atm2(l2); break;
    }
  }

  private ggsn(l2: L2Info): void {
    const proto = l2.cookie[2];
    if (this.ctx.linkLevel) this.out += `proto ${PROTOCOL_NAMES[proto] ?? 'Unknown'} (${proto}), vlan ${(l2.cookie[4] << 8) | l2.cookie[5]}: `;
    switch (proto) {
      case PROTO_IPV4: this.out += this.ctx.ip(this.slice(this.at), l2.length); break;
      case PROTO_IPV6: this.out += this.ctx.ip6(this.slice(this.at), l2.length); break;
      default:
        if (!this.ctx.linkLevel) this.out += `unknown GGSN proto (${proto})`;
    }
  }

  private es(l2: L2Info): void {
    this.check(this.at, 16);
    const type = this.u8(this.at + 3);
    let rewrite: number;
    let bundle: boolean;
    switch (type) {
      case 1:
      case 2:
        rewrite = 0;
        bundle = true;
        break;
      case 3:
      case 4:
      case 5:
        rewrite = 16;
        bundle = false;
        break;
      default:
        this.out += `ES Invalid type ${type}, length ${l2.length}`;
        return;
    }
    l2.length = (l2.length - rewrite) >>> 0;
    const at = this.at + rewrite;
    if (this.ctx.linkLevel) {
      const index = this.be(this.at, 2);
      const ttl = this.u8(this.at + 2);
      const name = IPSEC_TYPES[type] ?? 'Unknown';
      if (!bundle) {
        const address = (from: number): string => `${this.u8(from)}.${this.u8(from + 1)}.${this.u8(from + 2)}.${this.u8(from + 3)}`;
        this.out += `ES SA, index ${index}, ttl ${ttl} type ${name} (${type}), spi ${this.be(this.at + 4, 4)}, Tunnel ${this.ctx.host(address(this.at + 8))} > ${this.ctx.host(address(this.at + 12))}, length ${l2.length}\n`;
      } else {
        this.out += `ES SA, index ${index}, ttl ${ttl} type ${name} (${type}), length ${l2.length}\n`;
      }
    }
    this.out += this.ctx.ip(this.slice(at), l2.length);
  }

  private lsqNetwork(l2: L2Info): boolean {
    switch (l2.proto) {
      case LSQ_L3_PROTO_IPV4: this.out += this.ctx.ip(this.slice(this.at), l2.length); return true;
      case LSQ_L3_PROTO_IPV6: this.out += this.ctx.ip6(this.slice(this.at), l2.length); return true;
      case LSQ_L3_PROTO_MPLS: this.out += this.ctx.mpls(this.slice(this.at), l2.length); return true;
      case LSQ_L3_PROTO_ISO: this.out += this.ctx.isoclns(this.slice(this.at), l2.length); return true;
      default: return false;
    }
  }

  private mlppp(l2: L2Info): void {
    const cookieWord = (l2.cookie[0] << 8) | l2.cookie[1];
    if (this.ctx.linkLevel && cookieWord !== PPP_OSI && cookieWord !== PPP_ADDRESS_CONTROL) this.out += `Bundle-ID ${l2.bundle}: `;
    switch (l2.proto) {
      case LSQ_L3_PROTO_IPV4:
        if (l2.cookie[4] === (LSQ_COOKIE_RE | LSQ_COOKIE_DIR)) this.out += this.ctx.ppp(this.slice(this.at), l2.length);
        else this.out += this.ctx.ip(this.slice(this.at), l2.length);
        return;
      case LSQ_L3_PROTO_IPV6: this.out += this.ctx.ip6(this.slice(this.at), l2.length); return;
      case LSQ_L3_PROTO_MPLS: this.out += this.ctx.mpls(this.slice(this.at), l2.length); return;
      case LSQ_L3_PROTO_ISO: this.out += this.ctx.isoclns(this.slice(this.at), l2.length); return;
    }
    if (cookieWord === PPP_OSI) this.out += this.ctx.ppp(this.slice(this.at - 2), (l2.length + 2) >>> 0);
    else this.out += this.ctx.ppp(this.slice(this.at), l2.length);
  }

  private cookieWord32(l2: L2Info): number {
    return ((l2.cookie[0] << 24) | (l2.cookie[1] << 16) | (l2.cookie[2] << 8) | l2.cookie[3]) >>> 0;
  }

  private mfr(l2: L2Info): void {
    if (l2.cookieLength === 0) {
      this.out += this.ctx.mfr(this.slice(this.at), l2.length);
      return;
    }
    if (l2.cookieLength === AS_PIC_COOKIE_LEN) {
      this.lsqNetwork(l2);
      return;
    }
    if (this.ctx.linkLevel && this.cookieWord32(l2) !== 1) this.out += `Bundle-ID ${l2.bundle}, `;
    switch (l2.proto) {
      case (LLCSAP_ISONS << 8) | LLCSAP_ISONS:
        this.check(this.at, 1);
        this.out += this.ctx.isoclns(this.slice(this.at + 1), (l2.length - 1) >>> 0);
        break;
      case (LLC_UI << 8) | NLPID_Q933:
      case (LLC_UI << 8) | NLPID_IP:
      case (LLC_UI << 8) | NLPID_IP6:
        this.out += this.ctx.isoclns(this.slice(this.at - 1), (l2.length + 1) >>> 0);
        break;
      default:
        this.out += `unknown protocol 0x${hex(l2.proto, 4)}, length ${l2.length}`;
    }
  }

  private mlfr(l2: L2Info): void {
    if (this.ctx.linkLevel && this.cookieWord32(l2) !== 1) this.out += `Bundle-ID ${l2.bundle}, `;
    switch (l2.proto) {
      case LLC_UI:
      case LLC_UI << 8:
        this.out += this.ctx.isoclns(this.slice(this.at), l2.length);
        break;
      case (LLC_UI << 8) | NLPID_Q933:
      case (LLC_UI << 8) | NLPID_IP:
      case (LLC_UI << 8) | NLPID_IP6:
        this.out += this.ctx.isoclns(this.slice(this.at - 1), (l2.length + 1) >>> 0);
        break;
      default:
        this.out += `unknown protocol 0x${hex(l2.proto, 4)}, length ${l2.length}`;
    }
  }

  private encapsulation(l2: L2Info): boolean {
    const word = this.be(this.at, 3);
    if (word === 0xfefe03 || word === 0xaaaa03) {
      const printed = this.ctx.llc(this.slice(this.at), l2.length);
      this.out += printed.text;
      if (printed.handled) return true;
    }
    return false;
  }

  private atm1(l2: L2Info): void {
    if (l2.cookie[0] === 0x80) {
      this.out += this.ctx.oam(this.slice(this.at), l2.length);
      return;
    }
    if (this.encapsulation(l2)) return;
    if (this.u8(this.at) === 0x03) {
      this.check(this.at, 1);
      this.out += this.ctx.isoclns(this.slice(this.at + 1), (l2.length - 1) >>> 0);
      return;
    }
    this.ipHeuristic(this.at, l2.length);
  }

  private atm2(l2: L2Info): void {
    if ((l2.cookie[7] & ATM2_PKT_TYPE_MASK) !== 0) {
      this.out += this.ctx.oam(this.slice(this.at), l2.length);
      return;
    }
    if (this.encapsulation(l2)) return;
    if (l2.direction !== BPF_PKT_IN && (this.cookieWord32(l2) & ATM2_GAP_COUNT_MASK) !== 0) {
      this.out += this.ctx.ether(this.slice(this.at), l2.length);
      return;
    }
    if (this.u8(this.at) === 0x03) {
      this.check(this.at, 1);
      this.out += this.ctx.isoclns(this.slice(this.at + 1), (l2.length - 1) >>> 0);
      return;
    }
    if (this.pppHeuristic(this.at, l2.length)) return;
    this.ipHeuristic(this.at, l2.length);
  }
}

export function juniperIf(pictype: number, bytes: readonly number[], originalLength: number, ctx: JuniperContext): { text: string; consumed: number } {
  const printer = new Printer(bytes, originalLength, pictype, ctx);
  try {
    printer.print();
    return { text: printer.out, consumed: printer.consumed };
  } catch (error) {
    if (error instanceof Truncated) return { text: `${printer.out} [|${printer.protocol}]`, consumed: 0 };
    throw error;
  }
}

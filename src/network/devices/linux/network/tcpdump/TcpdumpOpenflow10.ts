import { hexAndAsciiLines, printableByte } from './TcpdumpHex';
import { ouiName } from './TcpdumpOui';
import { bitTokens, type BitToken } from './TcpdumpTokens';
import * as T from './TcpdumpOpenflowTables';
import { LongjmpTruncated } from './TcpdumpTruncated';

export class OfTruncated extends LongjmpTruncated {}

export const OF_HEADER_BYTES = 8;
export const ONF_EXPERIMENTERS: Readonly<Record<number, string>> = {
  0x4f4e4600: 'ONF Extensions', 0xff000001: 'Budapest University of Technology and Economics', 0xff000002: 'NoviFlow',
  0xff000003: 'L3+ Extensions, Vendor Neutral', 0xff000004: 'L4-L7 Extensions', 0xff000005: 'Wireless and Mobility Extensions',
  0xff000006: 'Forwarding Abstractions Extensions', 0xff000007: 'Optical Transport Extensions', 0xff000008: 'Network Benchmarking Lab, NCTU',
  0xff000009: 'Mobile Packet Core Extensions', 0xff00000a: 'MPLS-TP OpenFlow Extensions for SPTN',
};

export interface OfContext {
  readonly verbose: number;
  readonly host: (address: string) => string;
  readonly ether: (mac: string) => string;
  readonly frame: (bytes: readonly number[], length: number, verbose: number) => string;
}

export type OfDecoder = (printer: OfPrinter, cp: number, len: number) => void;

export interface OfMessageInfo {
  readonly name: string;
  readonly decoder: OfDecoder | null;
  readonly requirement: 'none' | 'fixed' | 'minimum';
  readonly value: number;
}

type Table = readonly BitToken[];

const OUI_BSN = 0x5c16c7;
const ETHERTYPE_IP = 0x0800;
const ETHERTYPE_ARP = 0x0806;
const ETHERTYPE_8021Q = 0x8100;
const IPPROTO_ICMP = 1;

const OFPPC_U = ~(0x01 | 0x02 | 0x04 | 0x08 | 0x10 | 0x20 | 0x40) >>> 0;
const OFPPS_LINK_DOWN = 1;
const OFPPS_STP_MASK = 3 << 8;
const OFPPS_U = ~(OFPPS_LINK_DOWN | OFPPS_STP_MASK) >>> 0;
const OFPPF_U = ~0xfff >>> 0;
const OFPFW_ALL = 0x3fffff;
const OFPFW_U = ~OFPFW_ALL >>> 0;
const OFPFW_IN_PORT = 1 << 0;
const OFPFW_DL_VLAN = 1 << 1;
const OFPFW_DL_SRC = 1 << 2;
const OFPFW_DL_DST = 1 << 3;
const OFPFW_DL_TYPE = 1 << 4;
const OFPFW_NW_PROTO = 1 << 5;
const OFPFW_TP_SRC = 1 << 6;
const OFPFW_TP_DST = 1 << 7;
const OFPFW_NW_SRC_SHIFT = 8;
const OFPFW_NW_DST_SHIFT = 14;
const OFPFW_NW_MASK = 0x3f;
const OFPFW_DL_VLAN_PCP = 1 << 20;
const OFPFW_NW_TOS = 1 << 21;
const OFPAT_U = ~0x0fff >>> 0;
const OFPCAP_U = ~(0x01 | 0x02 | 0x04 | 0x08 | 0x20 | 0x40 | 0x80) >>> 0;
const OFPFF_U = ~0x07 >>> 0;
const OFPSF_REPLY_U = ~0x0001 >>> 0;

const OFPP_CONTROLLER = 0xfffd;
const OFP_VLAN_NONE = 0xffff;

const OFPAT_OUTPUT = 0x0000;
const OFPAT_SET_VLAN_VID = 0x0001;
const OFPAT_SET_VLAN_PCP = 0x0002;
const OFPAT_STRIP_VLAN = 0x0003;
const OFPAT_SET_DL_SRC = 0x0004;
const OFPAT_SET_DL_DST = 0x0005;
const OFPAT_SET_NW_SRC = 0x0006;
const OFPAT_SET_NW_DST = 0x0007;
const OFPAT_SET_NW_TOS = 0x0008;
const OFPAT_SET_TP_SRC = 0x0009;
const OFPAT_SET_TP_DST = 0x000a;
const OFPAT_ENQUEUE = 0x000b;
const OFPAT_VENDOR = 0xffff;

const OFPFC_ADD = 0;
const OFPFC_MODIFY = 1;
const OFPFC_MODIFY_STRICT = 2;
const OFPFC_DELETE = 3;
const OFPFC_DELETE_STRICT = 4;

const OFPST_DESC = 0;
const OFPST_FLOW = 1;
const OFPST_AGGREGATE = 2;
const OFPST_TABLE = 3;
const OFPST_PORT = 4;
const OFPST_QUEUE = 5;
const OFPST_VENDOR = 0xffff;

const OFPQT_NONE = 0;
const OFPQT_MIN_RATE = 1;

const BSN_SET_IP_MASK = 0;
const BSN_GET_IP_MASK_REQUEST = 1;
const BSN_GET_IP_MASK_REPLY = 2;
const BSN_SET_MIRRORING = 3;
const BSN_GET_MIRRORING_REQUEST = 4;
const BSN_GET_MIRRORING_REPLY = 5;
const BSN_SHELL_COMMAND = 6;
const BSN_SHELL_OUTPUT = 7;
const BSN_SHELL_STATUS = 8;
const BSN_GET_INTERFACES_REQUEST = 9;
const BSN_GET_L2_TABLE_REQUEST = 13;
const BSN_VIRTUAL_PORT_REMOVE_REQUEST = 17;
const BSN_BW_ENABLE_GET_REQUEST = 19;
const BSN_BW_CLEAR_DATA_REQUEST = 21;
const BSN_HYBRID_GET_REQUEST = 27;
const BSN_ACTION_MIRROR = 1;

const PHY_PORT_BYTES = 48;
const ACTION_MINIMUM = 8;
const MATCH_BYTES = 40;
const DESC_STATS_REPLY_BYTES = 1056;
const FLOW_STATS_REQUEST_BYTES = 44;
const FLOW_STATS_REPLY_MINIMUM = 88;
const AGGREGATE_STATS_REPLY_BYTES = 24;
const TABLE_STATS_REPLY_BYTES = 64;
const PORT_STATS_REQUEST_BYTES = 8;
const PORT_STATS_REPLY_BYTES = 104;
const QUEUE_PROP_MINIMUM = 8;
const QUEUE_PROP_MIN_RATE_BYTES = 16;
const PACKET_QUEUE_MINIMUM = 8;
const QUEUE_STATS_REQUEST_BYTES = 8;
const QUEUE_STATS_REPLY_BYTES = 32;
const MAX_TABLE_NAME_BYTES = 32;
const MAX_PORT_NAME_BYTES = 16;
const DESC_STRING_BYTES = 256;
const SERIAL_NUMBER_BYTES = 32;

export function hex(value: number | bigint, width: number): string {
  return value.toString(16).padStart(width, '0');
}

export function table(entries: readonly (readonly [number, string])[]): ReadonlyMap<number, string> {
  return new Map(entries);
}

const NAMES = {
  port: table(T.OFPP_STR), stp: table(T.OFPPS_STP_STR), queueProperty: table(T.OFPQT_STR), action: table(T.OFPAT_STR), config: table(T.OFP_CONFIG_STR),
  flowCommand: table(T.OFPFC_STR), bufferId: table(T.BUFFERID_STR), statsType: table(T.OFPST_STR), tableId: table(T.TABLEID_STR), queueId: table(T.OFPQ_STR),
  packetInReason: table(T.OFPR_STR), flowRemovedReason: table(T.OFPRR_STR), portReason: table(T.OFPPR_STR), errorType: table(T.OFPET_STR),
  bsnSubtype: table(T.BSN_SUBTYPE_STR), bsnActionSubtype: table(T.BSN_ACTION_SUBTYPE_STR), bsnCopyStage: table(T.BSN_MIRROR_COPY_STAGE_STR), bsnOnOff: table(T.BSN_ONOFF_STR),
};

const ERROR_CODES: Readonly<Record<number, ReadonlyMap<number, string>>> = {
  0: table(T.OFPHFC_STR), 1: table(T.OFPBRC_STR), 2: table(T.OFPBAC_STR), 3: table(T.OFPFMFC_STR), 4: table(T.OFPPMFC_STR), 5: table(T.OFPQOFC_STR),
};

export function tok(names: ReadonlyMap<number, string>, value: number, fallback: (value: number) => string): string {
  return names.get(value) ?? fallback(value);
}

export const decimal = (value: number): string => String(value);
export const invalidHex4 = (value: number): string => `invalid (0x${hex(value, 4)})`;
const invalidHex2 = (value: number): string => `invalid (0x${hex(value, 2)})`;
export const hex8 = (value: number): string => `0x${hex(value, 8)}`;

function vlanText(vid: number): string {
  if (vid === OFP_VLAN_NONE) return 'NONE';
  return `${vid}${vid > 0 && vid < 0x0fff ? '' : ' (bogus)'}`;
}

function pcpText(pcp: number): string {
  return `${pcp}${pcp <= 7 ? '' : ' (bogus)'}`;
}

function tciText(tci: number): string {
  return `vlan ${tci & 0xfff}, p ${tci >> 13}${tci & 0x1000 ? ', DEI' : ''}`;
}

export class OfPrinter {
  out = '';

  constructor(readonly bytes: readonly number[], readonly context: OfContext) {}

  u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new OfTruncated();
    return this.bytes[at];
  }

  u16(at: number): number {
    return (this.u8(at) << 8) | this.u8(at + 1);
  }

  u32(at: number): number {
    return ((this.u8(at) << 24) | (this.u8(at + 1) << 16) | (this.u8(at + 2) << 8) | this.u8(at + 3)) >>> 0;
  }

  u64(at: number): bigint {
    return (BigInt(this.u32(at)) << 32n) | BigInt(this.u32(at + 4));
  }

  need(at: number, count: number): void {
    if (count > 0 && at + count > this.bytes.length) throw new OfTruncated();
  }

  emit(text: string): void {
    this.out += text;
  }

  ip(at: number): string {
    this.need(at, 4);
    return this.context.host(this.bytes.slice(at, at + 4).join('.'));
  }

  mac(at: number): string {
    this.need(at, 6);
    return this.context.ether([0, 1, 2, 3, 4, 5].map((i) => hex(this.bytes[at + i], 2)).join(':'));
  }

  quotedJnp(prefix: string, at: number, count: number): void {
    this.emit(`${prefix}'`);
    for (let i = 0; i < count; i++) {
      const byte = this.u8(at + i);
      if (byte === 0) break;
      this.emit(printableByte(byte));
    }
    this.emit("'");
  }

  quotedPrintn(prefix: string, at: number, count: number): void {
    this.emit(`${prefix}'`);
    for (let i = 0; i < count; i++) this.emit(printableByte(this.u8(at + i)));
    this.emit("'");
  }

  bitmap(tokens: Table, value: number, unassigned: number): void {
    if ((value & ~unassigned) >>> 0) this.emit(` (${bitTokens(tokens, value, '')})`);
    if ((value & unassigned) >>> 0) this.emit(' (bogus)');
  }

  invalidThenCheck(cp: number, len: number): void {
    this.emit(' (invalid)');
    this.need(cp, len);
  }

  data(cp: number, len: number): void {
    if (len === 0) return;
    this.emit(`\n\t data (${len} octets)`);
    if (this.context.verbose >= 2) {
      const available = Math.max(0, this.bytes.length - cp);
      this.emit(hexAndAsciiLines(this.bytes.slice(cp, cp + Math.min(len, available)), '\n\t  '));
      if (len > available) throw new OfTruncated();
    } else {
      this.need(cp, len);
    }
  }

  vendorName(vendor: number): string {
    if ((vendor & 0xff000000) === 0) return ouiName(vendor) ?? 'unknown';
    return ONF_EXPERIMENTERS[vendor] ?? 'unknown';
  }

  message(cp: number, len: number, info: OfMessageInfo | null): void {
    if (info === null) {
      this.need(cp, len);
      return;
    }
    if ((info.requirement === 'fixed' && len !== info.value) || (info.requirement === 'minimum' && len < info.value)) {
      this.invalidThenCheck(cp, len);
      return;
    }
    if (!this.context.verbose || info.decoder === null) {
      this.need(cp, len);
      return;
    }
    info.decoder(this, cp, len);
  }
}

function bsnMessage(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  let len = length;
  const fwd = (n: number): void => {
    cp += n;
    len -= n;
  };
  if (len < 4) return p.invalidThenCheck(cp, len);
  const subtype = p.u32(cp);
  fwd(4);
  p.emit(`\n\t subtype ${tok(NAMES.bsnSubtype, subtype, (v) => `unknown (0x${hex(v, 8)})`)}`);
  switch (subtype) {
    case BSN_GET_IP_MASK_REQUEST:
      if (len !== 8) return p.invalidThenCheck(cp, len);
      p.emit(`, index ${p.u8(cp)}`);
      fwd(1);
      p.need(cp, 7);
      return;
    case BSN_SET_IP_MASK:
    case BSN_GET_IP_MASK_REPLY:
      if (len !== 8) return p.invalidThenCheck(cp, len);
      p.emit(`, index ${p.u8(cp)}`);
      fwd(1);
      fwd(3);
      p.emit(`, mask ${p.ip(cp)}`);
      return;
    case BSN_SET_MIRRORING:
    case BSN_GET_MIRRORING_REQUEST:
    case BSN_GET_MIRRORING_REPLY:
      if (len !== 4) return p.invalidThenCheck(cp, len);
      p.emit(`, report_mirror_ports ${tok(NAMES.bsnOnOff, p.u8(cp), (v) => `bogus (${v})`)}`);
      fwd(1);
      p.need(cp, 3);
      return;
    case BSN_GET_INTERFACES_REQUEST:
    case BSN_GET_L2_TABLE_REQUEST:
    case BSN_BW_ENABLE_GET_REQUEST:
    case BSN_BW_CLEAR_DATA_REQUEST:
    case BSN_HYBRID_GET_REQUEST:
      if (len) return p.invalidThenCheck(cp, len);
      return;
    case BSN_VIRTUAL_PORT_REMOVE_REQUEST:
      if (len !== 4) return p.invalidThenCheck(cp, len);
      p.emit(`, vport_no ${p.u32(cp)}`);
      return;
    case BSN_SHELL_COMMAND:
      if (len < 4) return p.invalidThenCheck(cp, len);
      p.emit(`, service ${p.u32(cp)}`);
      fwd(4);
      p.quotedPrintn(', data ', cp, len);
      return;
    case BSN_SHELL_OUTPUT:
      p.quotedPrintn(', data ', cp, len);
      return;
    case BSN_SHELL_STATUS:
      if (len !== 4) return p.invalidThenCheck(cp, len);
      p.emit(`, status ${hex8(p.u32(cp))}`);
      return;
    default:
      p.need(cp, len);
  }
}

function bsnActions(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  let len = length;
  const fwd = (n: number): void => {
    cp += n;
    len -= n;
  };
  if (len < 4) return p.invalidThenCheck(cp, len);
  const subtype = p.u32(cp);
  fwd(4);
  p.emit(`\n\t  subtype ${tok(NAMES.bsnActionSubtype, subtype, (v) => `unknown (0x${hex(v, 8)})`)}`);
  if (subtype !== BSN_ACTION_MIRROR) {
    p.need(cp, len);
    return;
  }
  if (len !== 12) return p.invalidThenCheck(cp, len);
  p.emit(`, dest_port ${p.u32(cp)}`);
  fwd(4);
  const vlanTag = p.u32(cp);
  fwd(4);
  const tpid = vlanTag >>> 16;
  if (tpid === 0) p.emit(', vlan_tag none');
  else if (tpid === ETHERTYPE_8021Q) p.emit(`, vlan_tag 802.1Q (${tciText(vlanTag & 0xffff)})`);
  else p.emit(`, vlan_tag unknown (0x${hex(tpid, 4)})`);
  p.emit(`, copy_stage ${tok(NAMES.bsnCopyStage, p.u8(cp), (v) => `unknown (${v})`)}`);
  fwd(1);
  p.need(cp, 3);
}

function vendorAction(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  let len = length;
  if (len < 4) return p.invalidThenCheck(cp, len);
  const vendor = p.u32(cp);
  cp += 4;
  len -= 4;
  p.emit(`, vendor ${hex8(vendor)} (${p.vendorName(vendor)})`);
  if (vendor === OUI_BSN) bsnActions(p, cp, len);
  else p.data(cp, len);
}

function vendorMessage(p: OfPrinter, start: number, length: number): void {
  const vendor = p.u32(start);
  p.emit(`, vendor ${hex8(vendor)} (${p.vendorName(vendor)})`);
  if (vendor === OUI_BSN) bsnMessage(p, start + 4, length - 4);
  else p.data(start + 4, length - 4);
}

function vendorData(p: OfPrinter, start: number, length: number): void {
  if (length < 4) return p.invalidThenCheck(start, length);
  const vendor = p.u32(start);
  p.emit(`, vendor ${hex8(vendor)} (${p.vendorName(vendor)})`);
  p.data(start + 4, length - 4);
}

function packetData(p: OfPrinter, cp: number, len: number): void {
  if (len === 0) return;
  p.emit(`\n\t data (${len} octets)`);
  if (p.context.verbose < 3) {
    p.need(cp, len);
    return;
  }
  p.emit(', frame decoding below\n');
  const available = Math.max(0, p.bytes.length - cp);
  p.emit(p.context.frame(p.bytes.slice(cp, cp + Math.min(len, available)), len, p.context.verbose - 3));
}

function physicalPort(p: OfPrinter, start: number): void {
  let cp = start;
  p.emit(`\n\t  port_no ${tok(NAMES.port, p.u16(cp), decimal)}`);
  cp += 2;
  p.emit(`, hw_addr ${p.mac(cp)}`);
  cp += 6;
  p.quotedJnp(', name ', cp, MAX_PORT_NAME_BYTES);
  cp += MAX_PORT_NAME_BYTES;
  if (p.context.verbose < 2) {
    p.need(cp, 24);
    return;
  }
  p.emit(`\n\t   config ${hex8(p.u32(cp))}`);
  p.bitmap(T.OFPPC_BM, p.u32(cp), OFPPC_U);
  cp += 4;
  const state = p.u32(cp);
  p.emit(`\n\t   state ${hex8(state)} (${tok(NAMES.stp, (state & OFPPS_STP_MASK) >>> 0, () => '')}${state & OFPPS_LINK_DOWN ? ', LINK_DOWN' : ''})${(state & OFPPS_U) >>> 0 ? ' (bogus)' : ''}`);
  cp += 4;
  for (const name of ['curr', 'advertised', 'supported', 'peer']) {
    p.emit(`\n\t   ${name} ${hex8(p.u32(cp))}`);
    p.bitmap(T.OFPPF_BM, p.u32(cp), OFPPF_U);
    cp += 4;
  }
}

function queueProperties(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  let len = length;
  const fwd = (n: number): void => {
    cp += n;
    len -= n;
  };
  const checkedFwd = (n: number): void => {
    p.need(cp, n);
    fwd(n);
  };
  while (len) {
    let boguslen = false;
    let skip = false;
    if (len < QUEUE_PROP_MINIMUM) return p.invalidThenCheck(cp, len);
    const property = p.u16(cp);
    fwd(2);
    p.emit(`\n\t   property ${tok(NAMES.queueProperty, property, (v) => `invalid (0x${hex(v, 4)})`)}`);
    const plen = p.u16(cp);
    fwd(2);
    p.emit(`, len ${plen}`);
    if (plen < QUEUE_PROP_MINIMUM || plen > len + 4) return p.invalidThenCheck(cp, len);
    checkedFwd(4);
    if (property === OFPQT_NONE) boguslen = plen !== QUEUE_PROP_MINIMUM;
    else if (property === OFPQT_MIN_RATE) boguslen = plen !== QUEUE_PROP_MIN_RATE_BYTES;
    else skip = true;
    if (boguslen) {
      p.emit(' (bogus)');
      skip = true;
    }
    if (skip) {
      checkedFwd(plen - QUEUE_PROP_MINIMUM);
      continue;
    }
    if (property === OFPQT_MIN_RATE) {
      const rate = p.u16(cp);
      fwd(2);
      if (rate > 1000) p.emit(', rate disabled');
      else p.emit(`, rate ${Math.floor(rate / 10)}.${rate % 10}%`);
      checkedFwd(6);
    }
  }
}

function queues(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  let len = length;
  const fwd = (n: number): void => {
    cp += n;
    len -= n;
  };
  while (len) {
    if (len < PACKET_QUEUE_MINIMUM) return p.invalidThenCheck(cp, len);
    p.emit(`\n\t  queue_id ${p.u32(cp)}`);
    fwd(4);
    const descriptionLength = p.u16(cp);
    fwd(2);
    p.emit(`, len ${descriptionLength}`);
    if (descriptionLength < PACKET_QUEUE_MINIMUM || descriptionLength > len + 6) return p.invalidThenCheck(cp, len);
    p.need(cp, 2);
    fwd(2);
    if (p.context.verbose >= 2) queueProperties(p, cp, descriptionLength - PACKET_QUEUE_MINIMUM);
    else p.need(cp, descriptionLength - PACKET_QUEUE_MINIMUM);
    fwd(descriptionLength - PACKET_QUEUE_MINIMUM);
  }
}

function match(p: OfPrinter, prefix: string, start: number): void {
  let cp = start;
  const wildcards = p.u32(cp);
  if ((wildcards & OFPFW_U) >>> 0) p.emit(`${prefix}wildcards ${hex8(wildcards)} (bogus)`);
  cp += 4;
  if (!(wildcards & OFPFW_IN_PORT)) p.emit(`${prefix}match in_port ${tok(NAMES.port, p.u16(cp), decimal)}`);
  cp += 2;
  if (!(wildcards & OFPFW_DL_SRC)) p.emit(`${prefix}match dl_src ${p.mac(cp)}`);
  cp += 6;
  if (!(wildcards & OFPFW_DL_DST)) p.emit(`${prefix}match dl_dst ${p.mac(cp)}`);
  cp += 6;
  if (!(wildcards & OFPFW_DL_VLAN)) p.emit(`${prefix}match dl_vlan ${vlanText(p.u16(cp))}`);
  cp += 2;
  if (!(wildcards & OFPFW_DL_VLAN_PCP)) p.emit(`${prefix}match dl_vlan_pcp ${pcpText(p.u8(cp))}`);
  cp += 1;
  cp += 1;
  const dlType = p.u16(cp);
  cp += 2;
  if (!(wildcards & OFPFW_DL_TYPE)) p.emit(`${prefix}match dl_type 0x${hex(dlType, 4)}`);
  if (!(wildcards & OFPFW_NW_TOS)) p.emit(`${prefix}match nw_tos 0x${hex(p.u8(cp), 2)}`);
  cp += 1;
  const nwProto = p.u8(cp);
  cp += 1;
  if (!(wildcards & OFPFW_NW_PROTO)) {
    const field = !(wildcards & OFPFW_DL_TYPE) && dlType === ETHERTYPE_ARP ? 'arp_opcode' : 'nw_proto';
    p.emit(`${prefix}match ${field} ${nwProto}`);
  }
  cp += 2;
  let nwBits = (wildcards >>> OFPFW_NW_SRC_SHIFT) & OFPFW_NW_MASK;
  if (nwBits < 32) p.emit(`${prefix}match nw_src ${p.ip(cp)}/${32 - nwBits}`);
  cp += 4;
  nwBits = (wildcards >>> OFPFW_NW_DST_SHIFT) & OFPFW_NW_MASK;
  if (nwBits < 32) p.emit(`${prefix}match nw_dst ${p.ip(cp)}/${32 - nwBits}`);
  cp += 4;
  const icmp = !(wildcards & OFPFW_DL_TYPE) && dlType === ETHERTYPE_IP && !(wildcards & OFPFW_NW_PROTO) && nwProto === IPPROTO_ICMP;
  if (!(wildcards & OFPFW_TP_SRC)) p.emit(`${prefix}match ${icmp ? 'icmp_type' : 'tp_src'} ${p.u16(cp)}`);
  cp += 2;
  if (!(wildcards & OFPFW_TP_DST)) p.emit(`${prefix}match ${icmp ? 'icmp_code' : 'tp_dst'} ${p.u16(cp)}`);
  else p.need(cp, 2);
}

function actions(p: OfPrinter, prefix: string, start: number, length: number): void {
  let cp = start;
  let len = length;
  const fwd = (n: number): void => {
    cp += n;
    len -= n;
  };
  const checkedFwd = (n: number): void => {
    p.need(cp, n);
    fwd(n);
  };
  while (len) {
    let boguslen = false;
    let skip = false;
    if (len < ACTION_MINIMUM) return p.invalidThenCheck(cp, len);
    const type = p.u16(cp);
    fwd(2);
    p.emit(`${prefix}action type ${tok(NAMES.action, type, (v) => `invalid (0x${hex(v, 4)})`)}`);
    const alen = p.u16(cp);
    fwd(2);
    p.emit(`, len ${alen}`);
    if (alen < ACTION_MINIMUM || alen > len + 4) return p.invalidThenCheck(cp, len);
    switch (type) {
      case OFPAT_OUTPUT: case OFPAT_SET_VLAN_VID: case OFPAT_SET_VLAN_PCP: case OFPAT_STRIP_VLAN: case OFPAT_SET_NW_SRC: case OFPAT_SET_NW_DST:
      case OFPAT_SET_NW_TOS: case OFPAT_SET_TP_SRC: case OFPAT_SET_TP_DST:
        boguslen = alen !== 8;
        break;
      case OFPAT_SET_DL_SRC: case OFPAT_SET_DL_DST: case OFPAT_ENQUEUE:
        boguslen = alen !== 16;
        break;
      case OFPAT_VENDOR:
        boguslen = alen % 8 !== 0;
        break;
      default:
        skip = true;
    }
    if (boguslen) {
      p.emit(' (bogus)');
      skip = true;
    }
    if (skip) {
      checkedFwd(alen - 4);
      continue;
    }
    switch (type) {
      case OFPAT_OUTPUT: {
        const port = p.u16(cp);
        fwd(2);
        p.emit(`, port ${tok(NAMES.port, port, decimal)}`);
        if (port === OFPP_CONTROLLER) p.emit(`, max_len ${p.u16(cp)}`);
        else p.need(cp, 2);
        fwd(2);
        break;
      }
      case OFPAT_SET_VLAN_VID:
        p.emit(`, vlan_vid ${vlanText(p.u16(cp))}`);
        fwd(2);
        checkedFwd(2);
        break;
      case OFPAT_SET_VLAN_PCP:
        p.emit(`, vlan_pcp ${pcpText(p.u8(cp))}`);
        fwd(1);
        checkedFwd(3);
        break;
      case OFPAT_SET_DL_SRC:
      case OFPAT_SET_DL_DST:
        p.emit(`, dl_addr ${p.mac(cp)}`);
        fwd(6);
        checkedFwd(6);
        break;
      case OFPAT_SET_NW_SRC:
      case OFPAT_SET_NW_DST:
        p.emit(`, nw_addr ${p.ip(cp)}`);
        fwd(4);
        break;
      case OFPAT_SET_NW_TOS:
        p.emit(`, nw_tos 0x${hex(p.u8(cp), 2)}`);
        fwd(1);
        checkedFwd(3);
        break;
      case OFPAT_SET_TP_SRC:
      case OFPAT_SET_TP_DST:
        p.emit(`, tp_port ${p.u16(cp)}`);
        fwd(2);
        checkedFwd(2);
        break;
      case OFPAT_ENQUEUE:
        p.emit(`, port ${tok(NAMES.port, p.u16(cp), decimal)}`);
        fwd(2);
        fwd(6);
        p.emit(`, queue_id ${tok(NAMES.queueId, p.u32(cp), decimal)}`);
        fwd(4);
        break;
      case OFPAT_VENDOR:
        vendorAction(p, cp, alen - 4);
        fwd(alen - 4);
        break;
      default:
        break;
    }
    if (type === OFPAT_STRIP_VLAN) checkedFwd(4);
  }
}

function featuresReply(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  let len = length;
  const fwd = (n: number): void => {
    cp += n;
    len -= n;
  };
  p.emit(`\n\t dpid 0x${hex(p.u64(cp), 16)}`);
  fwd(8);
  p.emit(`, n_buffers ${p.u32(cp)}`);
  fwd(4);
  p.emit(`, n_tables ${p.u8(cp)}`);
  fwd(1);
  fwd(3);
  p.emit(`\n\t capabilities ${hex8(p.u32(cp))}`);
  p.bitmap(T.OFP_CAPABILITIES_BM, p.u32(cp), OFPCAP_U);
  fwd(4);
  p.emit(`\n\t actions ${hex8(p.u32(cp))}`);
  p.bitmap(T.OFPAT_BM, p.u32(cp), OFPAT_U);
  fwd(4);
  while (len) {
    if (len < PHY_PORT_BYTES) return p.invalidThenCheck(cp, len);
    physicalPort(p, cp);
    fwd(PHY_PORT_BYTES);
  }
}

function switchConfig(p: OfPrinter, cp: number): void {
  p.emit(`\n\t flags ${tok(NAMES.config, p.u16(cp), invalidHex4)}`);
  p.emit(`, miss_send_len ${p.u16(cp + 2)}`);
}

function flowMod(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  let len = length;
  const fwd = (n: number): void => {
    cp += n;
    len -= n;
  };
  match(p, '\n\t ', cp);
  fwd(MATCH_BYTES);
  p.emit(`\n\t cookie 0x${hex(p.u64(cp), 16)}`);
  fwd(8);
  const command = p.u16(cp);
  p.emit(`, command ${tok(NAMES.flowCommand, command, invalidHex4)}`);
  fwd(2);
  if (p.u16(cp)) p.emit(`, idle_timeout ${p.u16(cp)}`);
  fwd(2);
  if (p.u16(cp)) p.emit(`, hard_timeout ${p.u16(cp)}`);
  fwd(2);
  if (p.u16(cp)) p.emit(`, priority ${p.u16(cp)}`);
  fwd(2);
  if (command === OFPFC_ADD || command === OFPFC_MODIFY || command === OFPFC_MODIFY_STRICT) p.emit(`, buffer_id ${tok(NAMES.bufferId, p.u32(cp), (v) => hex8(v))}`);
  fwd(4);
  if (command === OFPFC_DELETE || command === OFPFC_DELETE_STRICT) p.emit(`, out_port ${tok(NAMES.port, p.u16(cp), decimal)}`);
  fwd(2);
  p.emit(`, flags 0x${hex(p.u16(cp), 4)}`);
  p.bitmap(T.OFPFF_BM, p.u16(cp), OFPFF_U);
  fwd(2);
  actions(p, '\n\t ', cp, len);
}

function portMod(p: OfPrinter, start: number): void {
  let cp = start;
  p.emit(`\n\t port_no ${tok(NAMES.port, p.u16(cp), decimal)}`);
  cp += 2;
  p.emit(`, hw_addr ${p.mac(cp)}`);
  cp += 6;
  p.emit(`\n\t config ${hex8(p.u32(cp))}`);
  p.bitmap(T.OFPPC_BM, p.u32(cp), OFPPC_U);
  cp += 4;
  p.emit(`\n\t mask ${hex8(p.u32(cp))}`);
  p.bitmap(T.OFPPC_BM, p.u32(cp), OFPPC_U);
  cp += 4;
  p.emit(`\n\t advertise ${hex8(p.u32(cp))}`);
  p.bitmap(T.OFPPF_BM, p.u32(cp), OFPPF_U);
  cp += 4;
  p.need(cp, 4);
}

function queueGetConfigRequest(p: OfPrinter, cp: number): void {
  p.emit(`\n\t port ${tok(NAMES.port, p.u16(cp), decimal)}`);
  p.need(cp + 2, 2);
}

function queueGetConfigReply(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  let len = length;
  p.emit(`\n\t port ${tok(NAMES.port, p.u16(cp), decimal)}`);
  cp += 2;
  len -= 2;
  p.need(cp, 6);
  cp += 6;
  len -= 6;
  queues(p, cp, len);
}

function statsRequest(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  let len = length;
  const fwd = (n: number): void => {
    cp += n;
    len -= n;
  };
  const type = p.u16(cp);
  fwd(2);
  p.emit(`\n\t type ${tok(NAMES.statsType, type, invalidHex4)}`);
  p.emit(`, flags 0x${hex(p.u16(cp), 4)}`);
  if (p.u16(cp)) p.emit(' (bogus)');
  fwd(2);
  switch (type) {
    case OFPST_DESC:
    case OFPST_TABLE:
      if (len) p.invalidThenCheck(cp, len);
      return;
    case OFPST_FLOW:
    case OFPST_AGGREGATE:
      if (len !== FLOW_STATS_REQUEST_BYTES) return p.invalidThenCheck(cp, len);
      match(p, '\n\t ', cp);
      fwd(MATCH_BYTES);
      p.emit(`\n\t table_id ${tok(NAMES.tableId, p.u8(cp), decimal)}`);
      fwd(1);
      fwd(1);
      p.emit(`, out_port ${tok(NAMES.port, p.u16(cp), decimal)}`);
      return;
    case OFPST_PORT:
      if (len !== PORT_STATS_REQUEST_BYTES) return p.invalidThenCheck(cp, len);
      p.emit(`\n\t port_no ${tok(NAMES.port, p.u16(cp), decimal)}`);
      fwd(2);
      p.need(cp, 6);
      return;
    case OFPST_QUEUE:
      if (len !== QUEUE_STATS_REQUEST_BYTES) return p.invalidThenCheck(cp, len);
      p.emit(`\n\t port_no ${tok(NAMES.port, p.u16(cp), decimal)}`);
      fwd(2);
      fwd(2);
      p.emit(`, queue_id ${tok(NAMES.queueId, p.u32(cp), decimal)}`);
      return;
    case OFPST_VENDOR:
      vendorData(p, cp, len);
      return;
    default:
  }
}

function descStatsReply(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  if (length !== DESC_STATS_REPLY_BYTES) return p.invalidThenCheck(cp, length);
  for (const [label, size] of [['mfr_desc', DESC_STRING_BYTES], ['hw_desc', DESC_STRING_BYTES], ['sw_desc', DESC_STRING_BYTES], ['serial_num', SERIAL_NUMBER_BYTES], ['dp_desc', DESC_STRING_BYTES]] as const) {
    p.quotedJnp(`\n\t  ${label} `, cp, size);
    cp += size;
  }
}

function flowStatsReply(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  let len = length;
  const fwd = (n: number): void => {
    cp += n;
    len -= n;
  };
  while (len) {
    if (len < FLOW_STATS_REPLY_MINIMUM) return p.invalidThenCheck(cp, len);
    const entryLength = p.u16(cp);
    p.emit(`\n\t length ${entryLength}`);
    if (entryLength < FLOW_STATS_REPLY_MINIMUM || entryLength > len) return p.invalidThenCheck(cp, len);
    fwd(2);
    p.emit(`, table_id ${tok(NAMES.tableId, p.u8(cp), decimal)}`);
    fwd(1);
    fwd(1);
    match(p, '\n\t  ', cp);
    fwd(MATCH_BYTES);
    p.emit(`\n\t  duration_sec ${p.u32(cp)}`);
    fwd(4);
    p.emit(`, duration_nsec ${p.u32(cp)}`);
    fwd(4);
    p.emit(`, priority ${p.u16(cp)}`);
    fwd(2);
    p.emit(`, idle_timeout ${p.u16(cp)}`);
    fwd(2);
    p.emit(`, hard_timeout ${p.u16(cp)}`);
    fwd(2);
    fwd(6);
    p.emit(`, cookie 0x${hex(p.u64(cp), 16)}`);
    fwd(8);
    p.emit(`, packet_count ${p.u64(cp)}`);
    fwd(8);
    p.emit(`, byte_count ${p.u64(cp)}`);
    fwd(8);
    actions(p, '\n\t  ', cp, entryLength - FLOW_STATS_REPLY_MINIMUM);
    fwd(entryLength - FLOW_STATS_REPLY_MINIMUM);
  }
}

function aggregateStatsReply(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  if (length !== AGGREGATE_STATS_REPLY_BYTES) return p.invalidThenCheck(cp, length);
  p.emit(`\n\t packet_count ${p.u64(cp)}`);
  cp += 8;
  p.emit(`, byte_count ${p.u64(cp)}`);
  cp += 8;
  p.emit(`, flow_count ${p.u32(cp)}`);
  cp += 4;
  p.need(cp, 4);
}

function tableStatsReply(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  let len = length;
  const fwd = (n: number): void => {
    cp += n;
    len -= n;
  };
  while (len) {
    if (len < TABLE_STATS_REPLY_BYTES) return p.invalidThenCheck(cp, len);
    p.emit(`\n\t table_id ${tok(NAMES.tableId, p.u8(cp), decimal)}`);
    fwd(1);
    fwd(3);
    p.quotedJnp(', name ', cp, MAX_TABLE_NAME_BYTES);
    fwd(MAX_TABLE_NAME_BYTES);
    p.emit(`\n\t  wildcards ${hex8(p.u32(cp))}`);
    p.bitmap(T.OFPFW_BM, p.u32(cp), OFPFW_U);
    fwd(4);
    p.emit(`\n\t  max_entries ${p.u32(cp)}`);
    fwd(4);
    p.emit(`, active_count ${p.u32(cp)}`);
    fwd(4);
    p.emit(`, lookup_count ${p.u64(cp)}`);
    fwd(8);
    p.emit(`, matched_count ${p.u64(cp)}`);
    fwd(8);
  }
}

const PORT_COUNTERS = ['rx_packets', 'tx_packets', 'rx_bytes', 'tx_bytes', 'rx_dropped', 'tx_dropped', 'rx_errors', 'tx_errors', 'rx_frame_err', 'rx_over_err', 'rx_crc_err', 'collisions'];

function portStatsReply(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  let len = length;
  const fwd = (n: number): void => {
    cp += n;
    len -= n;
  };
  while (len) {
    if (len < PORT_STATS_REPLY_BYTES) return p.invalidThenCheck(cp, len);
    p.emit(`\n\t  port_no ${tok(NAMES.port, p.u16(cp), decimal)}`);
    fwd(2);
    if (p.context.verbose < 2) {
      p.need(cp, PORT_STATS_REPLY_BYTES - 2);
      fwd(PORT_STATS_REPLY_BYTES - 2);
      continue;
    }
    fwd(6);
    for (const counter of PORT_COUNTERS) {
      p.emit(`, ${counter} ${p.u64(cp)}`);
      fwd(8);
    }
  }
}

function queueStatsReply(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  let len = length;
  const fwd = (n: number): void => {
    cp += n;
    len -= n;
  };
  while (len) {
    if (len < QUEUE_STATS_REPLY_BYTES) return p.invalidThenCheck(cp, len);
    p.emit(`\n\t  port_no ${tok(NAMES.port, p.u16(cp), decimal)}`);
    fwd(2);
    fwd(2);
    p.emit(`, queue_id ${p.u32(cp)}`);
    fwd(4);
    p.emit(`, tx_bytes ${p.u64(cp)}`);
    fwd(8);
    p.emit(`, tx_packets ${p.u64(cp)}`);
    fwd(8);
    p.emit(`, tx_errors ${p.u64(cp)}`);
    fwd(8);
  }
}

function statsReply(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  let len = length;
  const type = p.u16(cp);
  p.emit(`\n\t type ${tok(NAMES.statsType, type, invalidHex4)}`);
  cp += 2;
  len -= 2;
  p.emit(`, flags 0x${hex(p.u16(cp), 4)}`);
  p.bitmap(T.OFPSF_REPLY_BM, p.u16(cp), OFPSF_REPLY_U);
  cp += 2;
  len -= 2;
  if (p.context.verbose > 0) {
    const decoder: OfDecoder | null = type === OFPST_DESC ? descStatsReply : type === OFPST_FLOW ? flowStatsReply : type === OFPST_AGGREGATE ? aggregateStatsReply
      : type === OFPST_TABLE ? tableStatsReply : type === OFPST_PORT ? portStatsReply : type === OFPST_QUEUE ? queueStatsReply : type === OFPST_VENDOR ? vendorData : null;
    if (decoder !== null) {
      decoder(p, cp, len);
      return;
    }
  }
  p.need(cp, len);
}

function packetOut(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  let len = length;
  const fwd = (n: number): void => {
    cp += n;
    len -= n;
  };
  p.emit(`\n\t buffer_id 0x${hex(p.u32(cp), 8)}`);
  fwd(4);
  p.emit(`, in_port ${tok(NAMES.port, p.u16(cp), decimal)}`);
  fwd(2);
  const actionsLength = p.u16(cp);
  fwd(2);
  if (actionsLength > len) return p.invalidThenCheck(cp, len);
  actions(p, '\n\t ', cp, actionsLength);
  fwd(actionsLength);
  packetData(p, cp, len);
}

function packetIn(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  let len = length;
  const fwd = (n: number): void => {
    cp += n;
    len -= n;
  };
  p.emit(`\n\t buffer_id ${tok(NAMES.bufferId, p.u32(cp), hex8)}`);
  fwd(4);
  p.emit(`, total_len ${p.u16(cp)}`);
  fwd(2);
  p.emit(`, in_port ${tok(NAMES.port, p.u16(cp), decimal)}`);
  fwd(2);
  p.emit(`, reason ${tok(NAMES.packetInReason, p.u8(cp), invalidHex2)}`);
  fwd(1);
  p.need(cp, 1);
  fwd(1);
  packetData(p, cp, len);
}

function flowRemoved(p: OfPrinter, start: number): void {
  let cp = start;
  match(p, '\n\t ', cp);
  cp += MATCH_BYTES;
  p.emit(`\n\t cookie 0x${hex(p.u64(cp), 16)}`);
  cp += 8;
  if (p.u16(cp)) p.emit(`, priority ${p.u16(cp)}`);
  cp += 2;
  p.emit(`, reason ${tok(NAMES.flowRemovedReason, p.u8(cp), (v) => `unknown (0x${hex(v, 2)})`)}`);
  cp += 2;
  p.emit(`, duration_sec ${p.u32(cp)}`);
  cp += 4;
  p.emit(`, duration_nsec ${p.u32(cp)}`);
  cp += 4;
  if (p.u16(cp)) p.emit(`, idle_timeout ${p.u16(cp)}`);
  cp += 4;
  p.emit(`, packet_count ${p.u64(cp)}`);
  cp += 8;
  p.emit(`, byte_count ${p.u64(cp)}`);
}

function portStatus(p: OfPrinter, start: number): void {
  p.emit(`\n\t reason ${tok(NAMES.portReason, p.u8(start), invalidHex2)}`);
  physicalPort(p, start + 8);
}

function error(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  let len = length;
  const type = p.u16(cp);
  cp += 2;
  len -= 2;
  p.emit(`\n\t type ${tok(NAMES.errorType, type, invalidHex4)}`);
  const code = p.u16(cp);
  cp += 2;
  len -= 2;
  const codes = ERROR_CODES[type];
  if (codes !== undefined) p.emit(`, code ${tok(codes, code, invalidHex4)}`);
  else p.emit(`, code ${invalidHex4(code)}`);
  p.data(cp, len);
}

const dataDecoder: OfDecoder = (p, cp, len) => p.data(cp, len);

const MESSAGES: readonly OfMessageInfo[] = [
  { name: 'HELLO', decoder: dataDecoder, requirement: 'minimum', value: 0 },
  { name: 'ERROR', decoder: error, requirement: 'minimum', value: 12 - OF_HEADER_BYTES },
  { name: 'ECHO_REQUEST', decoder: dataDecoder, requirement: 'minimum', value: 0 },
  { name: 'ECHO_REPLY', decoder: dataDecoder, requirement: 'minimum', value: 0 },
  { name: 'VENDOR', decoder: vendorMessage, requirement: 'minimum', value: 12 - OF_HEADER_BYTES },
  { name: 'FEATURES_REQUEST', decoder: null, requirement: 'fixed', value: 0 },
  { name: 'FEATURES_REPLY', decoder: featuresReply, requirement: 'minimum', value: 32 - OF_HEADER_BYTES },
  { name: 'GET_CONFIG_REQUEST', decoder: null, requirement: 'fixed', value: 0 },
  { name: 'GET_CONFIG_REPLY', decoder: (p, cp) => switchConfig(p, cp), requirement: 'fixed', value: 12 - OF_HEADER_BYTES },
  { name: 'SET_CONFIG', decoder: (p, cp) => switchConfig(p, cp), requirement: 'fixed', value: 12 - OF_HEADER_BYTES },
  { name: 'PACKET_IN', decoder: packetIn, requirement: 'minimum', value: 20 - OF_HEADER_BYTES - 2 },
  { name: 'FLOW_REMOVED', decoder: (p, cp) => flowRemoved(p, cp), requirement: 'fixed', value: 88 - OF_HEADER_BYTES },
  { name: 'PORT_STATUS', decoder: (p, cp) => portStatus(p, cp), requirement: 'fixed', value: 64 - OF_HEADER_BYTES },
  { name: 'PACKET_OUT', decoder: packetOut, requirement: 'minimum', value: 16 - OF_HEADER_BYTES },
  { name: 'FLOW_MOD', decoder: flowMod, requirement: 'minimum', value: 72 - OF_HEADER_BYTES },
  { name: 'PORT_MOD', decoder: (p, cp) => portMod(p, cp), requirement: 'fixed', value: 32 - OF_HEADER_BYTES },
  { name: 'STATS_REQUEST', decoder: statsRequest, requirement: 'minimum', value: 12 - OF_HEADER_BYTES },
  { name: 'STATS_REPLY', decoder: statsReply, requirement: 'minimum', value: 12 - OF_HEADER_BYTES },
  { name: 'BARRIER_REQUEST', decoder: null, requirement: 'fixed', value: 0 },
  { name: 'BARRIER_REPLY', decoder: null, requirement: 'fixed', value: 0 },
  { name: 'QUEUE_GET_CONFIG_REQUEST', decoder: (p, cp) => queueGetConfigRequest(p, cp), requirement: 'fixed', value: 12 - OF_HEADER_BYTES },
  { name: 'QUEUE_GET_CONFIG_REPLY', decoder: queueGetConfigReply, requirement: 'minimum', value: 16 - OF_HEADER_BYTES },
];

export function of10MessageInfo(type: number): OfMessageInfo | null {
  return MESSAGES[type] ?? null;
}

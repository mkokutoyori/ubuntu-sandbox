import { formatGeneral } from '@/bash/runtime/Printf';
import { hexPrintLines, printableByte } from './TcpdumpHex';
import { bitTokens, ETHERTYPE_NAMES, ipv6Text, type BitToken } from './TcpdumpTokens';

export const RSVP_PROTOCOL = 46;

const VERSION = 1;
const COMMON_HEADER_BYTES = 8;
const OBJECT_HEADER_BYTES = 4;
const TRUNCATED = ' [|rsvp]';
const INVALID = ' (invalid)';

const MSG_BUNDLE = 12;
const MESSAGE_TYPES: Readonly<Record<number, string>> = {
  1: 'Path', 2: 'Resv', 3: 'PathErr', 4: 'ResvErr', 5: 'PathTear', 6: 'ResvTear', 7: 'ResvConf', 12: 'Bundle',
  13: 'Acknowledgement', 14: 'Hello (Old)', 15: 'Refresh', 20: 'Hello',
};
const OBJECT_MESSAGES = new Set([1, 2, 3, 4, 5, 6, 7, 14, 20, 13, 15]);

const HEADER_FLAGS: readonly BitToken[] = [[0x01, 'Refresh reduction capable']];
const CAPABILITY_FLAGS: readonly BitToken[] = [[0x0004, 'RecoveryPath Transmit Enabled'], [0x0002, 'RecoveryPath Desired'], [0x0001, 'RecoveryPath Srefresh Capable']];
const INTEGRITY_FLAGS: readonly BitToken[] = [[0x80, 'Handshake']];
const RRO_FLAGS: readonly BitToken[] = [[0x01, 'Local protection available'], [0x02, 'Local protection in use'], [0x04, 'Bandwidth protection'], [0x08, 'Node protection']];
const RRO_LABEL_FLAGS: readonly BitToken[] = [[0x01, 'Global']];
const SESSION_ATTRIBUTE_FLAGS: readonly BitToken[] = [
  [0x01, 'Local Protection'], [0x02, 'Label Recording'], [0x04, 'SE Style'], [0x08, 'Bandwidth protection'], [0x10, 'Node protection'],
];
const ADMIN_STATUS_FLAGS: readonly BitToken[] = [[0x80000000, 'Reflect'], [0x00000004, 'Testing'], [0x00000002, 'Admin-down'], [0x00000001, 'Delete-in-progress']];
const CAPABILITY_FLAGS_MASK = 0x7;

const OBJ = {
  SESSION: 1, RSVP_HOP: 3, INTEGRITY: 4, TIME_VALUES: 5, ERROR_SPEC: 6, SCOPE: 7, STYLE: 8, FLOWSPEC: 9, FILTERSPEC: 10, SENDER_TEMPLATE: 11,
  SENDER_TSPEC: 12, ADSPEC: 13, POLICY_DATA: 14, CONFIRM: 15, LABEL: 16, LABEL_REQ: 19, ERO: 20, RRO: 21, HELLO: 22, MESSAGE_ID: 23,
  MESSAGE_ID_ACK: 24, MESSAGE_ID_LIST: 25, RECOVERY_LABEL: 34, UPSTREAM_LABEL: 35, LABEL_SET: 36, PROTECTION: 37, S2L: 50, DETOUR: 63,
  CLASSTYPE: 66, CLASSTYPE_OLD: 125, SUGGESTED_LABEL: 129, ACCEPT_LABEL_SET: 130, RESTART_CAPABILITY: 131, CAPABILITY: 134, NOTIFY_REQ: 195,
  ADMIN_STATUS: 196, PROPERTIES: 204, FASTREROUTE: 205, SESSION_ATTRIBUTE: 207, GENERALIZED_UNI: 229, CALL_ID: 230, CALL_OPS: 236,
} as const;

const OBJECT_NAMES: Readonly<Record<number, string>> = {
  1: 'Session', 3: 'RSVP Hop', 4: 'Integrity', 5: 'Time Values', 6: 'Error Spec', 7: 'Scope', 8: 'Style', 9: 'Flowspec', 10: 'FilterSpec',
  11: 'Sender Template', 12: 'Sender TSpec', 13: 'Adspec', 14: 'Policy Data', 15: 'Confirm', 16: 'Label', 19: 'Label Request', 20: 'ERO',
  21: 'RRO', 22: 'Hello', 23: 'Message ID', 24: 'Message ID Ack', 25: 'Message ID List', 34: 'Recovery Label', 35: 'Upstream Label',
  36: 'Label Set', 130: 'Acceptable Label Set', 63: 'Detour', 66: 'Class Type', 125: 'Class Type (old)', 129: 'Suggested Label',
  204: 'Properties', 205: 'Fast Re-Route', 207: 'Session Attribute', 229: 'Generalized UNI', 230: 'Call-ID', 236: 'Call Capability',
  131: 'Restart Capability', 134: 'Capability', 195: 'Notify Request', 37: 'Protection', 196: 'Administrative Status', 50: 'Sub-LSP to LSP',
};

const CLASS_TYPES: ReadonlyArray<readonly [number, number, string]> = [
  [OBJ.RSVP_HOP, 1, 'IPv4'], [OBJ.RSVP_HOP, 2, 'IPv6'], [OBJ.RSVP_HOP, 3, 'IPv4 plus opt. TLVs'], [OBJ.RSVP_HOP, 4, 'IPv6 plus opt. TLVs'],
  [OBJ.NOTIFY_REQ, 1, 'IPv4'], [OBJ.NOTIFY_REQ, 2, 'IPv6'], [OBJ.CONFIRM, 1, 'IPv4'], [OBJ.CONFIRM, 2, 'IPv6'], [OBJ.TIME_VALUES, 1, '1'],
  [OBJ.FLOWSPEC, 1, 'obsolete'], [OBJ.FLOWSPEC, 2, 'IntServ'], [OBJ.SENDER_TSPEC, 2, 'IntServ'], [OBJ.ADSPEC, 2, 'IntServ'],
  [OBJ.FILTERSPEC, 1, 'IPv4'], [OBJ.FILTERSPEC, 2, 'IPv6'], [OBJ.FILTERSPEC, 3, 'IPv6 Flow-label'], [OBJ.FILTERSPEC, 7, 'Tunnel IPv4'],
  [OBJ.FILTERSPEC, 12, 'IPv4 P2MP LSP Tunnel'], [OBJ.FILTERSPEC, 13, 'IPv6 P2MP LSP Tunnel'],
  [OBJ.SESSION, 1, 'IPv4'], [OBJ.SESSION, 2, 'IPv6'], [OBJ.SESSION, 7, 'Tunnel IPv4'], [OBJ.SESSION, 11, 'UNI IPv4'],
  [OBJ.SESSION, 13, 'IPv4 P2MP LSP Tunnel'], [OBJ.SESSION, 14, 'IPv6 P2MP LSP Tunnel'],
  [OBJ.SENDER_TEMPLATE, 1, 'IPv4'], [OBJ.SENDER_TEMPLATE, 2, 'IPv6'], [OBJ.SENDER_TEMPLATE, 7, 'Tunnel IPv4'],
  [OBJ.SENDER_TEMPLATE, 12, 'IPv4 P2MP LSP Tunnel'], [OBJ.SENDER_TEMPLATE, 13, 'IPv6 P2MP LSP Tunnel'],
  [OBJ.MESSAGE_ID, 1, '1'], [OBJ.MESSAGE_ID_ACK, 1, 'Message id ack'], [OBJ.MESSAGE_ID_ACK, 2, 'Message id nack'], [OBJ.MESSAGE_ID_LIST, 1, '1'],
  [OBJ.STYLE, 1, '1'], [OBJ.HELLO, 1, 'Hello Request'], [OBJ.HELLO, 2, 'Hello Ack'],
  [OBJ.LABEL_REQ, 1, 'without label range'], [OBJ.LABEL_REQ, 2, 'with ATM label range'], [OBJ.LABEL_REQ, 3, 'with FR label range'],
  [OBJ.LABEL_REQ, 4, 'Generalized Label'],
  [OBJ.LABEL, 1, 'Label'], [OBJ.LABEL, 2, 'Generalized Label'], [OBJ.LABEL, 3, 'Waveband Switching'],
  [OBJ.SUGGESTED_LABEL, 1, 'Label'], [OBJ.SUGGESTED_LABEL, 2, 'Generalized Label'], [OBJ.SUGGESTED_LABEL, 3, 'Waveband Switching'],
  [OBJ.UPSTREAM_LABEL, 1, 'Label'], [OBJ.UPSTREAM_LABEL, 2, 'Generalized Label'], [OBJ.UPSTREAM_LABEL, 3, 'Waveband Switching'],
  [OBJ.RECOVERY_LABEL, 1, 'Label'], [OBJ.RECOVERY_LABEL, 2, 'Generalized Label'], [OBJ.RECOVERY_LABEL, 3, 'Waveband Switching'],
  [OBJ.ERO, 1, 'IPv4'], [OBJ.RRO, 1, 'IPv4'],
  [OBJ.ERROR_SPEC, 1, 'IPv4'], [OBJ.ERROR_SPEC, 2, 'IPv6'], [OBJ.ERROR_SPEC, 3, 'IPv4 plus opt. TLVs'], [OBJ.ERROR_SPEC, 4, 'IPv6 plus opt. TLVs'],
  [OBJ.RESTART_CAPABILITY, 1, 'IPv4'], [OBJ.CAPABILITY, 1, '1'], [OBJ.SESSION_ATTRIBUTE, 7, 'Tunnel IPv4'],
  [OBJ.FASTREROUTE, 7, 'Tunnel IPv4'], [OBJ.FASTREROUTE, 1, '1'], [OBJ.DETOUR, 7, 'Tunnel IPv4'], [OBJ.PROPERTIES, 1, '1'],
  [OBJ.ADMIN_STATUS, 1, '1'], [OBJ.CLASSTYPE, 1, '1'], [OBJ.CLASSTYPE_OLD, 1, '1'], [OBJ.LABEL_SET, 1, '1'], [OBJ.GENERALIZED_UNI, 1, '1'],
  [OBJ.S2L, 1, 'IPv4 sub-LSP'], [OBJ.S2L, 2, 'IPv6 sub-LSP'],
];
const CLASS_TYPE_NAMES: ReadonlyMap<number, string> = new Map(CLASS_TYPES.map(([object, type, name]) => [object * 256 + type, name]));

const XRO_TYPES: Readonly<Record<number, string>> = {
  0: 'Reserved', 1: 'IPv4 prefix', 2: 'IPv6 prefix', 3: 'Label', 32: 'Autonomous system number', 64: 'MPLS label switched path termination',
};
const RESERVATION_STYLES: Readonly<Record<number, string>> = { 17: 'Wildcard Filter', 10: 'Fixed Filter', 18: 'Shared Explicit' };
const SERVICE_TYPES: Readonly<Record<number, string>> = { 1: 'Default/Global Information', 2: 'Guaranteed Service', 5: 'Controlled Load' };
const PARAMETER_IDS: Readonly<Record<number, string>> = {
  4: 'IS hop cnt', 6: 'Path b/w estimate', 8: 'Minimum path latency', 10: 'Composed MTU', 127: 'Token Bucket TSpec', 130: 'Guaranteed Service RSpec',
  133: 'End-to-end composed value for C', 134: 'End-to-end composed value for D', 135: 'Since-last-reshaping point composed C',
  136: 'Since-last-reshaping point composed D',
};
const PROPERTY_TLVS: Readonly<Record<number, string>> = { 0x01: 'Cos', 0x02: 'Metric 1', 0x04: 'Metric 2', 0x08: 'CCC Status', 0x10: 'Path Type' };
const ERROR_CODE_ROUTING = 24;
const ERROR_CODE_DIFFSERV_TE = 28;
const ERROR_CODE_DIFFSERV_TE_OLD = 125;
const ERROR_CODES: Readonly<Record<number, string>> = { 24: 'Routing Problem', 25: 'Notify Error', 28: 'Diffserv TE Error', 125: 'Diffserv TE Error (Old)' };
const ROUTING_ERRORS: Readonly<Record<number, string>> = {
  1: 'Bad EXPLICIT_ROUTE object', 2: 'Bad strict node', 3: 'Bad loose node', 4: 'Bad initial subobject',
  5: 'No route available toward destination', 6: 'Unacceptable label value', 7: 'RRO indicated routing loops',
  8: 'non-RSVP-capable router in the path', 9: 'MPLS label allocation failure', 10: 'Unsupported L3PID',
};
const DIFFSERV_TE_ERRORS: Readonly<Record<number, string>> = {
  1: 'Unexpected CT object', 2: 'Unsupported CT', 3: 'Invalid CT value', 4: 'CT/setup priority do not form a configured TE-Class',
  5: 'CT/holding priority do not form a configured TE-Class', 6: 'CT/setup priority and CT/holding priority do not form a configured TE-Class',
  7: 'Inconsistency between signaled PSC and signaled CT', 8: 'Inconsistency between signaled PHBs and signaled CT',
};
const LABEL_SET_ACTIONS: Readonly<Record<number, string>> = { 0: 'Inclusive list', 1: 'Exclusive list', 2: 'Inclusive range', 3: 'Exclusive range' };
const LABEL_SET_INCLUSIVE_RANGE = 2;
const LABEL_SET_EXCLUSIVE_RANGE = 3;
const UNI_SUBOBJECTS: Readonly<Record<number, string>> = {
  1: 'Source TNA address', 2: 'Destination TNA address', 3: 'Diversity', 4: 'Egress label', 5: 'Service level',
};
const ADDRESS_FAMILIES: Readonly<Record<number, string>> = {
  0: 'Reserved', 1: 'IPv4', 2: 'IPv6', 3: 'NSAP', 4: 'HDLC', 5: 'BBN 1822', 6: '802', 7: 'E.163', 8: 'E.164', 9: 'F.69', 10: 'X.121', 11: 'Novell IPX',
  12: 'Appletalk', 13: 'Decnet IV', 14: 'Banyan Vines', 15: 'E.164 with NSAP subaddress', 196: 'Layer-2 VPN', 25: 'VPLS',
};
const AFNUM_INET = 1;
const AFNUM_INET6 = 2;
const AFNUM_NSAP = 3;
const GMPLS_ENCODINGS: Readonly<Record<number, string>> = {
  1: 'Packet', 2: 'Ethernet V2/DIX', 3: 'ANSI/ETSI PDH', 4: 'Reserved', 5: 'SDH ITU-T G.707/SONET ANSI T1.105', 6: 'Reserved', 7: 'Digital Wrapper',
  8: 'Lambda (photonic)', 9: 'Fiber', 10: 'Reserved', 11: 'FiberChannel',
};
const GMPLS_SWITCHING: Readonly<Record<number, string>> = {
  1: 'Packet-Switch Capable-1', 2: 'Packet-Switch Capable-2', 3: 'Packet-Switch Capable-3', 4: 'Packet-Switch Capable-4',
  51: 'Layer-2 Switch Capable', 100: 'Time-Division-Multiplex', 150: 'Lambda-Switch Capable', 200: 'Fiber-Switch Capable',
};
const GMPLS_PAYLOADS: readonly string[] = [
  'Unknown', 'Reserved', 'Reserved', 'Reserved', 'Reserved', 'Asynchronous mapping of E4', 'Asynchronous mapping of DS3/T3',
  'Asynchronous mapping of E3', 'Bit synchronous mapping of E3', 'Byte synchronous mapping of E3', 'Asynchronous mapping of DS2/T2',
  'Bit synchronous mapping of DS2/T2', 'Reserved', 'Asynchronous mapping of E1', 'Byte synchronous mapping of E1',
  'Byte synchronous mapping of 31 * DS0', 'Asynchronous mapping of DS1/T1', 'Bit synchronous mapping of DS1/T1',
  'Byte synchronous mapping of DS1/T1', 'VC-11 in VC-12', 'Reserved', 'Reserved', 'DS1 SF Asynchronous', 'DS1 ESF Asynchronous',
  'DS3 M23 Asynchronous', 'DS3 C-Bit Parity Asynchronous', 'VT/LOVC', 'STS SPE/HOVC', 'POS - No Scrambling, 16 bit CRC',
  'POS - No Scrambling, 32 bit CRC', 'POS - Scrambling, 16 bit CRC', 'POS - Scrambling, 32 bit CRC', 'ATM mapping', 'Ethernet PHY',
  'SONET/SDH', 'Reserved (SONET deprecated)', 'Digital Wrapper', 'Lambda', 'ANSI/ETSI PDH', 'Reserved', 'Link Access Protocol SDH (X.85 and X.86)',
  'FDDI', 'DQDB (ETSI ETS 300 216)', 'FiberChannel-3 (Services)', 'HDLC', 'Ethernet V2/DIX (only)', 'Ethernet 802.3 (only)', 'G.709 ODUj',
  'G.709 OTUk(v)', 'CBR/CBRa', 'CBRb', 'BSOT', 'BSNT', 'IP/PPP (GFP)', 'Ethernet MAC (framed GFP)', 'Ethernet PHY (transparent GFP)', 'ESCON',
  'FICON', 'Fiber Channel',
];
const SIGNATURE_UNCHECKED = 'unchecked';

class Truncated extends Error {}
class Stop extends Error {}

function hex(value: number, width = 0): string {
  return value.toString(16).padStart(width, '0');
}

function alternateHex(value: number): string {
  return value === 0 ? '0' : `0x${hex(value)}`;
}

function floatOf(bits: number): number {
  const view = new DataView(new ArrayBuffer(4));
  view.setUint32(0, bits >>> 0);
  return view.getFloat32(0);
}

function floatText(value: number, bits: number): string {
  const exponent = (bits >>> 23) & 0xff;
  const sign = bits >>> 31 === 1;
  if (exponent === 0xff && (bits & 0x7fffff) !== 0) return sign ? '-nan' : 'nan';
  if (!Number.isFinite(value)) return value < 0 ? '-inf' : 'inf';
  if (Object.is(value, -0)) return '-0';
  return value < 0 ? `-${formatGeneral(-value, 10, false)}` : formatGeneral(value, 10, false);
}

function tokenName(table: Readonly<Record<number, string>>, value: number, fallback: string): string {
  return table[value] ?? fallback.replace('%u', String(value));
}

class RsvpPrinter {
  text = '';

  constructor(private readonly bytes: readonly number[], private readonly verbose: number, private readonly host: (address: string) => string) {}

  private emit(piece: string): void {
    this.text += piece;
  }

  private u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new Truncated();
    return this.bytes[at];
  }

  private u16(at: number): number {
    return (this.u8(at) << 8) | this.u8(at + 1);
  }

  private u24(at: number): number {
    return (this.u8(at) << 16) | (this.u8(at + 1) << 8) | this.u8(at + 2);
  }

  private u32(at: number): number {
    return ((this.u8(at) << 24) | (this.u8(at + 1) << 16) | (this.u8(at + 2) << 8) | this.u8(at + 3)) >>> 0;
  }

  private has(at: number, length: number): boolean {
    return at >= 0 && at + length <= this.bytes.length;
  }

  private need(at: number, length: number): void {
    if (!this.has(at, length)) throw new Truncated();
  }

  private ipv4(at: number): string {
    return this.host(`${this.u8(at)}.${this.u8(at + 1)}.${this.u8(at + 2)}.${this.u8(at + 3)}`);
  }

  private ipv6(at: number): string {
    this.need(at, 16);
    return this.host(ipv6Text(this.bytes, at));
  }

  private unknownData(at: number, length: number, ident: string): void {
    if (at > this.bytes.length) {
      this.emit(`${ident}Dissector error: print_unknown_data called with pointer past end of packet`);
      return;
    }
    const available = Math.min(length, this.bytes.length - at);
    this.emit(hexPrintLines(this.bytes.slice(at, at + available), ident));
  }

  private intserv(at: number, objectLength: number): number {
    if (objectLength < 4) return 0;
    const parameterId = this.u8(at);
    const parameterLength = (this.u16(at + 2) << 2) >>> 0;
    this.emit(`\n\t      Parameter ID: ${tokenName(PARAMETER_IDS, parameterId, 'unknown')} (${parameterId}), length: ${parameterLength}, Flags: [0x${hex(this.u8(at + 1), 2)}]`);
    if (objectLength < parameterLength + 4) return 0;
    const rate = (bitsAt: number, scale: (value: number) => number): string => {
      const bits = this.u32(bitsAt);
      return floatText(scale(floatOf(bits)), bits);
    };
    const toMbps = (value: number): number => Math.fround(value / 125000);
    switch (parameterId) {
      case 4:
        if (parameterLength === 4) this.emit(`\n\t\tIS hop count: ${this.u32(at + 4)}`);
        break;
      case 6:
        if (parameterLength === 4) this.emit(`\n\t\tPath b/w estimate: ${rate(at + 4, toMbps)} Mbps`);
        break;
      case 8:
        if (parameterLength === 4) this.emit(`\n\t\tMinimum path latency: ${this.u32(at + 4) === 0xffffffff ? "don't care" : this.u32(at + 4)}`);
        break;
      case 10:
        if (parameterLength === 4) this.emit(`\n\t\tComposed MTU: ${this.u32(at + 4)} bytes`);
        break;
      case 127:
        if (parameterLength === 20) {
          if (!this.has(at + 4, 20)) {
            this.emit(TRUNCATED);
            return 0;
          }
          this.emit(`\n\t\tToken Bucket Rate: ${rate(at + 4, toMbps)} Mbps`);
          this.emit(`\n\t\tToken Bucket Size: ${rate(at + 8, (value) => value)} bytes`);
          this.emit(`\n\t\tPeak Data Rate: ${rate(at + 12, toMbps)} Mbps`);
          this.emit(`\n\t\tMinimum Policed Unit: ${this.u32(at + 16)} bytes`);
          this.emit(`\n\t\tMaximum Packet Size: ${this.u32(at + 20)} bytes`);
        }
        break;
      case 130:
        if (parameterLength === 8) {
          if (!this.has(at + 4, 8)) {
            this.emit(TRUNCATED);
            return 0;
          }
          this.emit(`\n\t\tRate: ${rate(at + 4, toMbps)} Mbps`);
          this.emit(`\n\t\tSlack Term: ${this.u32(at + 8)}`);
        }
        break;
      case 133: case 134: case 135: case 136:
        if (parameterLength === 4) this.emit(`\n\t\tValue: ${this.u32(at + 4)}`);
        break;
      default:
        if (this.verbose <= 1) this.unknownData(at + 4, parameterLength, '\n\t\t');
    }
    return parameterLength + 4;
  }

  private tooShort(indent: string): never {
    this.emit(`${indent}ERROR: object is too short`);
    throw new Stop();
  }

  private subobjectTooShort(indent: string): never {
    this.emit(`${indent}ERROR: sub-object is too short`);
    throw new Stop();
  }

  private invalid(): never {
    this.emit(INVALID);
    throw new Stop();
  }

  private l3Protocol(at: number): string {
    const protocol = this.u16(at);
    return ETHERTYPE_NAMES[protocol] ?? `Unknown Protocol (0x${hex(protocol, 4)})`;
  }

  private objects(start: number, length: number, indent: string): void {
    let tptr = start;
    let tlen = length;
    while (tlen >= OBJECT_HEADER_BYTES) {
      this.need(tptr, OBJECT_HEADER_BYTES);
      const objectLength = this.u16(tptr);
      const ctype = this.u8(tptr + 3);
      if (objectLength % 4 !== 0) {
        this.emit(`${indent}ERROR: object header size ${objectLength} not a multiple of 4`);
        throw new Stop();
      }
      if (objectLength < OBJECT_HEADER_BYTES) {
        this.emit(`${indent}ERROR: object header too short ${objectLength} < ${OBJECT_HEADER_BYTES}`);
        throw new Stop();
      }
      const classNumber = this.u8(tptr + 2);
      const treatment = classNumber & 0x80 ? (classNumber & 0x40 ? 'ignore and forward' : 'ignore silently') : 'reject';
      this.emit(`${indent}${OBJECT_NAMES[classNumber] ?? 'Unknown'} Object (${classNumber}) Flags: [${treatment}`);
      this.emit(` if unknown], Class-Type: ${CLASS_TYPE_NAMES.get((classNumber << 8) + ctype) ?? 'Unknown'} (${ctype}), length: ${objectLength}`);
      if (tlen < objectLength) {
        this.emit(`${indent}ERROR: object goes past end of objects TLV`);
        throw new Stop();
      }
      this.need(tptr, objectLength);
      const hexdump = this.object(classNumber, ctype, tptr + OBJECT_HEADER_BYTES, objectLength - OBJECT_HEADER_BYTES, indent);
      if (this.verbose > 1 || hexdump) this.unknownData(tptr + OBJECT_HEADER_BYTES, objectLength - OBJECT_HEADER_BYTES, '\n\t    ');
      tptr += objectLength;
      tlen -= objectLength;
    }
  }

  private object(classNumber: number, ctype: number, start: number, length: number, indent: string): boolean {
    let at = start;
    let left = length;
    let hexdump = false;
    const short = (): never => this.tooShort(indent);
    const take = (bytes: number): void => {
      left = (left - bytes) >>> 0;
      at += bytes;
    };
    switch (classNumber) {
      case OBJ.SESSION:
        switch (ctype) {
          case 1:
            if (left < 8) short();
            this.emit(`${indent}  IPv4 DestAddress: ${this.ipv4(at)}, Protocol ID: 0x${hex(this.u8(at + 4), 2)}`);
            this.emit(`${indent}  Flags: [0x${hex(this.u8(at + 5), 2)}], DestPort ${this.u16(at + 6)}`);
            take(8);
            break;
          case 2:
            if (left < 20) short();
            this.emit(`${indent}  IPv6 DestAddress: ${this.ipv6(at)}, Protocol ID: 0x${hex(this.u8(at + 16), 2)}`);
            this.emit(`${indent}  Flags: [0x${hex(this.u8(at + 17), 2)}], DestPort ${this.u16(at + 18)}`);
            take(20);
            break;
          case 8:
            if (left < 36) short();
            this.emit(`${indent}  IPv6 Tunnel EndPoint: ${this.ipv6(at)}, Tunnel ID: 0x${hex(this.u16(at + 18), 4)}, Extended Tunnel ID: ${this.ipv6(at + 20)}`);
            take(36);
            break;
          case 14:
            if (left < 26) short();
            this.emit(`${indent}  IPv6 P2MP LSP ID: 0x${hex(this.u32(at), 8)}, Tunnel ID: 0x${hex(this.u16(at + 6), 4)}, Extended Tunnel ID: ${this.ipv6(at + 8)}`);
            take(26);
            break;
          case 13:
            if (left < 12) short();
            this.emit(`${indent}  IPv4 P2MP LSP ID: ${this.ipv4(at)}, Tunnel ID: 0x${hex(this.u16(at + 6), 4)}, Extended Tunnel ID: ${this.ipv4(at + 8)}`);
            take(12);
            break;
          case 7: case 11:
            if (left < 12) short();
            this.emit(`${indent}  IPv4 Tunnel EndPoint: ${this.ipv4(at)}, Tunnel ID: 0x${hex(this.u16(at + 6), 4)}, Extended Tunnel ID: ${this.ipv4(at + 8)}`);
            take(12);
            break;
          default:
            hexdump = true;
        }
        break;

      case OBJ.CONFIRM:
        if (ctype === 1) {
          if (left < 4) short();
          this.emit(`${indent}  IPv4 Receiver Address: ${this.ipv4(at)}`);
          take(4);
        } else if (ctype === 2) {
          if (left < 16) short();
          this.emit(`${indent}  IPv6 Receiver Address: ${this.ipv6(at)}`);
          take(16);
        } else hexdump = true;
        break;

      case OBJ.NOTIFY_REQ:
        if (ctype === 1) {
          if (left < 4) short();
          this.emit(`${indent}  IPv4 Notify Node Address: ${this.ipv4(at)}`);
          take(4);
        } else if (ctype === 2) {
          if (left < 16) short();
          this.emit(`${indent}  IPv6 Notify Node Address: ${this.ipv6(at)}`);
          take(16);
        } else hexdump = true;
        break;

      case OBJ.SUGGESTED_LABEL: case OBJ.UPSTREAM_LABEL: case OBJ.RECOVERY_LABEL: case OBJ.LABEL:
        switch (ctype) {
          case 1:
            while (left >= 4) {
              this.emit(`${indent}  Label: ${this.u32(at)}`);
              take(4);
            }
            break;
          case 2:
            if (left < 4) short();
            this.emit(`${indent}  Generalized Label: ${this.u32(at)}`);
            take(4);
            break;
          case 3:
            if (left < 12) short();
            this.emit(`${indent}  Waveband ID: ${this.u32(at)}${indent}  Start Label: ${this.u32(at + 4)}, Stop Label: ${this.u32(at + 8)}`);
            take(12);
            break;
          default:
            hexdump = true;
        }
        break;

      case OBJ.STYLE:
        if (ctype === 1) {
          if (left < 4) short();
          this.emit(`${indent}  Reservation Style: ${RESERVATION_STYLES[this.u24(at + 1)] ?? 'Unknown'}, Flags: [0x${hex(this.u8(at), 2)}]`);
          take(4);
        } else hexdump = true;
        break;

      case OBJ.SENDER_TEMPLATE:
        switch (ctype) {
          case 1:
            if (left < 8) short();
            this.emit(`${indent}  Source Address: ${this.ipv4(at)}, Source Port: ${this.u16(at + 6)}`);
            take(8);
            break;
          case 2:
            if (left < 20) short();
            this.emit(`${indent}  Source Address: ${this.ipv6(at)}, Source Port: ${this.u16(at + 18)}`);
            take(20);
            break;
          case 13:
            if (left < 40) short();
            this.emit(`${indent}  IPv6 Tunnel Sender Address: ${this.ipv6(at)}, LSP ID: 0x${hex(this.u16(at + 18), 4)}`
              + `${indent}  Sub-Group Originator ID: ${this.ipv6(at + 20)}, Sub-Group ID: 0x${hex(this.u16(at + 38), 4)}`);
            take(40);
            break;
          case 7:
            if (left < 8) short();
            this.emit(`${indent}  IPv4 Tunnel Sender Address: ${this.ipv4(at)}, LSP-ID: 0x${hex(this.u16(at + 6), 4)}`);
            take(8);
            break;
          case 12:
            if (left < 16) short();
            this.emit(`${indent}  IPv4 Tunnel Sender Address: ${this.ipv4(at)}, LSP ID: 0x${hex(this.u16(at + 6), 4)}`
              + `${indent}  Sub-Group Originator ID: ${this.ipv4(at + 8)}, Sub-Group ID: 0x${hex(this.u16(at + 12), 4)}`);
            take(16);
            break;
          default:
            hexdump = true;
        }
        break;

      case OBJ.LABEL_REQ:
        switch (ctype) {
          case 1:
            while (left >= 4) {
              this.emit(`${indent}  L3 Protocol ID: ${this.l3Protocol(at + 2)}`);
              take(4);
            }
            break;
          case 2:
            if (left < 12) short();
            this.emit(`${indent}  L3 Protocol ID: ${this.l3Protocol(at + 2)}`);
            this.emit(`,${this.u8(at + 4) & 0x80 ? 'no' : ''} merge capability`);
            this.emit(`${indent}  Minimum VPI/VCI: ${this.u16(at + 4) & 0xfff}/${this.u16(at + 6) & 0xfff}`);
            this.emit(`${indent}  Maximum VPI/VCI: ${this.u16(at + 8) & 0xfff}/${this.u16(at + 10) & 0xfff}`);
            take(12);
            break;
          case 3: {
            if (left < 12) short();
            this.emit(`${indent}  L3 Protocol ID: ${this.l3Protocol(at + 2)}`);
            const width = (this.u16(at + 4) >> 7) & 3;
            this.emit(`${indent}  Minimum/Maximum DLCI: ${this.u32(at + 4) & 0x7fffff}/${this.u32(at + 8) & 0x7fffff}, ${width === 0 ? '10' : ''}${width === 2 ? '23' : ''} bit DLCI`);
            take(12);
            break;
          }
          case 4:
            if (left < 4) short();
            this.emit(`${indent}  LSP Encoding Type: ${tokenName(GMPLS_ENCODINGS, this.u8(at), 'Unknown')} (${this.u8(at)})`);
            this.emit(`${indent}  Switching Type: ${tokenName(GMPLS_SWITCHING, this.u8(at + 1), 'Unknown')} (${this.u8(at + 1)}), Payload ID: ${GMPLS_PAYLOADS[this.u16(at + 2)] ?? 'Unknown'} (0x${hex(this.u16(at + 2), 4)})`);
            take(4);
            break;
          default:
            hexdump = true;
        }
        break;

      case OBJ.RRO: case OBJ.ERO:
        if (ctype === 1) {
          while (left >= 4) {
            this.need(at, 4);
            const subLength = this.u8(at + 1);
            const subType = this.u8(at) & 0x7f;
            this.emit(`${indent}  Subobject Type: ${tokenName(XRO_TYPES, subType, 'Unknown %u')}, length ${subLength}`);
            if (left < subLength) {
              this.emit(`${indent}  ERROR: ERO subobject length > object length`);
              break;
            }
            if (subLength === 0) {
              this.emit(`${indent}  ERROR: zero length ERO subtype`);
              break;
            }
            if (subType === 1) {
              if (subLength !== 8) {
                this.emit(' ERROR: length != 8');
                this.invalid();
              }
              this.need(at, 8);
              const prefixLength = this.u8(at + 6);
              if (prefixLength !== 32) {
                this.emit(` ERROR: Prefix length ${prefixLength} != 32`);
                this.invalid();
              }
              this.emit(`, ${this.u8(at) & 0x80 ? 'Loose' : 'Strict'}, ${this.ipv4(at + 2)}/${this.u8(at + 6)}, Flags: [${bitTokens(RRO_FLAGS, this.u8(at + 7))}]`);
            } else if (subType === 3) {
              if (subLength !== 8) {
                this.emit(' ERROR: length != 8');
                this.invalid();
              }
              this.need(at, 8);
              const flags = this.u8(at + 2);
              this.emit(`, Flags: [${bitTokens(RRO_LABEL_FLAGS, flags)}] (${alternateHex(flags)}), Class-Type: ${CLASS_TYPE_NAMES.get(this.u8(at + 3) + 256 * OBJ.RRO) ?? 'Unknown'} (${this.u8(at + 3)}), ${this.u32(at + 4)}`);
            }
            take(subLength);
          }
        } else hexdump = true;
        break;

      case OBJ.HELLO:
        if (ctype === 1 || ctype === 2) {
          if (left < 8) short();
          this.emit(`${indent}  Source Instance: 0x${hex(this.u32(at), 8)}, Destination Instance: 0x${hex(this.u32(at + 4), 8)}`);
          take(8);
        } else hexdump = true;
        break;

      case OBJ.RESTART_CAPABILITY:
        if (ctype === 1) {
          if (left < 8) short();
          this.emit(`${indent}  Restart  Time: ${this.u32(at)}ms, Recovery Time: ${this.u32(at + 4)}ms`);
          take(8);
        } else hexdump = true;
        break;

      case OBJ.CAPABILITY:
        if (ctype === 1) {
          if (left < 4) short();
          const word = this.u32(at);
          const reserved = (word & ~CAPABILITY_FLAGS_MASK) >>> 0;
          if (reserved !== 0) this.emit(`${indent}  [reserved=0x${hex(reserved, 8)} must be zero]`);
          this.emit(`${indent}  Flags: [${bitTokens(CAPABILITY_FLAGS, word & CAPABILITY_FLAGS_MASK)}]`);
          take(4);
        } else hexdump = true;
        break;

      case OBJ.SESSION_ATTRIBUTE:
        if (ctype === 7) {
          if (left < 4) short();
          const nameLength = this.u8(at + 3);
          if (left < 4 + nameLength) short();
          let name = '';
          for (let i = 0; i < nameLength; i++) name += printableByte(this.u8(at + 4 + i));
          const flags = this.u8(at + 2);
          this.emit(`${indent}  Session Name: ${name}`);
          this.emit(`${indent}  Setup Priority: ${this.u8(at)}, Holding Priority: ${this.u8(at + 1)}, Flags: [${bitTokens(SESSION_ATTRIBUTE_FLAGS, flags)}] (${alternateHex(flags)})`);
          take(4 + nameLength);
        } else hexdump = true;
        break;

      case OBJ.GENERALIZED_UNI:
        if (ctype === 1) {
          if (left < 4) short();
          let total = left;
          while (total > 0) {
            if (total < 4) this.invalid();
            const subLength = this.u16(at);
            const subType = this.u16(at + 2) >> 8;
            const family = this.u16(at + 2) & 0xff;
            this.emit(`${indent}  Subobject Type: ${tokenName(UNI_SUBOBJECTS, subType, 'Unknown')} (${subType}), AF: ${tokenName(ADDRESS_FAMILIES, family, 'Unknown')} (${family}), length: ${subLength}`);
            if (subLength < 4 || subLength > total || left < subLength) this.invalid();
            switch (subType) {
              case 1: case 2:
                if (family === AFNUM_INET) {
                  if (subLength < 8) this.subobjectTooShort(indent);
                  this.emit(`${indent}    UNI IPv4 TNA address: ${this.ipv4(at + 4)}`);
                } else if (family === AFNUM_INET6) {
                  if (subLength < 20) this.subobjectTooShort(indent);
                  this.emit(`${indent}    UNI IPv6 TNA address: ${this.ipv6(at + 4)}`);
                } else if (family === AFNUM_NSAP) {
                  if (subLength) hexdump = true;
                }
                break;
              case 3:
                if (subLength > 4) hexdump = true;
                break;
              case 4:
                if (subLength < 16) this.subobjectTooShort(indent);
                this.emit(`${indent}    U-bit: ${hex(this.u32(at + 4) >>> 31)}, Label type: ${this.u32(at + 4) & 0xff}, Logical port id: ${this.u32(at + 8)}, Label: ${this.u32(at + 12)}`);
                break;
              case 5:
                if (subLength < 8) this.subobjectTooShort(indent);
                this.emit(`${indent}    Service level: ${this.u32(at + 4) >>> 24}`);
                break;
              default:
                hexdump = true;
            }
            total -= subLength;
            at += subLength;
            left += subLength;
          }
        } else hexdump = true;
        break;

      case OBJ.RSVP_HOP:
        if (ctype === 3 || ctype === 1) {
          if (left < 8) short();
          this.emit(`${indent}  Previous/Next Interface: ${this.ipv4(at)}, Logical Interface Handle: 0x${hex(this.u32(at + 4), 8)}`);
          take(8);
          if (left) hexdump = true;
        } else if (ctype === 4 || ctype === 2) {
          if (left < 20) short();
          this.emit(`${indent}  Previous/Next Interface: ${this.ipv6(at)}, Logical Interface Handle: 0x${hex(this.u32(at + 16), 8)}`);
          take(20);
          if (left) hexdump = true;
        } else hexdump = true;
        break;

      case OBJ.TIME_VALUES:
        if (ctype === 1) {
          if (left < 4) short();
          this.emit(`${indent}  Refresh Period: ${this.u32(at)}ms`);
          take(4);
        } else hexdump = true;
        break;

      case OBJ.SENDER_TSPEC: case OBJ.ADSPEC: case OBJ.FLOWSPEC:
        if (ctype === 2) {
          if (left < 4) short();
          this.emit(`${indent}  Msg-Version: ${(this.u8(at) & 0xf0) >> 4}, length: ${this.u16(at + 2) << 2}`);
          take(4);
          while (left >= 4) {
            let serviceLength = (this.u16(at + 2) << 2) >>> 0;
            this.emit(`${indent}  Service Type: ${tokenName(SERVICE_TYPES, this.u8(at), 'unknown')} (${this.u8(at)}), break bit ${this.u8(at + 1) & 0x80 ? '' : 'not '}set, Service length: ${serviceLength}`);
            take(4);
            while (serviceLength >= 4) {
              const processed = this.intserv(at, left);
              if (processed === 0) break;
              left = (left - processed) >>> 0;
              serviceLength = (serviceLength - processed) >>> 0;
              at += processed;
            }
          }
        } else hexdump = true;
        break;

      case OBJ.FILTERSPEC:
        switch (ctype) {
          case 1:
            if (left < 8) short();
            this.emit(`${indent}  Source Address: ${this.ipv4(at)}, Source Port: ${this.u16(at + 6)}`);
            take(8);
            break;
          case 2:
            if (left < 20) short();
            this.emit(`${indent}  Source Address: ${this.ipv6(at)}, Source Port: ${this.u16(at + 18)}`);
            take(20);
            break;
          case 3:
            if (left < 20) short();
            this.emit(`${indent}  Source Address: ${this.ipv6(at)}, Flow Label: ${this.u24(at + 17)}`);
            take(20);
            break;
          case 8:
            if (left < 20) short();
            this.emit(`${indent}  Source Address: ${this.ipv4(at)}, LSP-ID: 0x${hex(this.u16(at + 18), 4)}`);
            take(20);
            break;
          case 13:
            if (left < 40) short();
            this.emit(`${indent}  IPv6 Tunnel Sender Address: ${this.ipv6(at)}, LSP ID: 0x${hex(this.u16(at + 18), 4)}`
              + `${indent}  Sub-Group Originator ID: ${this.ipv6(at + 20)}, Sub-Group ID: 0x${hex(this.u16(at + 38), 4)}`);
            take(40);
            break;
          case 7:
            if (left < 8) short();
            this.emit(`${indent}  Source Address: ${this.ipv4(at)}, LSP-ID: 0x${hex(this.u16(at + 6), 4)}`);
            take(8);
            break;
          case 12:
            if (left < 16) short();
            this.emit(`${indent}  IPv4 Tunnel Sender Address: ${this.ipv4(at)}, LSP ID: 0x${hex(this.u16(at + 6), 4)}`
              + `${indent}  Sub-Group Originator ID: ${this.ipv4(at + 8)}, Sub-Group ID: 0x${hex(this.u16(at + 12), 4)}`);
            take(16);
            break;
          default:
            hexdump = true;
        }
        break;

      case OBJ.FASTREROUTE: {
        const bandwidthText = (): string => {
          const bits = this.u32(at + 4);
          return floatText(Math.fround(Math.fround(floatOf(bits) * 8) / 1000000), bits);
        };
        if (ctype === 1) {
          if (left < 20) short();
          this.emit(`${indent}  Setup Priority: ${this.u8(at)}, Holding Priority: ${this.u8(at + 1)}, Hop-limit: ${this.u8(at + 2)}, Bandwidth: ${bandwidthText()} Mbps`);
          this.emit(`${indent}  Include-any: 0x${hex(this.u32(at + 8), 8)}, Exclude-any: 0x${hex(this.u32(at + 12), 8)}, Include-all: 0x${hex(this.u32(at + 16), 8)}`);
          take(20);
        } else if (ctype === 7) {
          if (left < 16) short();
          this.emit(`${indent}  Setup Priority: ${this.u8(at)}, Holding Priority: ${this.u8(at + 1)}, Hop-limit: ${this.u8(at + 2)}, Bandwidth: ${bandwidthText()} Mbps`);
          this.emit(`${indent}  Include Colors: 0x${hex(this.u32(at + 8), 8)}, Exclude Colors: 0x${hex(this.u32(at + 12), 8)}`);
          take(16);
        } else hexdump = true;
        break;
      }

      case OBJ.DETOUR:
        if (ctype === 7) {
          while (left >= 8) {
            this.emit(`${indent}  PLR-ID: ${this.ipv4(at)}, Avoid-Node-ID: ${this.ipv4(at + 4)}`);
            take(8);
          }
        } else hexdump = true;
        break;

      case OBJ.CLASSTYPE: case OBJ.CLASSTYPE_OLD:
        if (ctype === 1) {
          if (left < 4) short();
          this.emit(`${indent}  CT: ${this.u32(at) & 0x7}`);
          take(4);
        } else hexdump = true;
        break;

      case OBJ.ERROR_SPEC:
        if (ctype === 3 || ctype === 1) {
          if (left < 8) short();
          const code = this.u8(at + 5);
          const value = this.u16(at + 6);
          this.emit(`${indent}  Error Node Address: ${this.ipv4(at)}, Flags: [0x${hex(this.u8(at + 4), 2)}]${indent}  Error Code: ${tokenName(ERROR_CODES, code, 'unknown')} (${code})`);
          if (code === ERROR_CODE_ROUTING) this.emit(`, Error Value: ${tokenName(ROUTING_ERRORS, value, 'unknown')} (${value})`);
          else if (code === ERROR_CODE_DIFFSERV_TE || code === ERROR_CODE_DIFFSERV_TE_OLD) this.emit(`, Error Value: ${tokenName(DIFFSERV_TE_ERRORS, value, 'unknown')} (${value})`);
          else this.emit(`, Unknown Error Value (${value})`);
          take(8);
        } else if (ctype === 4 || ctype === 2) {
          if (left < 20) short();
          const code = this.u8(at + 17);
          const value = this.u16(at + 18);
          this.emit(`${indent}  Error Node Address: ${this.ipv6(at)}, Flags: [0x${hex(this.u8(at + 16), 2)}]${indent}  Error Code: ${tokenName(ERROR_CODES, code, 'unknown')} (${code})`);
          if (code === ERROR_CODE_ROUTING) this.emit(`, Error Value: ${tokenName(ROUTING_ERRORS, value, 'unknown')} (${value})`);
          take(20);
        } else hexdump = true;
        break;

      case OBJ.PROPERTIES:
        if (ctype === 1) {
          if (left < 4) short();
          const padding = this.u16(at + 2);
          this.emit(`${indent}  TLV count: ${this.u16(at)}, padding bytes: ${padding}`);
          take(4);
          while (left >= 2 + padding) {
            this.emit(`${indent}    ${tokenName(PROPERTY_TLVS, this.u8(at), 'unknown')} TLV (0x${hex(this.u8(at), 2)}), length: ${this.u8(at + 1)}`);
            if (left < this.u8(at + 1)) short();
            if (this.u8(at + 1) < 2) {
              this.emit(`${indent}ERROR: property TLV is too short`);
              throw new Stop();
            }
            this.unknownData(at + 2, this.u8(at + 1) - 2, '\n\t\t');
            take(this.u8(at + 1));
          }
        } else hexdump = true;
        break;

      case OBJ.MESSAGE_ID: case OBJ.MESSAGE_ID_ACK: case OBJ.MESSAGE_ID_LIST:
        if (ctype === 1 || ctype === 2) {
          if (left < 4) short();
          this.emit(`${indent}  Flags [0x${hex(this.u8(at), 2)}], epoch: ${this.u24(at + 1)}`);
          take(4);
          while (left >= 4) {
            this.emit(`${indent}    Message-ID 0x${hex(this.u32(at), 8)} (${this.u32(at)})`);
            take(4);
          }
        } else hexdump = true;
        break;

      case OBJ.INTEGRITY:
        if (ctype === 1) {
          if (left < 32) short();
          this.emit(`${indent}  Key-ID 0x${hex(this.u16(at + 2), 4)}${hex(this.u32(at + 4), 8)}, Sequence 0x${hex(this.u32(at + 8), 8)}${hex(this.u32(at + 12), 8)}, Flags [${bitTokens(INTEGRITY_FLAGS, this.u8(at))}]`);
          this.emit(`${indent}  MD5-sum 0x${hex(this.u32(at + 16), 8)}${hex(this.u32(at + 20), 8)}${hex(this.u32(at + 24), 8)}${hex(this.u32(at + 28), 8)} `);
          this.emit(` (${SIGNATURE_UNCHECKED})`);
          left += 32;
          at += 32;
        } else hexdump = true;
        break;

      case OBJ.ADMIN_STATUS:
        if (ctype === 1) {
          if (left < 4) short();
          this.emit(`${indent}  Flags [${bitTokens(ADMIN_STATUS_FLAGS, this.u32(at))}]`);
          take(4);
        } else hexdump = true;
        break;

      case OBJ.LABEL_SET:
        if (ctype === 1) {
          if (left < 4) short();
          const action = this.u16(at) >> 8;
          this.emit(`${indent}  Action: ${tokenName(LABEL_SET_ACTIONS, action, 'Unknown')} (${action}), Label type: ${this.u32(at) & 0x7f}`);
          if (action === LABEL_SET_INCLUSIVE_RANGE || action === LABEL_SET_EXCLUSIVE_RANGE) {
            if (left < 12) short();
            this.emit(`${indent}  Start range: ${this.u32(at + 4)}, End range: ${this.u32(at + 8)}`);
            take(12);
          } else {
            take(4);
            let subchannel = 1;
            while (left >= 4) {
              this.emit(`${indent}  Subchannel #${subchannel}: ${this.u32(at)}`);
              take(4);
              subchannel++;
            }
          }
        } else hexdump = true;
        break;

      case OBJ.S2L:
        if (ctype === 1) {
          if (left < 4) short();
          this.emit(`${indent}  Sub-LSP destination address: ${this.ipv4(at)}`);
          take(4);
        } else if (ctype === 2) {
          if (left < 16) short();
          this.emit(`${indent}  Sub-LSP destination address: ${this.ipv6(at)}`);
          take(16);
        } else hexdump = true;
        break;

      default:
        if (this.verbose <= 1) this.unknownData(at, left, '\n\t    ');
    }
    return hexdump;
  }

  private header(at: number, indent: string): { length: number; type: number } {
    this.need(at, COMMON_HEADER_BYTES);
    const versionFlags = this.u8(at);
    const version = versionFlags >> 4;
    if (version !== VERSION) {
      this.emit(`ERROR: RSVP version ${version} packet not supported`);
      throw new Stop();
    }
    const type = this.u8(at + 1);
    const length = this.u16(at + 6);
    this.emit(`${indent}RSVPv${version} ${tokenName(MESSAGE_TYPES, type, 'unknown, type: %u')} Message (${type}), Flags: [${bitTokens(HEADER_FLAGS, versionFlags & 0x0f)}], length: ${length}, ttl: ${this.u8(at + 4)}, checksum: 0x${hex(this.u16(at + 2), 4)}`);
    if (length < COMMON_HEADER_BYTES) {
      this.emit(`ERROR: common header too short ${length} < ${COMMON_HEADER_BYTES}`);
      throw new Stop();
    }
    return { length, type };
  }

  print(): void {
    this.need(0, COMMON_HEADER_BYTES);
    const first = this.header(0, '\n\t');
    const type = first.type;
    let tptr = COMMON_HEADER_BYTES;
    let tlen = first.length - COMMON_HEADER_BYTES;
    if (type === MSG_BUNDLE) {
      while (tlen > 0) {
        const sub = this.header(tptr, '\n\t  ');
        if (tlen < sub.length) {
          this.emit(`ERROR: common header too large ${sub.length} > ${tlen}`);
          throw new Stop();
        }
        this.objects(tptr + COMMON_HEADER_BYTES, sub.length - COMMON_HEADER_BYTES, '\n\t    ');
        tptr += sub.length;
        tlen -= sub.length;
      }
    } else if (OBJECT_MESSAGES.has(type)) {
      this.objects(tptr, tlen, '\n\t  ');
    } else {
      this.unknownData(tptr, tlen, '\n\t    ');
    }
  }
}

export function rsvpText(bytes: readonly number[], length: number, verbose: number, host: (address: string) => string): string {
  const printer = new RsvpPrinter(bytes, verbose, host);
  if (verbose < 1) {
    if (bytes.length < COMMON_HEADER_BYTES) return TRUNCATED;
    const versionFlags = bytes[0];
    if (versionFlags >> 4 !== VERSION) return `ERROR: RSVP version ${versionFlags >> 4} packet not supported`;
    return `RSVPv${versionFlags >> 4} ${tokenName(MESSAGE_TYPES, bytes[1], 'unknown (%u)')} Message, length: ${length}`;
  }
  try {
    printer.print();
  } catch (error) {
    if (error instanceof Truncated) return printer.text + TRUNCATED;
    if (!(error instanceof Stop)) throw error;
  }
  return printer.text;
}

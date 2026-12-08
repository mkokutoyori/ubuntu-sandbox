import { hexPrintLines } from './TcpdumpHex';
import { LongjmpTruncated, Truncated, signalLongjmp } from './TcpdumpTruncated';

export interface AtmContext {
  readonly linkLevel: boolean;
  readonly verbose: number;
  llc(bytes: readonly number[], length: number): string;
  iso(bytes: readonly number[], length: number): string;
  ip(bytes: readonly number[], length: number): string;
  snmp(bytes: readonly number[], length: number): string;
  laneEthernet(bytes: readonly number[], length: number): string;
}

const VCI_PPC = 0x05;
const VCI_BCC = 0x02;
const VCI_OAMF4SC = 0x03;
const VCI_OAMF4EC = 0x04;
const VCI_METAC = 0x01;
const VCI_ILMIC = 0x10;
const Q2931 = 0x09;
const PROTO_POS = 0;
const CALL_REF_POS = 2;
const MSG_TYPE_POS = 5;
const OAM_CRC10_MASK = 0x3ff;
const OAM_PAYLOAD_LEN = 48;
const OAM_FUNCTION_SPECIFIC_LEN = 45;
const OAM_CELLTYPE_FUNCTYPE_LEN = 1;
const ATM_HDR_LEN_NOHEC = 4;
const ATM_OAM_HEC = 1;
const LLC_UI = 0x03;
const SAP_SNAP = 0xaa;
const SAP_ISONS = 0xfe;
const SAP_IP = 0x06;
const CRC10_POLYNOMIAL = 0x633;

export const ATM_UNKNOWN = 0;
export const ATM_LANE = 1;
export const ATM_LLC = 2;

const OAM_F_NAMES: Readonly<Record<number, string>> = { 3: 'OAM F4 (segment)', 4: 'OAM F4 (end)' };
const ATM_PTY_NAMES: Readonly<Record<number, string>> = {
  0: 'user data, uncongested, SDU 0', 1: 'user data, uncongested, SDU 1', 2: 'user data, congested, SDU 0', 3: 'user data, congested, SDU 1',
  4: 'VCC OAM F5 flow segment', 5: 'VCC OAM F5 flow end-to-end', 6: 'Traffic Control and resource Mgmt',
};
const OAM_CELL_TYPES: Readonly<Record<number, string>> = { 0x1: 'Fault Management', 0x2: 'Performance Management', 0x8: 'activate/deactivate', 0xf: 'System Management' };
const OAM_FUNCTION_TYPES: Readonly<Record<number, Readonly<Record<number, string>>>> = {
  0x1: { 0x0: 'AIS', 0x1: 'RDI', 0x4: 'Continuity Check', 0x8: 'Loopback' },
  0x2: { 0x0: 'Forward Monitoring', 0x1: 'Backward Reporting', 0x2: 'Monitoring and Reporting' },
  0x8: { 0x0: 'Performance Monitoring', 0x1: 'Continuity Check' },
};
const LOOPBACK_INDICATORS: Readonly<Record<number, string>> = { 0: 'Reply', 1: 'Request' };
const SIGNALLING_MESSAGES: Readonly<Record<number, string>> = {
  0x02: 'Call_proceeding', 0x07: 'Connect', 0x0f: 'Connect_ack', 0x05: 'Setup', 0x4d: 'Release', 0x5a: 'Release_complete', 0x46: 'Restart', 0x4e: 'Restart_ack',
  0x7d: 'Status', 0x75: 'Status_enquiry', 0x80: 'Add_party', 0x81: 'Add_party_ack', 0x82: 'Add_party_reject', 0x83: 'Drop_party', 0x84: 'Drop_party_ack',
};
const LANE_OPERATIONS: Readonly<Record<number, string>> = {
  0x0001: 'configure request', 0x0101: 'configure response', 0x0002: 'join request', 0x0102: 'join response', 0x0003: 'ready query', 0x0103: 'ready indication',
  0x0004: 'register request', 0x0104: 'register response', 0x0005: 'unregister request', 0x0105: 'unregister response', 0x0006: 'ARP request', 0x0106: 'ARP response',
  0x0007: 'flush request', 0x0107: 'flush response', 0x0008: 'NARP request', 0x0009: 'topology request',
};

const CRC10_TABLE: readonly number[] = Array.from({ length: 256 }, (_, index) => {
  let accum = (index << 2) & 0xffff;
  for (let bit = 0; bit < 8; bit++) {
    accum = (accum << 1) & 0xffff;
    if ((accum & 0x400) !== 0) accum ^= CRC10_POLYNOMIAL;
  }
  return accum;
});

export function crc10(accumStart: number, bytes: readonly number[], length: number): number {
  let accum = accumStart;
  for (let index = 0; index < length; index++) {
    accum = (((accum << 8) & 0x3ff) ^ CRC10_TABLE[(accum >> 2) & 0xff] ^ bytes[index]) & 0xffff;
  }
  return accum;
}

function hex(value: number, width: number): string {
  return (value >>> 0).toString(16).padStart(width, '0');
}

class Reader {
  constructor(readonly bytes: readonly number[]) {}

  fits(at: number, length: number): boolean {
    return at >= 0 && at + length <= this.bytes.length;
  }

  u8(at: number): number {
    if (!this.fits(at, 1)) throw new LongjmpTruncated();
    return this.bytes[at];
  }

  u16(at: number): number {
    if (!this.fits(at, 2)) throw new LongjmpTruncated();
    return (this.bytes[at] << 8) | this.bytes[at + 1];
  }

  u24(at: number): number {
    if (!this.fits(at, 3)) throw new LongjmpTruncated();
    return (this.bytes[at] << 16) | (this.bytes[at + 1] << 8) | this.bytes[at + 2];
  }

  u32(at: number): number {
    if (!this.fits(at, 4)) throw new LongjmpTruncated();
    return ((this.bytes[at] << 24) | (this.bytes[at + 1] << 16) | (this.bytes[at + 2] << 8) | this.bytes[at + 3]) >>> 0;
  }
}

function signalling(r: Reader, at: number): string {
  if (r.u8(at + PROTO_POS) === Q2931) {
    const name = SIGNALLING_MESSAGES[r.u8(at + MSG_TYPE_POS)] ?? `msgtype#${r.u8(at + MSG_TYPE_POS)}`;
    return `Q.2931:${name} CALL_REF:0x${hex(r.u24(at + CALL_REF_POS), 6)}`;
  }
  return `SSCOP, proto ${r.u8(at + PROTO_POS)} `;
}

function locationId(r: Reader, at: number, length: number): string {
  let text = '';
  for (let index = 0; index < length; index++) {
    if (index % 2 !== 0) text += `${hex(r.u16(at + index), 4)} `;
  }
  return text;
}

export function oamText(bytes: readonly number[], length: number, hec: number, verbose: number): string {
  const partial = { text: '' };
  try {
    return oamBody(bytes, length, hec, verbose, partial);
  } catch (error) {
    if (error instanceof Truncated) return `${partial.text} [|oam]`;
    throw error;
  }
}

function oamBody(bytes: readonly number[], length: number, hec: number, verbose: number, partial: { text: string }): string {
  const r = new Reader(bytes);
  const header = r.u32(hec);
  const typeByte = r.u8(ATM_HDR_LEN_NOHEC + hec);
  const cellType = (typeByte >> 4) & 0x0f;
  const functionType = typeByte & 0x0f;
  const vpi = (header >>> 20) & 0xff;
  const vci = (header >>> 4) & 0xffff;
  const payload = (header >>> 1) & 0x7;
  const clp = header & 0x1;
  let text = `${OAM_F_NAMES[vci] ?? 'OAM F5'}, vpi ${vpi}, vci ${vci}, payload [ ${ATM_PTY_NAMES[payload] ?? 'Unknown'} ], clp ${clp}, length ${length}`;
  partial.text = text;
  if (verbose === 0) return text;
  text += `\n\tcell-type ${OAM_CELL_TYPES[cellType] ?? 'unknown'} (${cellType})`;
  const functions = OAM_FUNCTION_TYPES[cellType];
  text += functions === undefined ? `, func-type unknown (${functionType})` : `, func-type ${functions[functionType] ?? 'none'} (${functionType})`;
  const p = ATM_HDR_LEN_NOHEC + hec;
  const body = p + OAM_CELLTYPE_FUNCTYPE_LEN;
  const combined = (cellType << 4) | functionType;
  if (combined === 0x18) {
    partial.text = text;
    if (!r.fits(body, 45)) throw new LongjmpTruncated();
    text += `\n\tLoopback-Indicator ${LOOPBACK_INDICATORS[r.u8(body) & 0x1] ?? 'Unknown'}, Correlation-Tag 0x${hex(r.u32(body + 1), 8)}`;
    text += `\n\tLocation-ID ${locationId(r, body + 5, 12)}`;
    text += `\n\tSource-ID   ${locationId(r, body + 17, 12)}`;
  } else if (combined === 0x10 || combined === 0x11) {
    partial.text = text;
    if (!r.fits(body, 45)) throw new LongjmpTruncated();
    text += `\n\tFailure-type 0x${hex(r.u8(body), 2)}`;
    text += `\n\tLocation-ID ${locationId(r, body + 1, 16)}`;
  }
  partial.text = text;
  const checksum = r.u16(p + OAM_CELLTYPE_FUNCTYPE_LEN + OAM_FUNCTION_SPECIFIC_LEN) & OAM_CRC10_MASK;
  if (!r.fits(p, OAM_PAYLOAD_LEN)) throw new LongjmpTruncated();
  const shouldBe = crc10(0, bytes.slice(p), OAM_PAYLOAD_LEN);
  text += `\n\tcksum 0x${hex(checksum, 3)} (${shouldBe === 0 ? '' : 'in'}correct)`;
  return text;
}

export function laneText(bytes: readonly number[], length: number, context: AtmContext): string {
  try {
    return laneBody(bytes, length, context);
  } catch (error) {
    if (error instanceof Truncated) return ' [|lane]';
    throw error;
  }
}

function laneBody(bytes: readonly number[], length: number, context: AtmContext): string {
  const r = new Reader(bytes);
  if (r.u16(0) === 0xff00) {
    return `lec: proto ${hex(r.u8(2), 1)} vers ${hex(r.u8(3), 1)} ${LANE_OPERATIONS[r.u16(4)] ?? `opcode-#${r.u16(4)}`}`;
  }
  if (!r.fits(0, 2)) throw new LongjmpTruncated();
  return `lecid:${hex(r.u16(0), 1)} ${context.laneEthernet(bytes.slice(2), length - 2)}`;
}

export function atmPrint(vpi: number, vci: number, trafficType: number, bytes: readonly number[], length: number, context: AtmContext): string {
  const r = new Reader(bytes);
  const prefix = context.linkLevel ? `VPI:${vpi} VCI:${vci} ` : '';
  try {
    if (vpi === 0) {
      switch (vci) {
        case VCI_PPC:
          return prefix + signalling(r, 0);
        case VCI_BCC:
          return `${prefix}broadcast sig: `;
        case VCI_OAMF4SC:
        case VCI_OAMF4EC:
          return prefix + oamText(bytes, length, ATM_OAM_HEC, context.verbose);
        case VCI_METAC:
          return `${prefix}meta: `;
        case VCI_ILMIC:
          return `${prefix}ilmi: ${context.snmp(bytes, length)}`;
        default:
          break;
      }
    }
    return prefix + (trafficType === ATM_LANE ? laneText(bytes, length, context) : context.llc(bytes, length));
  } catch (error) {
    if (error instanceof Truncated) return `${prefix} [|atm]`;
    throw error;
  }
}

export function atmIfText(bytes: readonly number[], originalLength: number, context: AtmContext): string {
  const r = new Reader(bytes);
  try {
    if (r.u8(0) === LLC_UI) return `${context.linkLevel ? 'CNLPID ' : ''}${context.iso(bytes.slice(1), originalLength - 1)}`;
    const header = r.u24(0);
    const uiHeader = (sap: number): number => (sap << 16) | (sap << 8) | LLC_UI;
    let offset = 0;
    let text = '';
    if (header !== uiHeader(SAP_SNAP) && header !== uiHeader(SAP_ISONS) && header !== uiHeader(SAP_IP)) {
      if (context.linkLevel) text += `${hex(r.u32(0), 8)}${hex(r.u32(4), 8)} ${hex(r.u32(8), 8)}${hex(r.u32(12), 8)} `;
      if (!r.fits(0, 20)) throw new LongjmpTruncated();
      offset = 20;
    }
    return text + context.llc(bytes.slice(offset), originalLength - offset);
  } catch (error) {
    if (error instanceof Truncated) return ' [|atm]';
    throw error;
  }
}

export function atmIfConsumedBytes(bytes: readonly number[], originalLength: number, llcHeaderLength: (bytes: readonly number[], length: number) => number): number {
  if (bytes.length === 0) return 0;
  if (bytes[0] === LLC_UI) return 1;
  if (bytes.length < 3) return 0;
  const header = (bytes[0] << 16) | (bytes[1] << 8) | bytes[2];
  const uiHeader = (sap: number): number => (sap << 16) | (sap << 8) | LLC_UI;
  const covered = header !== uiHeader(SAP_SNAP) && header !== uiHeader(SAP_ISONS) && header !== uiHeader(SAP_IP);
  if (covered && bytes.length < 20) return 0;
  const offset = covered ? 20 : 0;
  return offset + llcHeaderLength(bytes.slice(offset), originalLength - offset);
}

export function sunatmIfText(bytes: readonly number[], originalLength: number, context: AtmContext): string {
  const r = new Reader(bytes);
  let text = '';
  try {
    text = context.linkLevel ? ((r.u8(0) & 0x80) !== 0 ? 'Tx: ' : 'Rx: ') : '';
    const protocol = r.u8(0) & 0x0f;
    const trafficType = protocol === 0x01 ? ATM_LANE : protocol === 0x02 ? ATM_LLC : ATM_UNKNOWN;
    const vpi = r.u8(1);
    const vci = r.u16(2);
    return text + atmPrint(vpi, vci, trafficType, bytes.slice(4), originalLength - 4, context);
  } catch (error) {
    if (error instanceof Truncated) return `${text} [|sunatm]`;
    throw error;
  }
}

const CLASSICAL_IP_LLC: readonly number[] = [0xaa, 0xaa, 0x03, 0x00, 0x00, 0x00];

export function cipIfText(bytes: readonly number[], originalLength: number, context: AtmContext): string {
  const prefix = context.linkLevel ? `${originalLength}: ` : '';
  if (bytes.length < CLASSICAL_IP_LLC.length) {
    signalLongjmp();
    return `${prefix} [|cip]`;
  }
  if (CLASSICAL_IP_LLC.every((byte, index) => bytes[index] === byte)) return prefix + context.llc(bytes, originalLength);
  return prefix + context.ip(bytes, originalLength);
}

export function unknownDump(bytes: readonly number[]): string {
  return hexPrintLines(bytes, '\n\t');
}

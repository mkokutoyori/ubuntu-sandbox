import { ouiName } from './TcpdumpOui';
import { tcpdumpBuild } from './TcpdumpBuild';
import type { CaptureFrame } from './CaptureFrame';
import { hexAndAsciiLines } from './TcpdumpHex';
import { ETHERTYPE_NAMES } from './TcpdumpTokens';

const STP_LLC_BYTES = 3;
const SNAP_LLC_BYTES = 8;
const STP_SAP = 0x42;
const OSI_SAP = 0xfe;
const SNAP_SAP = 0xaa;
const CISCO_PID_NAMES: Readonly<Record<number, string>> = { 0x2000: 'CDP', 0x2003: 'VTP', 0x2004: 'DTP', 0x0111: 'UDLD', 0x010b: 'PVST' };

export interface Ieee8023Payload {
  readonly lengthField: number;
  readonly llcBytes: number;
  readonly declaredBytes: number;
  readonly payload: number[];
}

export function ieee8023(frame: CaptureFrame): Ieee8023Payload {
  const sapAt = frame.rawLinkOffset - STP_LLC_BYTES;
  const sap = frame.raw[sapAt];
  const llcBytes = (sap === STP_SAP || sap === OSI_SAP) && frame.raw[sapAt + 1] === sap ? STP_LLC_BYTES : SNAP_LLC_BYTES;
  const lengthAt = frame.rawLinkOffset - llcBytes - 2;
  const lengthField = (frame.raw[lengthAt] << 8) | frame.raw[lengthAt + 1];
  return {
    lengthField,
    llcBytes,
    declaredBytes: lengthField - llcBytes,
    payload: Array.from(frame.raw.slice(frame.rawLinkOffset, frame.rawLinkOffset + lengthField - llcBytes)),
  };
}

export function llcDescription(frame: CaptureFrame, payloadLength: number): string {
  const { llcBytes } = ieee8023(frame);
  if (llcBytes === STP_LLC_BYTES) {
    return frame.raw[frame.rawLinkOffset - STP_LLC_BYTES] === OSI_SAP
      ? 'LLC, dsap OSI (0xfe) Individual, ssap OSI (0xfe) Command, ctrl 0x03: '
      : 'LLC, dsap STP (0x42) Individual, ssap STP (0x42) Command, ctrl 0x03: ';
  }
  const pid = (frame.raw[frame.rawLinkOffset - 2] << 8) | frame.raw[frame.rawLinkOffset - 1];
  const oui = (frame.raw[frame.rawLinkOffset - 5] << 16) | (frame.raw[frame.rawLinkOffset - 4] << 8) | frame.raw[frame.rawLinkOffset - 3];
  const protocol = CISCO_PID_NAMES[pid] ?? 'Unknown';
  const owner = ouiName(oui) ?? 'Unknown';
  return `LLC, dsap SNAP (0x${SNAP_SAP.toString(16)}) Individual, ssap SNAP (0x${SNAP_SAP.toString(16)}) Command, ctrl 0x03: `
    + `oui ${owner} (0x${oui.toString(16).padStart(6, '0')}), pid ${protocol} (0x${pid.toString(16).padStart(4, '0')}), length ${payloadLength}: `;
}

export interface LlcContext {
  readonly linkLevel: boolean;
  readonly hexSuppressed: boolean;
  readonly source: string | null;
  readonly destination: string | null;
  ethertype(ethertype: number, bytes: readonly number[], length: number): string | null;
  ip(bytes: readonly number[], length: number): string;
  stp(bytes: readonly number[], length: number): string;
  ipx(bytes: readonly number[], length: number): string;
  iso(bytes: readonly number[], length: number): string;
  netbeui(control: number, bytes: readonly number[], length: number): string;
  cisco(pid: number, bytes: readonly number[], length: number): string | null;
  bridgedEthernet(bytes: readonly number[], length: number): string;
}

export interface LlcResult {
  readonly text: string;
  readonly headerLength: number;
}

const SAP_NETBEUI = 0xf0;
const LLC_IG = 0x01;
const LLC_GSAP = 0x01;
const LLC_U_FMT = 0x03;
const LLC_S_FMT = 0x01;
const LLC_U_POLL = 0x10;
const LLC_IS_POLL = 0x0100;
const LLC_XID_FI = 0x81;
const LLC_UI = 0x03;
const LLC_XID = 0xaf;
const SAP_GLOBAL = 0xff;
const SAP_IP = 0x06;
const SAP_8021D = 0x42;
const SAP_IPX = 0xe0;
const SAP_ISONS = 0xfe;
const LLC_SAP_NAMES: Readonly<Record<number, string>> = {
  0x00: 'Null', 0xff: 'Global', 0x02: '802.1B I', 0x03: '802.1B G', 0x06: 'IP', 0x04: 'SNA', 0x0e: 'ProWay NM', 0x42: 'STP', 0x4e: 'RS511',
  0x7e: 'ISO8208', 0x8e: 'ProWay', 0xaa: 'SNAP', 0xe0: 'IPX', 0xf0: 'NetBeui', 0xfe: 'OSI',
};
const LLC_COMMANDS: Readonly<Record<number, string>> = { 0x03: 'ui', 0xe3: 'test', 0xaf: 'xid', 0x63: 'ua', 0x43: 'disc', 0x0f: 'dm', 0x6f: 'sabme', 0x87: 'frmr' };
const LLC_FLAGS: Readonly<Record<number, string>> = { 0: 'Command', 1: 'Response', 0x10: 'Poll', 0x11: 'Final', 0x0100: 'Poll', 0x0101: 'Final' };
const LLC_SUPERVISORY: Readonly<Record<number, string>> = { 0: 'Receiver Ready', 1: 'Receiver not Ready', 2: 'Reject' };
const CISCO_PROTOCOLS: Readonly<Record<number, string>> = { 0x2000: 'CDP', 0x2003: 'VTP', 0x2004: 'DTP', 0x0111: 'UDLD', 0x010b: 'PVST', 0x010c: 'VLAN Bridge' };
const BRIDGED_PROTOCOLS: Readonly<Record<number, string>> = {
  0x0001: 'Ethernet + FCS', 0x0007: 'Ethernet w/o FCS', 0x0002: '802.4 + FCS', 0x0008: '802.4 w/o FCS', 0x0003: 'Token Ring + FCS', 0x0009: 'Token Ring w/o FCS',
  0x0004: 'FDDI + FCS', 0x000a: 'FDDI w/o FCS', 0x0005: '802.6 + FCS', 0x000b: '802.6 w/o FCS', 0x000e: 'BPDU',
};
const OUI_ENCAP_ETHER = 0x000000;
const OUI_CISCO = 0x00000c;
const OUI_CISCO_90 = 0x0000f8;
const OUI_RFC2684 = 0x0080c2;
const OUI_APPLETALK = 0x080007;
const ETHERTYPE_ATALK = 0x809b;
const PID_ETHERNET_FCS = 0x0001;
const PID_ETHERNET_NOFCS = 0x0007;
const PID_BPDU = 0x000e;

function dumpOf(bytes: readonly number[], context: LlcContext): string {
  return bytes.length === 0 || context.hexSuppressed ? '' : hexAndAsciiLines(bytes, '\n\t');
}

function twoDigits(value: number): string {
  return value.toString(16).padStart(2, '0');
}

function protocolOfOui(oui: number): Readonly<Record<number, string>> {
  if (oui === OUI_ENCAP_ETHER || oui === OUI_CISCO_90 || oui === OUI_APPLETALK) return ETHERTYPE_NAMES;
  if (oui === OUI_CISCO) return CISCO_PROTOCOLS;
  if (oui === OUI_RFC2684) return BRIDGED_PROTOCOLS;
  return {};
}

function snapPrint(bytes: readonly number[], length: number, context: LlcContext, bridgePad: number): { text: string; handled: boolean } {
  if (bytes.length < 5 || length < 5) return { text: ' [|snap]', handled: true };
  const organization = (bytes[0] << 16) | (bytes[1] << 8) | bytes[2];
  const et = (bytes[3] << 8) | bytes[4];
  let text = '';
  if (context.linkLevel) {
    text += `oui ${ouiName(organization) ?? 'Unknown'} (0x${organization.toString(16).padStart(6, '0')}), ${organization === OUI_ENCAP_ETHER ? 'ethertype' : 'pid'} ${protocolOfOui(organization)[et] ?? 'Unknown'} (0x${et.toString(16).padStart(4, '0')}), length ${length - 5}: `;
  }
  const body = bytes.slice(5);
  const bodyLength = length - 5;
  if (organization === OUI_ENCAP_ETHER || organization === OUI_CISCO_90 || (organization === OUI_APPLETALK && et === ETHERTYPE_ATALK)) {
    const printed = context.ethertype(et, body, bodyLength);
    if (printed !== null) return { text: text + printed, handled: true };
  } else if (organization === OUI_CISCO) {
    const printed = context.cisco(et, body, bodyLength);
    if (printed !== null) return { text: text + printed, handled: true };
  } else if (organization === OUI_RFC2684) {
    if (et === PID_ETHERNET_FCS || et === PID_ETHERNET_NOFCS) {
      if (body.length < bridgePad) return { text: `${text} [|snap]`, handled: true };
      return { text: text + context.bridgedEthernet(body.slice(bridgePad), bodyLength - bridgePad), handled: true };
    }
    if (et === PID_BPDU) return { text: text + context.stp(body, bodyLength), handled: true };
  }
  if (!context.linkLevel) {
    if (context.source !== null && context.destination !== null) text += `${context.source} > ${context.destination} `;
    if (organization === OUI_ENCAP_ETHER) text += `SNAP, ethertype ${ETHERTYPE_NAMES[et] ?? 'Unknown'} (0x${et.toString(16).padStart(4, '0')}), length ${bodyLength}: `;
    else text += `SNAP, oui ${ouiName(organization) ?? 'Unknown'} (0x${organization.toString(16).padStart(6, '0')}), pid ${protocolOfOui(organization)[et] ?? 'Unknown'} (0x${et.toString(16).padStart(4, '0')}), length ${bodyLength}: `;
  }
  return { text, handled: false };
}

export function snapText(bytes: readonly number[], length: number, context: LlcContext): { text: string; handled: boolean } {
  return snapPrint(bytes, length, context, 0);
}

export function llcPrint(bytes: readonly number[], length: number, context: LlcContext): LlcResult {
  const caplen = bytes.length;
  if (caplen < 3 || length < 3) return { text: ` [|llc]${dumpOf(bytes, context)}`, headerLength: Math.min(caplen, length) };
  const dsapField = bytes[0];
  const ssapField = bytes[1];
  let control = bytes[2];
  let isU = true;
  let headerLength = 3;
  if ((control & LLC_U_FMT) !== LLC_U_FMT) {
    if (caplen < 4 || length < 4) return { text: ` [|llc]${dumpOf(bytes, context)}`, headerLength: Math.min(caplen, length) };
    control = bytes[2] | (bytes[3] << 8);
    isU = false;
    headerLength = 4;
  }
  if (ssapField === SAP_GLOBAL && dsapField === SAP_GLOBAL) {
    return { text: (context.linkLevel ? 'IPX 802.3: ' : '') + context.ipx(bytes, length), headerLength: 0 };
  }
  const dsap = dsapField & ~LLC_IG;
  const ssap = ssapField & ~LLC_GSAP;
  let text = '';
  if (context.linkLevel) {
    text += `LLC, dsap ${LLC_SAP_NAMES[dsap] ?? 'Unknown'} (0x${twoDigits(dsap)}) ${(dsapField & LLC_IG) !== 0 ? 'Group' : 'Individual'}, ssap ${LLC_SAP_NAMES[ssap] ?? 'Unknown'} (0x${twoDigits(ssap)}) ${LLC_FLAGS[ssapField & LLC_GSAP] ?? 'Unknown'}`;
    text += isU ? `, ctrl 0x${twoDigits(control)}: ` : `, ctrl 0x${control.toString(16).padStart(4, '0')}: `;
  }
  const body = bytes.slice(headerLength);
  const bodyLength = length - headerLength;
  if (ssap === 0xaa && dsap === 0xaa && control === LLC_UI) {
    const snap = snapPrint(body, bodyLength, context, 2);
    return { text: text + snap.text, headerLength: snap.handled ? headerLength + 5 : -(headerLength + 5) };
  }
  if (ssap === SAP_8021D && dsap === SAP_8021D && control === LLC_UI) return { text: text + context.stp(body, bodyLength), headerLength };
  if (ssap === SAP_IP && dsap === SAP_IP && control === LLC_UI) return { text: text + context.ip(body, bodyLength), headerLength };
  if (ssap === SAP_IPX && dsap === SAP_IPX && control === LLC_UI) return { text: text + (context.linkLevel ? 'IPX 802.2: ' : '') + context.ipx(body, bodyLength), headerLength };
  if (tcpdumpBuild.smb && ssap === SAP_NETBEUI && dsap === SAP_NETBEUI && ((control & LLC_S_FMT) === 0 || control === LLC_U_FMT)) return { text: text + context.netbeui(control, body, bodyLength), headerLength };
  if (ssap === SAP_ISONS && dsap === SAP_ISONS && control === LLC_UI) return { text: text + context.iso(body, bodyLength), headerLength };
  if (!context.linkLevel) {
    const dsapName = LLC_SAP_NAMES[dsap] ?? `Unknown DSAP 0x${dsap.toString(16)}`;
    const ssapName = LLC_SAP_NAMES[ssap] ?? `Unknown SSAP 0x${ssap.toString(16)}`;
    const haveAddresses = context.source !== null && context.destination !== null;
    if (ssap === dsap) text += haveAddresses ? `${context.source} > ${context.destination} ${dsapName} ` : `${dsapName} `;
    else text += haveAddresses ? `${context.source} ${ssapName} > ${context.destination} ${dsapName} ` : `${ssapName} > ${dsapName} `;
  }
  if (isU) {
    const command = control & 0xef;
    const flag = LLC_FLAGS[(ssapField & LLC_GSAP) | (control & LLC_U_POLL)] ?? '?';
    text += `Unnumbered, ${LLC_COMMANDS[command] ?? twoDigits(command)}, Flags [${flag}], length ${bodyLength + headerLength}`;
    if ((control & ~LLC_U_POLL) === LLC_XID) {
      if (bodyLength === 0) return { text, headerLength };
      if (body.length < 1) return { text: `${text} [|llc]`, headerLength };
      if (body[0] === LLC_XID_FI) {
        if (body.length < 3 || bodyLength < 3) return { text: `${text} [|llc]${dumpOf(body, context)}`, headerLength };
        return { text: `${text}: ${twoDigits(body[1])} ${twoDigits(body[2])}`, headerLength };
      }
    }
  } else if ((control & LLC_S_FMT) === LLC_S_FMT) {
    const flag = LLC_FLAGS[(ssapField & LLC_GSAP) | (control & LLC_IS_POLL)] ?? '?';
    text += `Supervisory, ${LLC_SUPERVISORY[(control >> 2) & 3] ?? '?'}, rcv seq ${(control >> 9) & 0x7f}, Flags [${flag}], length ${bodyLength + headerLength}`;
    return { text, headerLength };
  } else {
    const flag = LLC_FLAGS[(ssapField & LLC_GSAP) | (control & LLC_IS_POLL)] ?? '?';
    text += `Information, send seq ${(control >> 1) & 0x7f}, rcv seq ${(control >> 9) & 0x7f}, Flags [${flag}], length ${bodyLength + headerLength}`;
  }
  return { text, headerLength: -headerLength };
}

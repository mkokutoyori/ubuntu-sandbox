import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import {
  decodePcap, encodePcapHeader, encodePcapRecord, linkTypeName, linkTypeNumber, type PcapRecord, type PcapWriteRecord,
} from '@/network/capture/pcap/PcapFile';
import { decodeCapturedBytes, type CaptureDirection, type CaptureFrame } from './CaptureFrame';
import {
  bsdEtherTypeOf, bsdFamilyHeaderBytes, bsdFamilyOf, bsdOriginalLength, isBsdLink, type BsdLinkType,
} from './TcpdumpBsdLink';
import { nflogEtherType, nflogParse } from './TcpdumpNflog';
import { IPOIB_HEADER_BYTES, ipoibParse } from './TcpdumpIpoib';
import { SYMANTEC_HEADER_BYTES, symantecParse } from './TcpdumpSymantec';
import { IPNET_HEADER_BYTES, ipnetEtherType, ipnetParse } from './TcpdumpIpnet';
import { ENC_HEADER_BYTES, encEtherType, encParse } from './TcpdumpEnc';
import { C_PRINTER_LINK_TYPES, printedAs } from './TcpdumpPrinterTable';
import { JUNIPER_LINK_TYPES } from './TcpdumpJuniper';
import { pflogEtherType, pflogParse } from './TcpdumpPflog';
import { AP1394_HEADER_BYTES, ap1394Parse } from './TcpdumpAp1394';
import type { UsbFormat } from './TcpdumpUsb';
import { SLIP_HEADER_BYTES, slipParse } from './TcpdumpSlip';
import { ARISTA_ETHERTYPE, aristaParse, aristaRemovedBytes } from './TcpdumpArista';
import { chdlcParse, chdlcPayloadFrame } from './TcpdumpChdlc';
import { switchTagLength, type SwitchTagKind } from './TcpdumpDsa';
import { MONITOR_HEADER_BYTES } from './TcpdumpVsock';
import { ieee802154ConsumedBytes } from './TcpdumpIeee802154';
import {
  SLL2_HEADER_LENGTH, SLL_HEADER_LENGTH, cookedInterfacesOf, cookedLength, cookedRecordBytes, type CookedInterfaces,
} from './TcpdumpFormat';

export interface CapturedInterface {
  name: string;
  index: number;
  mac: string | null;
}

export interface CaptureFileHeader {
  linkType: string;
  snaplen: number;
  interfaces: readonly CapturedInterface[];
  nanosecond?: boolean;
}

export interface CaptureFile {
  header: CaptureFileHeader & { linkTypeNumber: number; linkTypeKnown: boolean; nanosecond: boolean };
  frames: CaptureFrame[];
  failure: string | null;
}

export type CaptureFileRead =
  | { kind: 'unreadable'; message: string }
  | { kind: 'file'; file: CaptureFile };

export interface CaptureFileContext {
  interfaces: readonly CapturedInterface[];
}

const DEFAULT_HEADER: CaptureFileHeader = { linkType: 'EN10MB', snaplen: 262144, interfaces: [] };
const ETHERNET_LINK_TYPE = 'EN10MB';
const ETHERNET_HEADER_BYTES = 14;
export const ASSIGNED_LINK_TYPES_FIRST = 104;
export const ASSIGNED_LINK_TYPES_LAST = 289;
const DLT_ATM_CLIP = 19;
const LINKTYPE_ATM_CLIP = 106;
const COOKED_PACKET_TYPE = { host: 0, broadcast: 1, multicast: 2, otherHost: 3, outgoing: 4 } as const;
const BROADCAST_MAC = [0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
const MULTICAST_MAC = [0x01, 0x00, 0x5e, 0x00, 0x00, 0x00];
const UNKNOWN_MAC = [0, 0, 0, 0, 0, 0];
const NO_ETHERTYPE = 0xffff;
const OTHER_HOST_MAC = [0x02, 0, 0, 0, 0, 0xff];

function micros(frame: CaptureFrame): number {
  return Math.floor(frame.atMicros ?? frame.at.getTime() * 1000);
}

function recordOf(frame: CaptureFrame, header: CaptureFileHeader, cooked: CookedInterfaces | null): PcapWriteRecord {
  const microsecond = micros(frame);
  const wholeMicros = frame.subsecondMicros ?? microsecond % 1_000_000;
  const subsecond = header.nanosecond === true ? wholeMicros * 1000 + (frame.atSubMicroNanos ?? 0) : wholeMicros;
  const bsd = isBsdLink(header.linkType);
  const bytes = bsd ? [...(frame.linkBytes ?? []), ...frame.raw.slice(frame.rawLinkOffset)]
    : cooked === null ? frame.raw : cookedRecordBytes(frame, cooked);
  const originalLength = bsd ? bsdOriginalLength(frame) : cooked === null ? frame.length : cookedLength(frame, cooked);
  const padded = bytes.length >= originalLength ? bytes : [...bytes, ...new Array<number>(originalLength - bytes.length).fill(0)];
  return {
    seconds: Math.floor(microsecond / 1_000_000),
    subsecond,
    originalLength,
    data: Uint8Array.from(padded.slice(0, header.snaplen)),
  };
}

export class CaptureFileBuffer {
  private text: string;
  private readonly cooked: CookedInterfaces | null;

  constructor(private readonly header: CaptureFileHeader = DEFAULT_HEADER) {
    this.cooked = cookedInterfacesOf(header.linkType, header.interfaces);
    this.text = bytesToFileText(encodePcapHeader({
      linkType: linkTypeNumber(header.linkType) ?? 1, snaplen: header.snaplen, nanosecond: header.nanosecond === true,
    }));
  }

  append(frame: CaptureFrame): void {
    this.text += bytesToFileText(encodePcapRecord(recordOf(frame, this.header, this.cooked)));
  }

  content(): string {
    return this.text;
  }
}

export function serializeCaptureFile(
  frames: readonly CaptureFrame[], header: CaptureFileHeader = DEFAULT_HEADER,
): string {
  const buffer = new CaptureFileBuffer(header);
  for (const frame of frames) buffer.append(frame);
  return buffer.content();
}

function u16(bytes: Uint8Array, at: number): number {
  return (bytes[at] << 8) | bytes[at + 1];
}

function u32(bytes: Uint8Array, at: number): number {
  return ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
}

interface Instant {
  at: Date;
  atMicros: number;
  atSubMicroNanos: number;
  subsecondMicros?: number;
}

function instantOf(record: PcapRecord, nanosecond: boolean): Instant {
  const microsecond = Math.floor(nanosecond ? record.subsecond / 1000 : record.subsecond);
  const beyondSecond = microsecond >= 1_000_000;
  return {
    at: new Date(record.seconds * 1000 + (beyondSecond ? 0 : Math.floor(microsecond / 1000))),
    atMicros: record.seconds * 1_000_000 + (beyondSecond ? 0 : microsecond),
    atSubMicroNanos: nanosecond ? record.subsecond % 1000 : 0,
    ...(beyondSecond ? { subsecondMicros: microsecond } : {}),
  };
}

function stamped(frame: CaptureFrame | null, instant: Instant): CaptureFrame | null {
  if (frame !== null) {
    frame.atSubMicroNanos = instant.atSubMicroNanos;
    if (instant.subsecondMicros !== undefined) frame.subsecondMicros = instant.subsecondMicros;
  }
  return frame;
}

function truncatedLinkFrame(record: PcapRecord, instant: Instant): CaptureFrame {
  const frame = decodeCapturedBytes(new Uint8Array(ETHERNET_HEADER_BYTES), record.originalLength, '', 'in', instant.at, instant.atMicros)!;
  frame.raw = Array.from(record.data);
  frame.truncatedLink = true;
  return frame;
}

function cookedFrame(
  record: PcapRecord, version: 1 | 2, instant: Instant, context: CaptureFileContext,
): CaptureFrame | null {
  const headerBytes = version === 1 ? SLL_HEADER_LENGTH : SLL2_HEADER_LENGTH;
  if (record.data.length < headerBytes) return null;
  const data = record.data;
  const packetType = version === 1 ? u16(data, 0) : data[10];
  const addressLength = version === 1 ? u16(data, 4) : data[11];
  const addressAt = version === 1 ? 6 : 12;
  const protocol = version === 1 ? u16(data, 14) : u16(data, 0);
  const ifindex = version === 2 ? u32(data, 4) : undefined;
  const iface = ifindex === undefined ? '' : context.interfaces.find((entry) => entry.index === ifindex)?.name ?? '?';
  const own = context.interfaces.find((entry) => entry.name === iface)?.mac ?? null;
  const ownBytes = own === null ? UNKNOWN_MAC : own.split(':').map((part) => parseInt(part, 16));
  const destination = packetType === COOKED_PACKET_TYPE.broadcast ? BROADCAST_MAC
    : packetType === COOKED_PACKET_TYPE.multicast ? MULTICAST_MAC
      : packetType === COOKED_PACKET_TYPE.otherHost ? OTHER_HOST_MAC
        : packetType === COOKED_PACKET_TYPE.host ? ownBytes : UNKNOWN_MAC;
  const source = addressLength === 6 ? Array.from(data.subarray(addressAt, addressAt + 6)) : UNKNOWN_MAC;
  const ethernet = Uint8Array.from([...destination, ...source, protocol >> 8, protocol & 0xff, ...data.subarray(headerBytes)]);
  const direction: CaptureDirection = packetType === COOKED_PACKET_TYPE.outgoing ? 'out' : 'in';
  const frame = decodeCapturedBytes(
    ethernet, Math.max(ETHERNET_HEADER_BYTES, record.originalLength - headerBytes + ETHERNET_HEADER_BYTES),
    iface, direction, instant.at, instant.atMicros,
  );
  if (frame === null) return null;
  frame.linkType = version === 1 ? 'LINUX_SLL' : 'LINUX_SLL2';
  frame.cookedAddressLength = addressLength;
  if (ifindex !== undefined) frame.ifindex = ifindex;
  return frame;
}

function loopbackFrame(record: PcapRecord, linkType: BsdLinkType, instant: Instant): CaptureFrame | null {
  const headerBytes = bsdFamilyHeaderBytes(linkType);
  if (record.data.length < headerBytes || (linkType === 'RAW' && record.data.length === 0)) {
    const cut = truncatedLinkFrame(record, instant);
    cut.linkType = linkType;
    cut.bsdFamily = 0;
    cut.linkBytes = [];
    cut.rawLinkOffset = 0;
    cut.length = record.originalLength + ETHERNET_HEADER_BYTES;
    return cut;
  }
  const family = linkType === 'RAW' ? 0 : bsdFamilyOf(linkType, record.data);
  const network = record.data.subarray(headerBytes);
  const etherType = bsdEtherTypeOf(linkType, family, network.length === 0 ? null : network[0]);
  const ethernet = Uint8Array.from([...UNKNOWN_MAC, ...UNKNOWN_MAC, (etherType ?? NO_ETHERTYPE) >> 8, (etherType ?? NO_ETHERTYPE) & 0xff, ...network]);
  const wireLength = Math.max(ETHERNET_HEADER_BYTES, record.originalLength - headerBytes + ETHERNET_HEADER_BYTES);
  const frame = decodeCapturedBytes(ethernet, wireLength, '', 'in', instant.at, instant.atMicros);
  if (frame === null) return null;
  frame.linkType = linkType;
  frame.bsdFamily = family;
  frame.linkBytes = Array.from(record.data.subarray(0, headerBytes));
  if (linkType === 'RAW' && etherType === null) frame.rawIpVersion = network[0] >> 4;
  return frame;
}

function nflogFrame(record: PcapRecord, instant: Instant): CaptureFrame | null {
  const meta = nflogParse(record.data, record.originalLength);
  if (meta.state !== 'ok') {
    const cut = truncatedLinkFrame(record, instant);
    cut.linkType = 'NFLOG';
    cut.nflog = meta;
    cut.linkBytes = [];
    cut.rawLinkOffset = 0;
    return cut;
  }
  const network = record.data.subarray(meta.headerBytes);
  const etherType = nflogEtherType(meta.family);
  const ethernet = Uint8Array.from([...UNKNOWN_MAC, ...UNKNOWN_MAC, (etherType ?? NO_ETHERTYPE) >> 8, (etherType ?? NO_ETHERTYPE) & 0xff, ...network]);
  const wireLength = Math.max(ETHERNET_HEADER_BYTES, record.originalLength - meta.headerBytes + ETHERNET_HEADER_BYTES);
  const frame = decodeCapturedBytes(ethernet, wireLength, '', 'in', instant.at, instant.atMicros);
  if (frame === null) return null;
  frame.linkType = 'NFLOG';
  frame.nflog = meta;
  frame.linkBytes = Array.from(record.data.subarray(0, meta.headerBytes));
  return frame;
}

function prependedTagFrame(record: PcapRecord, instant: Instant): CaptureFrame | null {
  const tagBytes = switchTagLength('brcm-prepend');
  const data = record.data;
  if (data.length < tagBytes + ETHERNET_HEADER_BYTES) {
    const cut = truncatedLinkFrame(record, instant);
    cut.switchTag = { kind: 'brcm-prepend', bytes: [], cut: data.length < tagBytes };
    return cut;
  }
  const frame = decodeCapturedBytes(data.subarray(tagBytes), record.originalLength - tagBytes, '', 'in', instant.at, instant.atMicros);
  if (frame !== null) frame.switchTag = { kind: 'brcm-prepend', bytes: Array.from(data.subarray(0, tagBytes)), cut: false };
  return frame;
}

function switchTagFrame(record: PcapRecord, kind: SwitchTagKind, instant: Instant): CaptureFrame | null {
  const tagBytes = switchTagLength(kind);
  const data = record.data;
  if (data.length < ETHERNET_HEADER_BYTES + tagBytes) {
    const cut = truncatedLinkFrame(record, instant);
    cut.switchTag = { kind, bytes: [], cut: true };
    return cut;
  }
  const ethernet = Uint8Array.from([...data.subarray(0, 12), ...data.subarray(12 + tagBytes)]);
  const frame = decodeCapturedBytes(ethernet, record.originalLength - tagBytes, '', 'in', instant.at, instant.atMicros);
  if (frame === null) return null;
  frame.switchTag = { kind, bytes: Array.from(data.subarray(12, 12 + tagBytes)), cut: false };
  return frame;
}

function chdlcFrame(record: PcapRecord, instant: Instant): CaptureFrame | null {
  const meta = chdlcParse(record.data, record.originalLength);
  if (meta.cut) {
    const cut = truncatedLinkFrame(record, instant);
    cut.linkType = 'C_HDLC';
    cut.chdlc = meta;
    cut.linkBytes = [];
    cut.rawLinkOffset = 0;
    cut.consumedLinkBytes = record.data.length;
    return cut;
  }
  return chdlcPayloadFrame(record.data, meta, instant.at, instant.atMicros);
}

function usbFrame(record: PcapRecord, instant: Instant, linkType: string, format: UsbFormat): CaptureFrame {
  const frame = truncatedLinkFrame(record, instant);
  frame.linkType = linkType;
  frame.usb = { format, bytes: Array.from(record.data) };
  return frame;
}

function bluetoothFrame(record: PcapRecord, instant: Instant): CaptureFrame {
  const frame = truncatedLinkFrame(record, instant);
  frame.linkType = 'BLUETOOTH_HCI_H4_WITH_PHDR';
  frame.bluetooth = { bytes: Array.from(record.data), originalLength: record.originalLength };
  return frame;
}

function ieee802154Frame(record: PcapRecord, instant: Instant, linkType: string, tap: boolean): CaptureFrame {
  const frame = truncatedLinkFrame(record, instant);
  frame.linkType = linkType;
  frame.ieee802154 = { bytes: Array.from(record.data), tap };
  frame.consumedLinkBytes = ieee802154ConsumedBytes(frame.ieee802154.bytes, tap);
  return frame;
}

function unsupportedFrame(record: PcapRecord, instant: Instant, linkType: string): CaptureFrame {
  const frame = truncatedLinkFrame(record, instant);
  frame.linkType = linkType;
  frame.unsupported = { bytes: Array.from(record.data) };
  frame.consumedLinkBytes = 0;
  return frame;
}

function pppFrame(record: PcapRecord, instant: Instant, linkType: string, hdlc: boolean): CaptureFrame {
  const frame = truncatedLinkFrame(record, instant);
  frame.linkType = linkType;
  frame.ppp = { bytes: Array.from(record.data), originalLength: record.originalLength, hdlc };
  return frame;
}

function juniperFrame(record: PcapRecord, instant: Instant, linkType: string, pictype: number): CaptureFrame {
  const frame = truncatedLinkFrame(record, instant);
  frame.linkType = linkType;
  frame.juniper = { bytes: Array.from(record.data), originalLength: record.originalLength, pictype };
  return frame;
}

function encapFrame(record: PcapRecord, instant: Instant, linkType: string, kind: 'ppi' | 'pktap'): CaptureFrame {
  const frame = truncatedLinkFrame(record, instant);
  frame.linkType = linkType;
  frame.encap = { bytes: Array.from(record.data), originalLength: record.originalLength, kind };
  return frame;
}

export function nestedLinkFrame(linkType: string, bytes: readonly number[], originalLength: number): CaptureFrame | null {
  const record: PcapRecord = { seconds: 0, subsecond: 0, capturedLength: bytes.length, originalLength, data: Uint8Array.from(bytes) };
  return frameOf(record, linkType, false, { interfaces: [] });
}

function frameRelayFrame(record: PcapRecord, instant: Instant, linkType: string, mfr: boolean): CaptureFrame {
  const frame = truncatedLinkFrame(record, instant);
  frame.linkType = linkType;
  frame.fr = { bytes: Array.from(record.data), originalLength: record.originalLength, mfr };
  return frame;
}

function atmFrame(record: PcapRecord, instant: Instant, linkType: string, kind: 'rfc1483' | 'clip' | 'sun'): CaptureFrame {
  const frame = truncatedLinkFrame(record, instant);
  frame.linkType = linkType;
  frame.atm = { bytes: Array.from(record.data), originalLength: record.originalLength, kind };
  return frame;
}

function wlanFrame(record: PcapRecord, instant: Instant, linkType: string, kind: 'plain' | 'radiotap' | 'avs' | 'prism'): CaptureFrame {
  const frame = truncatedLinkFrame(record, instant);
  frame.linkType = linkType;
  frame.wlan = { bytes: Array.from(record.data), originalLength: record.originalLength, kind };
  return frame;
}

function lanFrame(record: PcapRecord, instant: Instant, linkType: string, kind: 'fddi' | 'token' | 'arcnet' | 'arcnet-linux' | 'ltalk' | 'ipfc'): CaptureFrame {
  const frame = truncatedLinkFrame(record, instant);
  frame.linkType = linkType;
  frame.lan = { bytes: Array.from(record.data), originalLength: record.originalLength, kind };
  return frame;
}

function vsockFrame(record: PcapRecord, instant: Instant): CaptureFrame {
  const frame = truncatedLinkFrame(record, instant);
  frame.linkType = 'VSOCK';
  frame.vsock = { bytes: Array.from(record.data) };
  frame.consumedLinkBytes = Math.min(MONITOR_HEADER_BYTES, record.data.length);
  return frame;
}

function wrappedEthernetFrame(
  record: PcapRecord, instant: Instant, linkType: string, headerBytes: number, etherType: number,
): CaptureFrame | null {
  const network = record.data.subarray(headerBytes);
  const ethernet = Uint8Array.from([...UNKNOWN_MAC, ...UNKNOWN_MAC, etherType >> 8, etherType & 0xff, ...network]);
  const wireLength = Math.max(ETHERNET_HEADER_BYTES, record.originalLength - headerBytes + ETHERNET_HEADER_BYTES);
  const frame = decodeCapturedBytes(ethernet, wireLength, '', 'in', instant.at, instant.atMicros);
  if (frame === null) return null;
  frame.linkType = linkType;
  frame.linkBytes = Array.from(record.data.subarray(0, headerBytes));
  return frame;
}

function cutLinkFrame(record: PcapRecord, instant: Instant, linkType: string): CaptureFrame {
  const cut = truncatedLinkFrame(record, instant);
  cut.linkType = linkType;
  cut.linkBytes = [];
  cut.rawLinkOffset = 0;
  return cut;
}

const PPPOE_HEADER_BYTES = 6;
const ETHERTYPE_PPPOE_DISCOVERY = 0x8863;
const ETHERTYPE_PPPOE_SESSION = 0x8864;

function pppEtherFrame(record: PcapRecord, instant: Instant): CaptureFrame | null {
  if (record.data.length < PPPOE_HEADER_BYTES) {
    const cut = cutLinkFrame(record, instant, 'PPP_ETHER');
    cut.linkBodyText = ` (length ${record.originalLength} < ${PPPOE_HEADER_BYTES}) (invalid)`;
    return cut;
  }
  const frame = wrappedEthernetFrame(record, instant, 'PPP_ETHER', 0, record.data[1] === 0 ? ETHERTYPE_PPPOE_SESSION : ETHERTYPE_PPPOE_DISCOVERY);
  if (frame !== null) frame.pppoeLink = true;
  return frame;
}

function netanalyzerFrame(record: PcapRecord, instant: Instant, linkType: string, skipped: number, protocol: string): CaptureFrame {
  const inner = record.data.length < skipped
    ? null
    : decodeCapturedBytes(record.data.subarray(skipped), Math.max(0, record.originalLength - skipped), '', 'in', instant.at, instant.atMicros);
  if (inner === null) {
    const cut = cutLinkFrame(record, instant, linkType);
    cut.linkBodyText = ` [|${protocol}]`;
    return cut;
  }
  inner.linkType = linkType;
  inner.linkBytes = Array.from(record.data.subarray(0, skipped));
  return inner;
}

function ipoibFrame(record: PcapRecord, instant: Instant): CaptureFrame | null {
  const meta = ipoibParse(record.data, record.originalLength);
  if (meta.cut) {
    const cut = cutLinkFrame(record, instant, 'IPOIB');
    cut.ipoib = meta;
    return cut;
  }
  const frame = wrappedEthernetFrame(record, instant, 'IPOIB', IPOIB_HEADER_BYTES, meta.etherType);
  if (frame !== null) frame.ipoib = meta;
  return frame;
}

function symantecFrame(record: PcapRecord, instant: Instant): CaptureFrame | null {
  const meta = symantecParse(record.data, record.originalLength);
  if (meta.cut) {
    const cut = cutLinkFrame(record, instant, 'SYMANTEC_FIREWALL');
    cut.symantec = meta;
    return cut;
  }
  const frame = wrappedEthernetFrame(record, instant, 'SYMANTEC_FIREWALL', SYMANTEC_HEADER_BYTES, meta.etherType);
  if (frame !== null) frame.symantec = meta;
  return frame;
}

function encFrame(record: PcapRecord, instant: Instant): CaptureFrame | null {
  const meta = encParse(record.data);
  if (meta.cut) {
    const cut = cutLinkFrame(record, instant, 'ENC');
    cut.enc = meta;
    return cut;
  }
  const frame = wrappedEthernetFrame(record, instant, 'ENC', ENC_HEADER_BYTES, encEtherType(meta));
  if (frame !== null) frame.enc = meta;
  return frame;
}

function pflogFrame(record: PcapRecord, instant: Instant): CaptureFrame | null {
  const meta = pflogParse(record.data);
  if (meta.status !== 'ok') {
    const cut = cutLinkFrame(record, instant, 'PFLOG');
    cut.pflog = meta;
    return cut;
  }
  const frame = wrappedEthernetFrame(record, instant, 'PFLOG', meta.headerBytes, pflogEtherType(meta));
  if (frame !== null) frame.pflog = meta;
  return frame;
}

function ap1394Frame(record: PcapRecord, instant: Instant): CaptureFrame | null {
  const meta = ap1394Parse(record.data, record.originalLength);
  if (meta.cut) {
    const cut = cutLinkFrame(record, instant, 'APPLE_IP_OVER_IEEE1394');
    cut.ap1394 = meta;
    return cut;
  }
  const frame = wrappedEthernetFrame(record, instant, 'APPLE_IP_OVER_IEEE1394', AP1394_HEADER_BYTES, meta.etherType);
  if (frame !== null) frame.ap1394 = meta;
  return frame;
}

function ipnetFrame(record: PcapRecord, instant: Instant): CaptureFrame | null {
  const meta = ipnetParse(record.data, record.originalLength);
  if (meta.cut) {
    const cut = cutLinkFrame(record, instant, 'IPNET');
    cut.ipnet = meta;
    return cut;
  }
  const frame = wrappedEthernetFrame(record, instant, 'IPNET', IPNET_HEADER_BYTES, ipnetEtherType(meta));
  if (frame !== null) frame.ipnet = meta;
  return frame;
}

function slipFrame(record: PcapRecord, instant: Instant, bsdos: boolean): CaptureFrame | null {
  const meta = slipParse(record.data, record.originalLength, bsdos);
  if (meta.cut) {
    const cut = truncatedLinkFrame(record, instant);
    cut.linkType = bsdos ? 'SLIP_BSDOS' : 'SLIP';
    cut.slip = meta;
    cut.linkBytes = [];
    cut.rawLinkOffset = 0;
    return cut;
  }
  const network = record.data.subarray(SLIP_HEADER_BYTES);
  const etherType = bsdos || meta.ipVersion === 4 ? 0x0800 : meta.ipVersion === 6 ? 0x86dd : NO_ETHERTYPE;
  const ethernet = Uint8Array.from([...UNKNOWN_MAC, ...UNKNOWN_MAC, etherType >> 8, etherType & 0xff, ...network]);
  const wireLength = Math.max(ETHERNET_HEADER_BYTES, record.originalLength - SLIP_HEADER_BYTES + ETHERNET_HEADER_BYTES);
  const frame = decodeCapturedBytes(ethernet, wireLength, '', 'in', instant.at, instant.atMicros);
  if (frame === null) return null;
  frame.linkType = bsdos ? 'SLIP_BSDOS' : 'SLIP';
  frame.slip = meta;
  frame.linkBytes = Array.from(record.data.subarray(0, SLIP_HEADER_BYTES));
  return frame;
}

function aristaFrame(record: PcapRecord, instant: Instant): CaptureFrame | null {
  const meta = aristaParse(Array.from(record.data.subarray(ETHERNET_HEADER_BYTES)), record.originalLength);
  if (meta.status !== 'ok') {
    const frame = decodeCapturedBytes(record.data, record.originalLength, '', 'in', instant.at, instant.atMicros);
    if (frame !== null) frame.arista = meta;
    return frame;
  }
  const removed = aristaRemovedBytes(meta);
  const ethernet = Uint8Array.from([...record.data.subarray(0, 12), ...record.data.subarray(ETHERNET_HEADER_BYTES - 2 + removed)]);
  const frame = decodeCapturedBytes(ethernet, record.originalLength - removed, '', 'in', instant.at, instant.atMicros);
  if (frame !== null) {
    frame.arista = meta;
    frame.aristaRecord = Array.from(record.data);
  }
  return frame;
}

function invalidHeaderText(record: PcapRecord): string | null {
  const reasons: string[] = [];
  if (record.capturedLength === 0) reasons.push('caplen==0');
  if (record.originalLength === 0) reasons.push('len==0');
  else if (record.originalLength < record.capturedLength) reasons.push(`len(${record.originalLength}) < caplen(${record.capturedLength})`);
  return reasons.length === 0 ? null : `[Invalid header: ${reasons.join(', ')}]`;
}

function frameOf(
  record: PcapRecord, assignedLinkType: string | null, nanosecond: boolean, context: CaptureFileContext,
): CaptureFrame | null {
  const linkType = assignedLinkType === null ? null : printedAs(assignedLinkType);
  const instant = instantOf(record, nanosecond);
  const invalid = invalidHeaderText(record);
  if (invalid !== null) {
    const stub = truncatedLinkFrame(record, instant);
    stub.invalidHeader = invalid;
    return stamped(stub, instant);
  }
  if (linkType === 'LINUX_SLL') return stamped(cookedFrame(record, 1, instant, context), instant);
  if (linkType === 'LINUX_SLL2') return stamped(cookedFrame(record, 2, instant, context), instant);
  if (linkType === 'NFLOG') return stamped(nflogFrame(record, instant), instant);
  if (linkType === 'C_HDLC') return stamped(chdlcFrame(record, instant), instant);
  if (linkType === 'IPOIB') return stamped(ipoibFrame(record, instant), instant);
  if (linkType === 'PPP_ETHER') return stamped(pppEtherFrame(record, instant), instant);
  if (linkType === 'NETANALYZER') return stamped(netanalyzerFrame(record, instant, 'NETANALYZER', 4, 'netanalyzer'), instant);
  if (linkType === 'NETANALYZER_TRANSPARENT') return stamped(netanalyzerFrame(record, instant, 'NETANALYZER_TRANSPARENT', 12, 'netanalyzer_transparent'), instant);
  if (linkType === 'APPLE_IP_OVER_IEEE1394') return stamped(ap1394Frame(record, instant), instant);
  if (linkType === 'PFLOG') return stamped(pflogFrame(record, instant), instant);
  if (linkType === 'ENC') return stamped(encFrame(record, instant), instant);
  if (linkType === 'IPNET') return stamped(ipnetFrame(record, instant), instant);
  if (linkType === 'SYMANTEC_FIREWALL') return stamped(symantecFrame(record, instant), instant);
  if (linkType === 'PPP' || linkType === 'PPP_PPPD') return stamped(pppFrame(record, instant, linkType, false), instant);
  if (linkType === 'PPP_SERIAL') {
    const ciscoFraming = record.data[0] === 0x0f || record.data[0] === 0x8f;
    return stamped(ciscoFraming ? chdlcFrame(record, instant) : pppFrame(record, instant, linkType, true), instant);
  }
  if (linkType === 'IEEE802_15_4' || linkType === 'IEEE802_15_4_NOFCS') return stamped(ieee802154Frame(record, instant, linkType, false), instant);
  if (linkType === 'IEEE802_15_4_TAP') return stamped(ieee802154Frame(record, instant, linkType, true), instant);
  if (linkType === 'BLUETOOTH_HCI_H4_WITH_PHDR') return stamped(bluetoothFrame(record, instant), instant);
  if (linkType === 'USB_LINUX') return stamped(usbFrame(record, instant, linkType, 'usb_linux_48_byte'), instant);
  if (linkType === 'USB_LINUX_MMAPPED') return stamped(usbFrame(record, instant, linkType, 'usb_linux_64_byte'), instant);
  if (linkType === 'VSOCK') return stamped(vsockFrame(record, instant), instant);
  if (linkType === 'ATM_RFC1483') return stamped(atmFrame(record, instant, linkType, 'rfc1483'), instant);
  if (linkType === 'ATM_CLIP') return stamped(atmFrame(record, instant, linkType, 'clip'), instant);
  if (linkType === 'SUNATM') return stamped(atmFrame(record, instant, linkType, 'sun'), instant);
  if (linkType === 'IEEE802_11') return stamped(wlanFrame(record, instant, linkType, 'plain'), instant);
  if (linkType === 'IEEE802_11_RADIO') return stamped(wlanFrame(record, instant, linkType, 'radiotap'), instant);
  if (linkType === 'IEEE802_11_RADIO_AVS') return stamped(wlanFrame(record, instant, linkType, 'avs'), instant);
  if (linkType === 'PRISM_HEADER') return stamped(wlanFrame(record, instant, linkType, 'prism'), instant);
  if (linkType === 'LTALK') return stamped(lanFrame(record, instant, linkType, 'ltalk'), instant);
  if (linkType === 'FDDI') return stamped(lanFrame(record, instant, linkType, 'fddi'), instant);
  if (linkType === 'IEEE802') return stamped(lanFrame(record, instant, linkType, 'token'), instant);
  if (linkType === 'ARCNET') return stamped(lanFrame(record, instant, linkType, 'arcnet'), instant);
  if (linkType === 'ARCNET_LINUX') return stamped(lanFrame(record, instant, linkType, 'arcnet-linux'), instant);
  if (linkType !== null && linkType.startsWith('JUNIPER_') && JUNIPER_LINK_TYPES.has(linkTypeNumber(linkType) ?? -1)) return stamped(juniperFrame(record, instant, linkType, linkTypeNumber(linkType) ?? 0), instant);
  if (linkType === 'IP_OVER_FC') return stamped(lanFrame(record, instant, linkType, 'ipfc'), instant);
  if (linkType === 'PPI') return stamped(encapFrame(record, instant, linkType, 'ppi'), instant);
  if (linkType === 'PKTAP') return stamped(encapFrame(record, instant, linkType, 'pktap'), instant);
  if (linkType === 'FRELAY') return stamped(frameRelayFrame(record, instant, linkType, false), instant);
  if (linkType === 'MFR') return stamped(frameRelayFrame(record, instant, linkType, true), instant);
  if (linkType === 'SLIP') return stamped(slipFrame(record, instant, false), instant);
  if (linkType === 'SLIP_BSDOS') return stamped(slipFrame(record, instant, true), instant);
  if (linkType === 'DSA_TAG_DSA') return stamped(switchTagFrame(record, 'dsa', instant), instant);
  if (linkType === 'DSA_TAG_EDSA') return stamped(switchTagFrame(record, 'edsa', instant), instant);
  if (linkType === 'DSA_TAG_BRCM') return stamped(switchTagFrame(record, 'brcm', instant), instant);
  if (linkType === 'DSA_TAG_BRCM_PREPEND') return stamped(prependedTagFrame(record, instant), instant);
  if (linkType !== null && isBsdLink(linkType)) return stamped(loopbackFrame(record, linkType, instant), instant);
  if (linkType !== null && !C_PRINTER_LINK_TYPES.has(linkType)) return stamped(unsupportedFrame(record, instant, linkType), instant);
  if (linkType !== ETHERNET_LINK_TYPE) return null;
  if (record.data.length < ETHERNET_HEADER_BYTES) {
    const cut = truncatedLinkFrame(record, instant);
    cut.linkType = ETHERNET_LINK_TYPE;
    cut.consumedLinkBytes = record.data.length;
    return stamped(cut, instant);
  }
  if (record.data.length >= ETHERNET_HEADER_BYTES && ((record.data[12] << 8) | record.data[13]) === ARISTA_ETHERTYPE) return stamped(aristaFrame(record, instant), instant);
  return stamped(
    decodeCapturedBytes(record.data, record.originalLength, '', 'in', instant.at, instant.atMicros) ?? truncatedLinkFrame(record, instant),
    instant,
  );
}

const LEGACY_CAPTURE_FILE_FORMAT = 'ubuntu-sandbox-capture-v1';

interface LegacyCaptureFile extends Partial<CaptureFileHeader> {
  format: typeof LEGACY_CAPTURE_FILE_FORMAT;
  frames: readonly CaptureFrame[];
}

function legacyJsonCapture(content: string): CaptureFileRead | null {
  if (!content.startsWith('{')) return null;
  let parsed: Partial<LegacyCaptureFile> | null;
  try {
    parsed = JSON.parse(content) as Partial<LegacyCaptureFile> | null;
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || parsed.format !== LEGACY_CAPTURE_FILE_FORMAT || !Array.isArray(parsed.frames)) return null;
  return {
    kind: 'file',
    file: {
      header: {
        linkType: parsed.linkType ?? DEFAULT_HEADER.linkType,
        snaplen: parsed.snaplen ?? DEFAULT_HEADER.snaplen,
        interfaces: parsed.interfaces ?? [],
        linkTypeNumber: linkTypeNumber(parsed.linkType ?? DEFAULT_HEADER.linkType) ?? 1,
        linkTypeKnown: true,
        nanosecond: false,
      },
      frames: parsed.frames.map((frame) => ({ ...frame, at: new Date(frame.at) })),
      failure: null,
    },
  };
}

export function deserializeCaptureFile(content: string, context: CaptureFileContext = { interfaces: [] }): CaptureFileRead {
  const legacy = legacyJsonCapture(content);
  if (legacy !== null) return legacy;
  const read = decodePcap(fileTextToBytes(content));
  if (read.kind === 'unreadable') return { kind: 'unreadable', message: read.message };
  const name = linkTypeName(read.header.linkType === DLT_ATM_CLIP ? LINKTYPE_ATM_CLIP : read.header.linkType);
  const linkType = name ?? String(read.header.linkType);
  const unnamedButAssigned = name === null && read.header.linkType >= ASSIGNED_LINK_TYPES_FIRST && read.header.linkType <= ASSIGNED_LINK_TYPES_LAST;
  const frames: CaptureFrame[] = [];
  for (const record of read.records) {
    const frame = frameOf(record, unnamedButAssigned ? linkType : name, read.header.nanosecond, context);
    if (frame !== null) frames.push(frame);
  }
  return {
    kind: 'file',
    file: {
      header: {
        linkType, snaplen: read.snapshot, interfaces: context.interfaces,
        linkTypeNumber: read.header.linkType, linkTypeKnown: name !== null, nanosecond: read.header.nanosecond,
      },
      frames,
      failure: read.failure,
    },
  };
}

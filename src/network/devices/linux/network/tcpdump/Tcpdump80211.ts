import { printableByte } from './TcpdumpHex';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';
import {
  AUTH_ALGORITHM_NAMES, HT_RATES, REASON_TEXT, STATUS_TEXT, VHT_BANDWIDTH_NAMES,
} from './Tcpdump80211Tables';

export interface Ieee80211Context {
  readonly linkLevel: boolean;
  readonly verbose: number;
  readonly meshHeader: boolean;
  readonly ether: (mac: string) => string;
  readonly llc: (bytes: readonly number[], length: number, source: string, destination: string) => { text: string; consumed: number };
}

export interface Printed80211 {
  readonly text: string;
  readonly consumed: number;
}

const TRUNCATED_80211 = ' [|802.11]';
const TRUNCATED_RADIO = ' [|802.11_radio]';
const TRUNCATED_AVS = ' [|802.11_radio_avs]';
const TRUNCATED_PRISM = ' [|prism]';

const T_MGMT = 0;
const T_CTRL = 1;
const T_DATA = 2;

const ST_NAMES: Readonly<Record<number, string>> = {
  0: 'Assoc Request', 1: 'Assoc Response', 2: 'ReAssoc Request', 3: 'ReAssoc Response', 4: 'Probe Request', 5: 'Probe Response',
  8: 'Beacon', 9: 'ATIM', 10: 'Disassociation', 11: 'Authentication', 12: 'DeAuthentication', 13: 'Action',
};
const CTRL_NAMES: Readonly<Record<number, string>> = {
  7: 'Control Wrapper', 8: 'BAR', 9: 'BA', 10: 'Power Save-Poll', 11: 'Request-To-Send', 12: 'Clear-To-Send', 13: 'Acknowledgment', 14: 'CF-End', 15: 'CF-End+CF-Ack',
};

const CTRL_CONTROL_WRAPPER = 7;
const CTRL_BAR = 8;
const CTRL_BA = 9;
const CTRL_PS_POLL = 10;
const CTRL_RTS = 11;
const CTRL_CTS = 12;
const CTRL_ACK = 13;
const CTRL_CF_END = 14;
const CTRL_END_ACK = 15;

const MGMT_HEADER_BYTES = 24;
const CTRL_HEADER_BYTES: Readonly<Record<number, number>> = {
  [CTRL_CONTROL_WRAPPER]: 16, [CTRL_BAR]: 20, [CTRL_BA]: 10, [CTRL_PS_POLL]: 16, [CTRL_RTS]: 16, [CTRL_CTS]: 10, [CTRL_ACK]: 10, [CTRL_CF_END]: 16, [CTRL_END_ACK]: 16,
};

const fcType = (fc: number): number => (fc >> 2) & 3;
const fcSubtype = (fc: number): number => (fc >> 4) & 0xf;
const fcToDs = (fc: number): boolean => (fc & 0x0100) !== 0;
const fcFromDs = (fc: number): boolean => (fc & 0x0200) !== 0;
const fcMoreFlag = (fc: number): boolean => (fc & 0x0400) !== 0;
const fcRetry = (fc: number): boolean => (fc & 0x0800) !== 0;
const fcPowerManagement = (fc: number): boolean => (fc & 0x1000) !== 0;
const fcMoreData = (fc: number): boolean => (fc & 0x2000) !== 0;
const fcProtected = (fc: number): boolean => (fc & 0x4000) !== 0;
const fcOrder = (fc: number): boolean => (fc & 0x8000) !== 0;
const dataIsCfAck = (subtype: number): boolean => (subtype & 1) !== 0;
const dataIsCfPoll = (subtype: number): boolean => (subtype & 2) !== 0;
const dataIsNull = (subtype: number): boolean => (subtype & 4) !== 0;
const dataIsQos = (subtype: number): boolean => (subtype & 8) !== 0;

const hex = (value: number): string => value.toString(16);
const rateText = (rate: number): string => (0.5 * (rate & 0x7f)).toFixed(1).padStart(2);

interface ElementBody {
  ssid: number[] | null;
  rates: number[] | null;
  channel: number | null;
  capability: number;
  aid: number;
  statusCode: number;
  reasonCode: number;
  authAlgorithm: number;
  authSequence: number;
  accessPoint: number[];
}

function newBody(): ElementBody {
  return { ssid: null, rates: null, channel: null, capability: 0, aid: 0, statusCode: 0, reasonCode: 0, authAlgorithm: 0, authSequence: 0, accessPoint: [] };
}

class Frame {
  out = '';

  constructor(readonly bytes: readonly number[], readonly context: Ieee80211Context) {}

  u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new LongjmpTruncated();
    return this.bytes[at];
  }

  u16(at: number): number {
    return this.u8(at) | (this.u8(at + 1) << 8);
  }

  u32(at: number): number {
    return (this.u16(at) | (this.u16(at + 2) * 0x10000)) >>> 0;
  }

  has(at: number, length: number): boolean {
    return at + length <= this.bytes.length;
  }

  mac(at: number): string {
    this.u8(at + 5);
    return this.context.ether(this.bytes.slice(at, at + 6).map((byte) => byte.toString(16).padStart(2, '0')).join(':'));
  }
}

function printRates(frame: Frame, body: ElementBody): void {
  if (body.rates === null) return;
  let separator = ' [';
  for (const rate of body.rates) {
    frame.out += `${separator}${rateText(rate)}${(rate & 0x80) !== 0 ? '*' : ''}`;
    separator = ' ';
  }
  if (body.rates.length !== 0) frame.out += ' Mbit]';
}

function printSsid(frame: Frame, body: ElementBody): void {
  if (body.ssid === null) return;
  let text = '';
  for (const byte of body.ssid) {
    if (byte === 0) break;
    text += printableByte(byte);
  }
  frame.out += ` (${text})`;
}

function printDsChannel(frame: Frame, body: ElementBody): void {
  if (body.channel !== null) frame.out += ` CH: ${body.channel}`;
  frame.out += (body.capability & 0x0010) !== 0 ? ', PRIVACY' : '';
}

function parseElements(frame: Frame, body: ElementBody, p: number, start: number, total: number): boolean {
  let offset = start;
  let length = total;
  while (length !== 0) {
    if (!frame.has(p + offset, 2) || length < 2) return false;
    const elementLength = frame.u8(p + offset + 1);
    if (!frame.has(p + offset + 2, elementLength) || length < elementLength + 2) return false;
    const id = frame.u8(p + offset);
    switch (id) {
      case 0: {
        offset += 2;
        length -= 2;
        let ssid: number[] = [];
        if (elementLength !== 0) {
          if (elementLength > 32) return false;
          ssid = frame.bytes.slice(p + offset, p + offset + elementLength);
          offset += elementLength;
          length -= elementLength;
        }
        if (body.ssid === null) body.ssid = ssid;
        break;
      }
      case 16: {
        offset += 2;
        length -= 2;
        if (elementLength !== 0) {
          if (elementLength > 253) return false;
          offset += elementLength;
          length -= elementLength;
        }
        break;
      }
      case 1: {
        offset += 2;
        length -= 2;
        let rates: number[] = [];
        if (elementLength !== 0) {
          if (elementLength > 16) return false;
          rates = frame.bytes.slice(p + offset, p + offset + elementLength);
          offset += elementLength;
          length -= elementLength;
        }
        if (body.rates === null && elementLength !== 0) body.rates = rates;
        break;
      }
      case 3: {
        offset += 2;
        length -= 2;
        if (elementLength !== 1) {
          offset += elementLength;
          length -= elementLength;
          break;
        }
        const channel = frame.u8(p + offset);
        offset += 1;
        length -= 1;
        if (body.channel === null) body.channel = channel;
        break;
      }
      case 4: {
        offset += 2;
        length -= 2;
        if (elementLength !== 6) {
          offset += elementLength;
          length -= elementLength;
          break;
        }
        offset += 6;
        length -= 6;
        break;
      }
      case 5: {
        offset += 2;
        length -= 2;
        if (elementLength <= 3) {
          offset += elementLength;
          length -= elementLength;
          break;
        }
        if (elementLength - 3 > 251) return false;
        offset += elementLength;
        length -= elementLength;
        break;
      }
      default:
        offset += 2 + elementLength;
        length -= 2 + elementLength;
    }
  }
  return true;
}

function handleBeaconLike(frame: Frame, body: ElementBody, p: number, length: number, withDs: boolean, withEss: boolean): boolean {
  if (!frame.has(p, 12) || length < 12) return false;
  body.capability = frame.u16(p + 10);
  const ok = parseElements(frame, body, p, 12, length - 12);
  printSsid(frame, body);
  printRates(frame, body);
  if (withEss) frame.out += ` ${(body.capability & 1) !== 0 ? 'ESS' : 'IBSS'}`;
  if (withDs) printDsChannel(frame, body);
  return ok;
}

function handleAssocRequest(frame: Frame, p: number, length: number): boolean {
  const body = newBody();
  if (!frame.has(p, 4) || length < 4) return false;
  body.capability = frame.u16(p);
  const ok = parseElements(frame, body, p, 4, length - 4);
  printSsid(frame, body);
  printRates(frame, body);
  return ok;
}

function handleAssocResponse(frame: Frame, p: number, length: number): boolean {
  const body = newBody();
  if (!frame.has(p, 6) || length < 6) return false;
  body.capability = frame.u16(p);
  body.statusCode = frame.u16(p + 2);
  body.aid = frame.u16(p + 4);
  const ok = parseElements(frame, body, p, 6, length - 6);
  frame.out += ` AID(${hex(body.aid & 0x3fff)}) :${(body.capability & 0x0010) !== 0 ? ' PRIVACY ' : ''}: ${body.statusCode < STATUS_TEXT.length ? STATUS_TEXT[body.statusCode] : 'n/a'}`;
  return ok;
}

function handleReassocRequest(frame: Frame, p: number, length: number): boolean {
  const body = newBody();
  if (!frame.has(p, 10) || length < 10) return false;
  body.capability = frame.u16(p);
  const accessPoint = p + 4;
  const ok = parseElements(frame, body, p, 10, length - 10);
  printSsid(frame, body);
  frame.out += ` AP : ${frame.mac(accessPoint)}`;
  return ok;
}

function handleProbeRequest(frame: Frame, p: number, length: number): boolean {
  const body = newBody();
  const ok = parseElements(frame, body, p, 0, length);
  printSsid(frame, body);
  printRates(frame, body);
  return ok;
}

function handleProbeResponse(frame: Frame, p: number, length: number): boolean {
  const body = newBody();
  if (!frame.has(p, 12) || length < 12) return false;
  body.capability = frame.u16(p + 10);
  const ok = parseElements(frame, body, p, 12, length - 12);
  printSsid(frame, body);
  printRates(frame, body);
  printDsChannel(frame, body);
  return ok;
}

function handleDisassoc(frame: Frame, p: number, length: number): boolean {
  if (!frame.has(p, 2) || length < 2) return false;
  const reason = frame.u16(p);
  frame.out += `: ${reason < REASON_TEXT.length ? REASON_TEXT[reason] : 'Reserved'}`;
  return true;
}

function handleAuth(frame: Frame, p: number, length: number): boolean {
  const body = newBody();
  if (!frame.has(p, 6) || length < 6) return false;
  body.authAlgorithm = frame.u16(p);
  body.authSequence = frame.u16(p + 2);
  body.statusCode = frame.u16(p + 4);
  const ok = parseElements(frame, body, p, 6, length - 6);
  const algorithm = body.authAlgorithm < AUTH_ALGORITHM_NAMES.length ? AUTH_ALGORITHM_NAMES[body.authAlgorithm] : 'Reserved';
  const status = (body.authSequence % 2) !== 0 ? (body.statusCode < STATUS_TEXT.length ? STATUS_TEXT[body.statusCode] : 'n/a') : '';
  if (body.authAlgorithm === 1 && (body.authSequence === 2 || body.authSequence === 3)) {
    frame.out += ` (${algorithm})-${hex(body.authSequence)} [Challenge Text] ${status}`;
    return ok;
  }
  frame.out += ` (${algorithm})-${hex(body.authSequence)}: ${status}`;
  return ok;
}

function handleDeauth(frame: Frame, sourceAt: number, p: number, length: number): boolean {
  if (!frame.has(p, 2) || length < 2) return false;
  const reason = frame.u16(p);
  const text = reason < REASON_TEXT.length ? REASON_TEXT[reason] : 'Reserved';
  if (frame.context.linkLevel) frame.out += `: ${text}`;
  else frame.out += ` (${frame.mac(sourceAt)}): ${text}`;
  return true;
}

const BA_ACTIONS = ['ADDBA Request', 'ADDBA Response', 'DELBA'];
const HT_ACTIONS = ['TxChWidth', 'MIMOPwrSave'];
const MESH_ACTIONS = [
  'MeshLink', 'HWMP', 'Gate Announcement', 'Congestion Control', 'MCCA Setup Request', 'MCCA Setup Reply', 'MCCA Advertisement Request',
  'MCCA Advertisement', 'MCCA Teardown', 'TBTT Adjustment Request', 'TBTT Adjustment Response',
];
const MULTIHOP_ACTIONS = ['Proxy Update', 'Proxy Update Confirmation'];
const SELFPROTECT_ACTIONS: Readonly<Record<number, string>> = { 1: 'Peering Open', 2: 'Peering Confirm', 3: 'Peering Close', 4: 'Group Key Inform', 5: 'Group Key Acknowledge' };

function handleAction(frame: Frame, sourceAt: number, p: number, length: number): boolean {
  if (!frame.has(p, 2) || length < 2) return false;
  frame.out += frame.context.linkLevel ? ': ' : ` (${frame.mac(sourceAt)}): `;
  const category = frame.u8(p);
  const action = frame.u8(p + 1);
  const named = (table: readonly string[]): string => table[action] ?? `Act#${action}`;
  switch (category) {
    case 0: frame.out += `Spectrum Management Act#${action}`; break;
    case 1: frame.out += `QoS Act#${action}`; break;
    case 2: frame.out += `DLS Act#${action}`; break;
    case 3: frame.out += `BA ${named(BA_ACTIONS)}`; break;
    case 7: frame.out += `HT ${named(HT_ACTIONS)}`; break;
    case 13: frame.out += `MeshAction ${named(MESH_ACTIONS)}`; break;
    case 14: frame.out += `MultiohopAction ${named(MULTIHOP_ACTIONS)}`; break;
    case 15: frame.out += `SelfprotectAction ${SELFPROTECT_ACTIONS[action] ?? `Act#${action}`}`; break;
    case 127: frame.out += `Vendor Act#${action}`; break;
    default: frame.out += `Reserved(${category}) Act#${action}`;
  }
  return true;
}

function wepPrint(frame: Frame, p: number): boolean {
  if (!frame.has(p, 4)) return false;
  const iv = frame.u32(p);
  frame.out += ` IV:${hex(iv & 0xffffff).padStart(3)} Pad ${hex((iv >>> 24) & 0x3f)} KeyID ${hex((iv >>> 30) & 3)}`;
  return true;
}

function mgmtBodyPrint(frame: Frame, fc: number, sourceAt: number, p: number, length: number): boolean {
  const subtype = fcSubtype(fc);
  frame.out += ST_NAMES[subtype] ?? `Unhandled Management subtype(${hex(subtype)})`;
  if (fcProtected(fc)) return wepPrint(frame, p);
  switch (subtype) {
    case 0: return handleAssocRequest(frame, p, length);
    case 1:
    case 3: return handleAssocResponse(frame, p, length);
    case 2: return handleReassocRequest(frame, p, length);
    case 4: return handleProbeRequest(frame, p, length);
    case 5: return handleProbeResponse(frame, p, length);
    case 8: return handleBeaconLike(frame, newBody(), p, length, true, true);
    case 9: return true;
    case 10: return handleDisassoc(frame, p, length);
    case 11: return handleAuth(frame, p, length);
    case 12: return handleDeauth(frame, sourceAt, p, length);
    case 13: return handleAction(frame, sourceAt, p, length);
    default: return true;
  }
}

function ctrlBodyPrint(frame: Frame, fc: number, p: number): boolean {
  const subtype = fcSubtype(fc);
  frame.out += CTRL_NAMES[subtype] ?? 'Unknown Ctrl Subtype';
  const required = CTRL_HEADER_BYTES[subtype];
  if (subtype === CTRL_CONTROL_WRAPPER || required === undefined) return true;
  if (!frame.has(p, required)) return false;
  const quiet = frame.context.linkLevel;
  switch (subtype) {
    case CTRL_BAR:
      if (!quiet) frame.out += ` RA:${frame.mac(p + 4)} TA:${frame.mac(p + 10)} CTL(${hex(frame.u16(p + 16))}) SEQ(${frame.u16(p + 18)}) `;
      break;
    case CTRL_BA:
    case CTRL_CTS:
    case CTRL_ACK:
    case CTRL_CF_END:
    case CTRL_END_ACK:
      if (!quiet) frame.out += ` RA:${frame.mac(p + 4)} `;
      break;
    case CTRL_PS_POLL:
      frame.out += ` AID(${hex(frame.u16(p + 2))})`;
      break;
    case CTRL_RTS:
      if (!quiet) frame.out += ` TA:${frame.mac(p + 10)} `;
      break;
    default:
  }
  return true;
}

function dataAddresses(fc: number, p: number): { source: number; destination: number } {
  const addr1 = p + 4;
  const addr2 = p + 10;
  const addr3 = p + 16;
  const addr4 = p + 24;
  if (!fcToDs(fc)) return fcFromDs(fc) ? { source: addr3, destination: addr1 } : { source: addr2, destination: addr1 };
  return fcFromDs(fc) ? { source: addr4, destination: addr3 } : { source: addr2, destination: addr3 };
}

function dataHeaderPrint(frame: Frame, fc: number, p: number): void {
  const subtype = fcSubtype(fc);
  if (dataIsCfAck(subtype) || dataIsCfPoll(subtype) || dataIsQos(subtype)) {
    frame.out += 'CF ';
    if (dataIsCfAck(subtype)) frame.out += dataIsCfPoll(subtype) ? 'Ack/Poll' : 'Ack';
    else if (dataIsCfPoll(subtype)) frame.out += 'Poll';
    if (dataIsQos(subtype)) frame.out += '+QoS';
    frame.out += ' ';
  }
  const toDs = fcToDs(fc);
  const fromDs = fcFromDs(fc);
  if (!toDs && !fromDs) frame.out += `DA:${frame.mac(p + 4)} SA:${frame.mac(p + 10)} BSSID:${frame.mac(p + 16)} `;
  else if (!toDs && fromDs) frame.out += `DA:${frame.mac(p + 4)} BSSID:${frame.mac(p + 10)} SA:${frame.mac(p + 16)} `;
  else if (toDs && !fromDs) frame.out += `BSSID:${frame.mac(p + 4)} SA:${frame.mac(p + 10)} DA:${frame.mac(p + 16)} `;
  else frame.out += `RA:${frame.mac(p + 4)} TA:${frame.mac(p + 10)} DA:${frame.mac(p + 16)} SA:${frame.mac(p + 24)} `;
}

function ctrlHeaderPrint(frame: Frame, fc: number, p: number): void {
  switch (fcSubtype(fc)) {
    case CTRL_BAR:
      frame.out += ` RA:${frame.mac(p + 4)} TA:${frame.mac(p + 10)} CTL(${hex(frame.u16(p + 16))}) SEQ(${frame.u16(p + 18)}) `;
      break;
    case CTRL_BA:
    case CTRL_CTS:
    case CTRL_ACK:
      frame.out += `RA:${frame.mac(p + 4)} `;
      break;
    case CTRL_PS_POLL:
      frame.out += `BSSID:${frame.mac(p + 4)} TA:${frame.mac(p + 10)} `;
      break;
    case CTRL_RTS:
      frame.out += `RA:${frame.mac(p + 4)} TA:${frame.mac(p + 10)} `;
      break;
    case CTRL_CF_END:
    case CTRL_END_ACK:
      frame.out += `RA:${frame.mac(p + 4)} BSSID:${frame.mac(p + 10)} `;
      break;
    default:
  }
}

function extractHeaderLength(frame: Frame, fc: number): number {
  switch (fcType(fc)) {
    case T_MGMT:
      return MGMT_HEADER_BYTES;
    case T_CTRL: {
      const length = CTRL_HEADER_BYTES[fcSubtype(fc)];
      if (length === undefined) {
        frame.out += `unknown 802.11 ctrl frame subtype (${fcSubtype(fc)})`;
        return 0;
      }
      return length;
    }
    case T_DATA: {
      const length = fcToDs(fc) && fcFromDs(fc) ? 30 : 24;
      return dataIsQos(fcSubtype(fc)) ? length + 2 : length;
    }
    default:
      frame.out += `unknown 802.11 frame type (${fcType(fc)})`;
      return 0;
  }
}

function headerPrint(frame: Frame, fc: number, hdrlen: number, meshLength: number): void {
  if (frame.context.verbose > 0) {
    if (fcMoreData(fc)) frame.out += 'More Data ';
    if (fcMoreFlag(fc)) frame.out += 'More Fragments ';
    if (fcPowerManagement(fc)) frame.out += 'Pwr Mgmt ';
    if (fcRetry(fc)) frame.out += 'Retry ';
    if (fcOrder(fc)) frame.out += 'Strictly Ordered ';
    if (fcProtected(fc)) frame.out += 'Protected ';
    if (fcType(fc) !== T_CTRL || fcSubtype(fc) !== CTRL_PS_POLL) frame.out += `${frame.u16(2)}us `;
  }
  if (meshLength !== 0) {
    const mesh = hdrlen - meshLength;
    const ae = frame.u8(mesh) & 3;
    frame.out += `MeshData (AE ${ae} TTL ${frame.u8(mesh + 1)} seq ${frame.u32(mesh + 2)}`;
    if (ae > 0) frame.out += ` A4:${frame.mac(mesh + 6)}`;
    if (ae > 1) frame.out += ` A5:${frame.mac(mesh + 12)}`;
    if (ae > 2) frame.out += ` A6:${frame.mac(mesh + 18)}`;
    frame.out += ') ';
  }
  switch (fcType(fc)) {
    case T_MGMT:
      frame.out += `BSSID:${frame.mac(16)} DA:${frame.mac(4)} SA:${frame.mac(10)} `;
      break;
    case T_CTRL:
      ctrlHeaderPrint(frame, fc, 0);
      break;
    case T_DATA:
      dataHeaderPrint(frame, fc, 0);
      break;
    default:
  }
}

function printFrame(frame: Frame, totalLength: number, pad: boolean, fcsLength: number): number {
  const originalCaptured = frame.bytes.length;
  let length = totalLength;
  let bytes = frame.bytes;
  if (length < fcsLength) {
    frame.out += TRUNCATED_80211;
    return originalCaptured;
  }
  length -= fcsLength;
  let captured = originalCaptured;
  if (captured > length) {
    captured = length;
    bytes = bytes.slice(0, captured);
  }
  const view = new Frame(bytes, frame.context);
  const finish = (): void => { frame.out += view.out; };
  try {
    if (captured < 2) {
      view.out += TRUNCATED_80211;
      return originalCaptured;
    }
    const fc = view.u16(0);
    let hdrlen = extractHeaderLength(view, fc);
    if (hdrlen === 0) return 0;
    if (pad) hdrlen = Math.ceil(hdrlen / 4) * 4;
    let meshLength = 0;
    if (frame.context.meshHeader && fcType(fc) === T_DATA && dataIsQos(fcSubtype(fc))) {
      if (!view.has(hdrlen, 1)) {
        view.out += TRUNCATED_80211;
        return hdrlen;
      }
      meshLength = (view.u8(hdrlen) & ~3) !== 0 ? 0 : 6 * (1 + (view.u8(hdrlen) & 3));
      hdrlen += meshLength;
    }
    if (captured < hdrlen) {
      view.out += TRUNCATED_80211;
      return hdrlen;
    }
    if (frame.context.linkLevel) headerPrint(view, fc, hdrlen, meshLength);
    length -= hdrlen;
    const body = hdrlen;
    switch (fcType(fc)) {
      case T_MGMT:
        if (!mgmtBodyPrint(view, fc, 10, body, length)) {
          view.out += TRUNCATED_80211;
          return hdrlen;
        }
        break;
      case T_CTRL:
        if (!ctrlBodyPrint(view, fc, 0)) {
          view.out += TRUNCATED_80211;
          return hdrlen;
        }
        break;
      case T_DATA: {
        if (dataIsNull(fcSubtype(fc))) return hdrlen;
        if (fcProtected(fc)) {
          view.out += 'Data';
          if (!wepPrint(view, body)) {
            view.out += TRUNCATED_80211;
            return hdrlen;
          }
        } else {
          const addresses = dataAddresses(fc, 0);
          const printed = frame.context.llc(bytes.slice(body), length, view.mac(addresses.source), view.mac(addresses.destination));
          view.out += printed.text;
          hdrlen += printed.consumed;
        }
        break;
      }
      default:
    }
    return hdrlen;
  } finally {
    finish();
  }
}

export function ieee80211Print(bytes: readonly number[], length: number, context: Ieee80211Context, pad = false, fcsLength = 0): Printed80211 {
  const frame = new Frame(bytes, context);
  try {
    const consumed = printFrame(frame, length, pad, fcsLength);
    return { text: frame.out, consumed };
  } catch (error) {
    if (error instanceof Truncated) return { text: frame.out + TRUNCATED_80211, consumed: 0 };
    throw error;
  }
}

class CPack {
  position = 0;

  constructor(readonly bytes: readonly number[], readonly end: number) {}

  advance(count: number): boolean {
    if (this.position + count > this.end) return false;
    this.position += count;
    return true;
  }

  reserve(size: number): number | null {
    this.position = Math.ceil(this.position / size) * size;
    if (this.position + size > this.end) return null;
    return this.position;
  }

  unsigned(size: number): bigint | null {
    const at = this.reserve(size);
    if (at === null) return null;
    let value = 0n;
    for (let i = size - 1; i >= 0; i--) value = (value << 8n) | BigInt(this.bytes[at + i]);
    this.position += size;
    return value;
  }
}

const CHAN_TURBO = 0x10;
const CHAN_CCK = 0x20;
const CHAN_OFDM = 0x40;
const CHAN_2GHZ = 0x80;
const CHAN_5GHZ = 0x100;
const CHAN_DYN = 0x400;
const CHAN_GFSK = 0x800;
const CHAN_HALF = 0x4000;
const CHAN_QUARTER = 0x8000;
const CHAN_HT20 = 0x10000;
const CHAN_HT40U = 0x20000;
const CHAN_HT40D = 0x40000;
const BIT_MCS = 19;
const BIT_XCHANNEL = 18;
const BIT_NAMESPACE = 29;
const BIT_VENDOR_NAMESPACE = 30;
const BIT_EXT = 31;

function channelInfo(frequency: number, flags: number, present: number): string {
  let text = `${frequency} MHz`;
  const all = (mask: number): boolean => (flags & mask) === mask;
  if (((present >>> BIT_MCS) & 1) !== 0) {
    text += ' 11n';
  } else {
    if (all(CHAN_2GHZ | CHAN_GFSK)) text += ' FHSS';
    if (all(CHAN_5GHZ | CHAN_OFDM)) text += (flags & CHAN_HALF) !== 0 ? ' 11a/10Mhz' : (flags & CHAN_QUARTER) !== 0 ? ' 11a/5Mhz' : ' 11a';
    if (all(CHAN_2GHZ | CHAN_OFDM) || all(CHAN_2GHZ | CHAN_DYN)) text += (flags & CHAN_HALF) !== 0 ? ' 11g/10Mhz' : (flags & CHAN_QUARTER) !== 0 ? ' 11g/5Mhz' : ' 11g';
    else if (all(CHAN_2GHZ | CHAN_CCK)) text += ' 11b';
    if ((flags & CHAN_TURBO) !== 0) text += ' Turbo';
  }
  if ((flags & CHAN_HT20) !== 0) text += ' ht/20';
  else if ((flags & CHAN_HT40D) !== 0) text += ' ht/40-';
  else if ((flags & CHAN_HT40U) !== 0) text += ' ht/40+';
  return `${text} `;
}

const HT_BANDWIDTHS = ['20 MHz', '40 MHz', '20 MHz (L)', '20 MHz (U)'];

interface RadiotapState {
  out: string;
  flags: number;
}

function signed(value: bigint, bits: number): number {
  return Number(BigInt.asIntN(bits, value));
}

function radiotapField(state: RadiotapState, cpack: CPack, bit: number, present: number): number {
  const read = (size: number): bigint | null => cpack.unsigned(size);
  const truncated = (): number => {
    state.out += TRUNCATED_RADIO;
    return 1;
  };
  switch (bit) {
    case 0: {
      const tsft = read(8);
      if (tsft === null) return truncated();
      state.out += `${tsft}us tsft `;
      return 0;
    }
    case 1: {
      const flags = read(1);
      if (flags === null) return truncated();
      const value = Number(flags);
      state.flags = value;
      if ((value & 0x01) !== 0) state.out += 'cfp ';
      if ((value & 0x02) !== 0) state.out += 'short preamble ';
      if ((value & 0x04) !== 0) state.out += 'wep ';
      if ((value & 0x08) !== 0) state.out += 'fragmented ';
      if ((value & 0x40) !== 0) state.out += 'bad-fcs ';
      return 0;
    }
    case 2: {
      const rate = read(1);
      if (rate === null) return truncated();
      const value = Number(rate);
      state.out += value >= 0x80 && value <= 0x8f ? `MCS ${value & 0x7f} ` : `${(0.5 * value).toFixed(1).padStart(2)} Mb/s `;
      return 0;
    }
    case 3: {
      const frequency = read(2);
      if (frequency === null) return truncated();
      const flags = read(2);
      if (flags === null) return truncated();
      if (((present >>> BIT_XCHANNEL) & 1) === 0) state.out += channelInfo(Number(frequency), Number(flags), present);
      return 0;
    }
    case 4: {
      const set = read(1);
      if (set === null) return truncated();
      const pattern = read(1);
      if (pattern === null) return truncated();
      state.out += `fhset ${set} fhpat ${pattern} `;
      return 0;
    }
    case 5: {
      const value = read(1);
      if (value === null) return truncated();
      state.out += `${signed(value, 8)}dBm signal `;
      return 0;
    }
    case 6: {
      const value = read(1);
      if (value === null) return truncated();
      state.out += `${signed(value, 8)}dBm noise `;
      return 0;
    }
    case 7: {
      const value = read(2);
      if (value === null) return truncated();
      state.out += `${value} sq `;
      return 0;
    }
    case 8: {
      const value = read(2);
      if (value === null) return truncated();
      state.out += `${-signed(value, 16)} tx power `;
      return 0;
    }
    case 9: {
      const value = read(1);
      if (value === null) return truncated();
      state.out += `${-signed(value, 8)}dB tx attenuation `;
      return 0;
    }
    case 10: {
      const value = read(1);
      if (value === null) return truncated();
      state.out += `${signed(value, 8)}dBm tx power `;
      return 0;
    }
    case 11: {
      const value = read(1);
      if (value === null) return truncated();
      state.out += `antenna ${value} `;
      return 0;
    }
    case 12: {
      const value = read(1);
      if (value === null) return truncated();
      state.out += `${value}dB signal `;
      return 0;
    }
    case 13: {
      const value = read(1);
      if (value === null) return truncated();
      state.out += `${value}dB noise `;
      return 0;
    }
    case 14: {
      return read(2) === null ? truncated() : 0;
    }
    case 18: {
      const flags = read(4);
      if (flags === null) return truncated();
      const frequency = read(2);
      if (frequency === null) return truncated();
      if (read(1) === null) return truncated();
      if (read(1) === null) return truncated();
      state.out += channelInfo(Number(frequency), Number(flags), present);
      return 0;
    }
    case 19: {
      const known = read(1);
      if (known === null) return truncated();
      const flags = read(1);
      if (flags === null) return truncated();
      const index = read(1);
      if (index === null) return truncated();
      const knownBits = Number(known);
      const flagBits = Number(flags);
      const mcs = Number(index);
      if ((knownBits & 0x02) !== 0) {
        let rate = 0;
        if (mcs <= 76 && (knownBits & (0x01 | 0x04)) !== 0) rate = HT_RATES[mcs][(flagBits & 3) === 1 ? 1 : 0][(flagBits & 0x04) !== 0 ? 1 : 0];
        state.out += rate !== 0 ? `${rate.toFixed(1)} Mb/s MCS ${mcs} ` : `MCS ${mcs} `;
      }
      if ((knownBits & 0x01) !== 0) state.out += `${HT_BANDWIDTHS[flagBits & 3]} `;
      if ((knownBits & 0x04) !== 0) state.out += `${(flagBits & 0x04) !== 0 ? 'short' : 'long'} GI `;
      if ((knownBits & 0x08) !== 0) state.out += `${(flagBits & 0x08) !== 0 ? 'greenfield' : 'mixed'} `;
      if ((knownBits & 0x10) !== 0) state.out += `${(flagBits & 0x10) !== 0 ? 'LDPC' : 'BCC'} FEC `;
      if ((knownBits & 0x20) !== 0) state.out += `RX-STBC${(flagBits & 0x60) >> 5} `;
      return 0;
    }
    case 20: {
      for (const size of [4, 2, 1, 1]) if (read(size) === null) return truncated();
      return 0;
    }
    case 21: {
      const known = read(2);
      if (known === null) return truncated();
      const flags = read(1);
      if (flags === null) return truncated();
      const bandwidth = read(1);
      if (bandwidth === null) return truncated();
      const users: number[] = [];
      for (let i = 0; i < 4; i++) {
        const value = read(1);
        if (value === null) return truncated();
        users.push(Number(value));
      }
      const coding = read(1);
      if (coding === null) return truncated();
      if (read(1) === null) return truncated();
      if (read(2) === null) return truncated();
      users.forEach((value, i) => {
        if ((value & 0x0f) === 0) return;
        state.out += `User ${i} MCS ${(value & 0xf0) >> 4} ${(Number(coding) & (1 << i)) !== 0 ? 'LDPC' : 'BCC'} FEC `;
      });
      if ((Number(known) & 0x0040) !== 0) state.out += `${VHT_BANDWIDTH_NAMES[Number(bandwidth) & 0x1f]} `;
      if ((Number(known) & 0x0004) !== 0) state.out += `${(Number(flags) & 0x04) !== 0 ? 'short' : 'long'} GI `;
      return 0;
    }
    default:
      state.out += `[bit ${bit}] `;
      return -1;
  }
}

function radiotapNamespace(state: RadiotapState, cpack: CPack, presentWord: number, bit0: number): number {
  for (let bitNumber = 0; bitNumber < BIT_NAMESPACE; bitNumber++) {
    if (((presentWord >>> bitNumber) & 1) === 0) continue;
    const rc = radiotapField(state, cpack, bit0 + bitNumber, presentWord);
    if (rc !== 0) return rc;
  }
  return 0;
}

export function ieee80211RadioPrint(bytes: readonly number[], length: number, context: Ieee80211Context): Printed80211 {
  const captured = bytes.length;
  const header = (at: number): number => ((bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8) | ((bytes[at + 2] ?? 0) << 16) | ((bytes[at + 3] ?? 0) * 0x1000000)) >>> 0;
  if (captured < 8) return { text: TRUNCATED_RADIO, consumed: captured };
  const len = bytes[2] | (bytes[3] << 8);
  if (len < 8 || captured < len) return { text: TRUNCATED_RADIO, consumed: captured };
  const state: RadiotapState = { out: '', flags: 0 };
  const cpack = new CPack(bytes, len);
  cpack.advance(8);
  let last = 4;
  while (last + 4 <= len && ((header(last) >>> BIT_EXT) & 1) !== 0) {
    last += 4;
    cpack.advance(4);
  }
  if (last + 4 > len) return { text: TRUNCATED_RADIO, consumed: captured };
  let bit0 = 0;
  let vendorNamespace = false;
  let skipLength = 0;
  for (let at = 4; at <= last; at += 4) {
    const present = header(at);
    if (vendorNamespace) {
      if (!cpack.advance(skipLength)) break;
      skipLength = 0;
    } else if (radiotapNamespace(state, cpack, present, bit0) !== 0) {
      break;
    }
    switch ((((present >>> BIT_NAMESPACE) & 1) << 1) | ((present >>> BIT_VENDOR_NAMESPACE) & 1)) {
      case 0:
        bit0 += 32;
        break;
      case 2:
        bit0 = 0;
        vendorNamespace = false;
        skipLength = 0;
        break;
      case 1: {
        bit0 = 0;
        vendorNamespace = true;
        if (cpack.reserve(2) === null) {
          state.out += TRUNCATED_RADIO;
          break;
        }
        let failed = false;
        for (const size of [1, 1, 1, 1]) {
          if (cpack.unsigned(size) === null) {
            state.out += TRUNCATED_RADIO;
            failed = true;
            break;
          }
        }
        if (failed) break;
        const skipped = cpack.unsigned(2);
        if (skipped === null) state.out += TRUNCATED_RADIO;
        else skipLength = Number(skipped);
        break;
      }
      default:
    }
  }
  const pad = (state.flags & 0x20) !== 0;
  const fcsLength = (state.flags & 0x10) !== 0 ? 4 : 0;
  const inner = ieee80211Print(bytes.slice(len), (length - len) >>> 0, context, pad, fcsLength);
  return { text: state.out + inner.text, consumed: len + inner.consumed };
}

export function ieee80211AvsPrint(bytes: readonly number[], length: number, context: Ieee80211Context): Printed80211 {
  const captured = bytes.length;
  if (captured < 8) return { text: TRUNCATED_AVS, consumed: captured };
  const headerLength = ((bytes[4] << 24) | (bytes[5] << 16) | (bytes[6] << 8) | bytes[7]) >>> 0;
  if (headerLength < 8 || captured < headerLength) return { text: TRUNCATED_AVS, consumed: captured };
  const inner = ieee80211Print(bytes.slice(headerLength), (length - headerLength) >>> 0, context);
  return { text: inner.text, consumed: headerLength + inner.consumed };
}

const PRISM_HEADER_BYTES = 144;
const WLANCAP_MAGIC_COOKIE_V1 = 0x80211001;
const WLANCAP_MAGIC_COOKIE_V2 = 0x80211002;

export function prismPrint(bytes: readonly number[], length: number, context: Ieee80211Context): Printed80211 {
  const captured = bytes.length;
  if (captured < 4) return { text: TRUNCATED_PRISM, consumed: captured };
  const message = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
  if (message === WLANCAP_MAGIC_COOKIE_V1 || message === WLANCAP_MAGIC_COOKIE_V2) return ieee80211AvsPrint(bytes, length, context);
  if (captured < PRISM_HEADER_BYTES) return { text: TRUNCATED_PRISM, consumed: captured };
  const inner = ieee80211Print(bytes.slice(PRISM_HEADER_BYTES), (length - PRISM_HEADER_BYTES) >>> 0, context);
  return { text: inner.text, consumed: PRISM_HEADER_BYTES + inner.consumed };
}

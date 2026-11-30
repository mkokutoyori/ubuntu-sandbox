import { ouiName } from './TcpdumpOui';
import type { CaptureFrame } from './CaptureFrame';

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

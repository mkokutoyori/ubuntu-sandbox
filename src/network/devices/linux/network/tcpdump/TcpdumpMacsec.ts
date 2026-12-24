import { hexAndAsciiLines } from './TcpdumpHex';
import { bitTokens, type BitToken } from './TcpdumpTokens';

const TRUNCATED = ' [|macsec]';
const INVALID = ' (invalid)';
const TRUNCATED_ETHER = ' [|ether]';
const ICV_BYTES = 16;
const SECTAG_BYTES = 6;
const SECTAG_WITH_SCI_BYTES = 14;
const TCI_VERSION = 0x80;
const TCI_SC = 0x20;
const TCI_CONFIDENTIALITY = 0x0c;
const TCI_FLAGS = 0x7c;
const AN_MASK = 0x03;
const SL_MASK = 0x3f;
const MACSEC_FLAGS: readonly BitToken[] = [[0x08, 'E'], [0x04, 'C'], [0x40, 'S'], [0x10, 'B'], [0x20, 'I']];

export interface MacsecContext {
  readonly linkLevel: boolean;
  readonly source: string;
  readonly destination: string;
  readonly dumpSuppressed: boolean;
}

export interface MacsecResult {
  readonly text: string;
  readonly consumesCapture?: boolean;
  readonly headerBytes?: number;
  readonly inner?: { readonly bytes: readonly number[]; readonly length: number; readonly headerBytes: number };
}

function headerText(payload: readonly number[], shortLength: number): string {
  const tci = payload[0];
  const packetNumber = ((payload[2] << 24) | (payload[3] << 16) | (payload[4] << 8) | payload[5]) >>> 0;
  let text = `an ${tci & AN_MASK}, pn ${packetNumber}, flags ${bitTokens(MACSEC_FLAGS, tci & TCI_FLAGS, 'none', '')}`;
  if (shortLength !== 0) text += `, sl ${shortLength}`;
  if (tci & TCI_SC) {
    let sci = 0n;
    for (let i = 0; i < 8; i++) sci = (sci << 8n) | BigInt(payload[6 + i]);
    text += `, sci ${sci.toString(16).padStart(16, '0')}`;
  }
  return `${text}, `;
}

export function macsecParse(payload: readonly number[], length: number, context: MacsecContext): MacsecResult {
  const captured = payload.length;
  if (captured < SECTAG_BYTES || length < SECTAG_BYTES) return { text: TRUNCATED, consumesCapture: true };
  const tci = payload[0];
  let sectagLength = SECTAG_BYTES;
  if (tci & TCI_SC) {
    sectagLength = SECTAG_WITH_SCI_BYTES;
    if (captured < SECTAG_WITH_SCI_BYTES || length < SECTAG_WITH_SCI_BYTES) return { text: TRUNCATED, consumesCapture: true };
  }
  if ((payload[1] & ~SL_MASK & 0xff) !== 0 || tci & TCI_VERSION) return { text: INVALID, consumesCapture: true };
  const shortLength = payload[1] & SL_MASK;
  const header = headerText(payload, shortLength);
  const text = context.linkLevel ? header : '';
  let remaining = length - sectagLength;
  let available = captured - sectagLength;
  if (tci & TCI_CONFIDENTIALITY) {
    const lead = context.linkLevel ? text : `${context.source} > ${context.destination} 802.1AE MACsec, ${header}`;
    return { text: context.dumpSuppressed ? lead : lead + hexAndAsciiLines(payload.slice(sectagLength), '\n\t'), headerBytes: sectagLength };
  }
  if (remaining < ICV_BYTES || available < ICV_BYTES) return { text: text + TRUNCATED, consumesCapture: true };
  remaining -= ICV_BYTES;
  available -= ICV_BYTES;
  if (shortLength !== 0) {
    if (shortLength > remaining || shortLength > available) return { text: text + TRUNCATED, consumesCapture: true };
    remaining = Math.min(remaining, shortLength);
    available = Math.min(available, shortLength);
  }
  if (available < 2) return { text: text + TRUNCATED_ETHER };
  return { text, inner: { bytes: payload.slice(sectagLength, sectagLength + available), length: remaining, headerBytes: sectagLength } };
}

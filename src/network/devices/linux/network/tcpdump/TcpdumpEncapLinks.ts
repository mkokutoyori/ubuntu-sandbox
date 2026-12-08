import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

export interface EncapLinkContext {
  readonly linkLevel: boolean;
  readonly quiet: boolean;
  readonly hexSuppressed: boolean;
  linkName(linkType: number): string | null;
  inner(linkType: number, bytes: readonly number[], length: number): string | null;
  defaultPrint(bytes: readonly number[]): string;
}

const PPI_HEADER_BYTES = 8;
const PPI_MAXIMUM_LENGTH = 65532;
const PKTAP_HEADER_BYTES = 108;
const PKT_REC_NONE = 0;
const PKT_REC_PACKET = 1;

function littleEndian(bytes: readonly number[], at: number, width: number): number {
  if (at + width > bytes.length) throw new LongjmpTruncated();
  let value = 0;
  for (let i = width - 1; i >= 0; i--) value = value * 256 + bytes[at + i];
  return value;
}

function dump(bytes: readonly number[], context: EncapLinkContext): string {
  return context.hexSuppressed || bytes.length === 0 ? '' : context.defaultPrint(bytes);
}

function ppiHeader(bytes: readonly number[], length: number, context: EncapLinkContext): string {
  const name = context.linkName(littleEndian(bytes, 4, 4)) ?? 'UNKNOWN';
  const head = context.quiet ? name : `V.${littleEndian(bytes, 0, 1)} DLT ${name} (${littleEndian(bytes, 4, 4)}) len ${littleEndian(bytes, 2, 2)}`;
  return `${head}, length ${length}: `;
}

export function ppiIfText(bytes: readonly number[], originalLength: number, context: EncapLinkContext): string {
  try {
    if (bytes.length < PPI_HEADER_BYTES) return ' [|ppi]';
    const len = littleEndian(bytes, 2, 2);
    if (len < PPI_HEADER_BYTES || len > PPI_MAXIMUM_LENGTH) return ` [length ${len} < ${PPI_HEADER_BYTES} or > ${PPI_MAXIMUM_LENGTH}] (invalid)`;
    if (bytes.length < len) return ' [|ppi]';
    const dlt = littleEndian(bytes, 4, 4);
    let text = context.linkLevel ? ppiHeader(bytes, originalLength, context) : '';
    const body = bytes.slice(len);
    const length = (originalLength - len) >>> 0;
    const printed = context.inner(dlt, body, length);
    if (printed !== null) return text + printed;
    if (!context.linkLevel) text += ppiHeader(bytes, length + len, context);
    return text + dump(body, context);
  } catch (error) {
    if (error instanceof Truncated) return ' [|ppi]';
    throw error;
  }
}

function pktapHeader(bytes: readonly number[], length: number, context: EncapLinkContext): string {
  const dlt = littleEndian(bytes, 8, 4);
  const name = context.linkName(dlt) ?? 'UNKNOWN';
  const head = context.quiet ? name : `DLT ${name} (${dlt}) len ${littleEndian(bytes, 0, 4)}`;
  return `${head}, length ${length}: `;
}

export function pktapIfText(bytes: readonly number[], originalLength: number, context: EncapLinkContext): string {
  let text = '';
  try {
    if (originalLength < PKTAP_HEADER_BYTES) return ` (packet too short, ${originalLength} < ${PKTAP_HEADER_BYTES}) (invalid)`;
    const dlt = littleEndian(bytes, 8, 4);
    const hdrlen = littleEndian(bytes, 0, 4);
    if (hdrlen < PKTAP_HEADER_BYTES) return ` (pkt_len too small, ${hdrlen} < ${PKTAP_HEADER_BYTES}) (invalid)`;
    if (hdrlen > originalLength) return ` (pkt_len too big, ${hdrlen} > ${originalLength}) (invalid)`;
    if (bytes.length < hdrlen) return ' [|pktap]';
    if (context.linkLevel) text += pktapHeader(bytes, originalLength, context);
    const length = originalLength - hdrlen;
    const body = bytes.slice(hdrlen);
    const rectype = littleEndian(bytes, 4, 4);
    if (rectype === PKT_REC_NONE) return `${text}no data`;
    if (rectype === PKT_REC_PACKET) {
      const printed = context.inner(dlt, body, length);
      if (printed !== null) return text + printed;
      if (!context.linkLevel) text += pktapHeader(bytes, length + hdrlen, context);
      return text + dump(body, context);
    }
    return text;
  } catch (error) {
    if (error instanceof Truncated) return `${text} [|pktap]`;
    throw error;
  }
}

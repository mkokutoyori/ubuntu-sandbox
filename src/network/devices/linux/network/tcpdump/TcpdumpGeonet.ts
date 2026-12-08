import { hexAndAsciiLines } from './TcpdumpHex';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

export const GEONET_ADDRESS_BYTES = 8;
export const COMMON_HEADER_BYTES = 36;

const TRUNCATED_GEONET = ' [|geonet]';
const TRUNCATED_CALM_FAST = ' [|calm_fast]';
const INVALID = ' (invalid)';

const ITS_MESSAGES: Readonly<Record<number, string>> = {
  0: 'CAM', 1: 'DENM', 101: 'TPEGM', 102: 'TSPDM', 103: 'VPM', 104: 'SRM', 105: 'SLAM', 106: 'ecoCAM', 107: 'ITM', 150: 'SA',
};
const NEXT_HEADERS: Readonly<Record<number, string>> = { 0: 'Any', 1: 'BTP-A', 2: 'BTP-B', 3: 'IPv6' };
const HEADER_TYPES: Readonly<Record<number, string>> = { 0: 'Any', 1: 'Beacon', 2: 'GeoUnicast' };
const SUBTYPED_HEADERS: Readonly<Record<number, readonly string[]>> = {
  3: ['GeoAnycastCircle', 'GeoAnycastRect', 'GeoAnycastElipse'],
  4: ['GeoBroadcastCircle', 'GeoBroadcastRect', 'GeoBroadcastElipse'],
  5: ['TopoScopeBcast-SH', 'TopoScopeBcast-MH'],
  6: ['LocService-Request', 'LocService-Reply'],
};

class Invalid extends Error {}

function reader(bytes: readonly number[]): { byteAt: (index: number) => number; u16: (index: number) => number; u32: (index: number) => number; need: (index: number, count: number) => void } {
  const byteAt = (index: number): number => {
    if (index >= bytes.length) throw new LongjmpTruncated();
    return bytes[index];
  };
  return {
    byteAt,
    u16: (index) => (byteAt(index) << 8) | byteAt(index + 1),
    u32: (index) => ((byteAt(index) << 24) | (byteAt(index + 1) << 16) | (byteAt(index + 2) << 8) | byteAt(index + 3)) >>> 0,
    need: (index, count) => {
      if (index + count > bytes.length) throw new LongjmpTruncated();
    },
  };
}

function defaultPrint(bytes: readonly number[], at: number, length: number): string {
  const available = Math.max(0, bytes.length - at);
  const dump = hexAndAsciiLines(bytes.slice(at, at + Math.min(length, available)), '\n\t');
  if (length > available) throw new TruncatedAfter(dump);
  return dump;
}

class TruncatedAfter extends LongjmpTruncated {
  constructor(readonly text: string) {
    super();
  }
}

export function geonetText(bytes: readonly number[], length: number, verbose: number, source: string | null): string {
  let text = 'GeoNet ';
  const { byteAt, u16, u32, need } = reader(bytes);
  try {
    if (source !== null) text += `src:${source}`;
    text += '; ';
    if (length < COMMON_HEADER_BYTES) {
      text += ` (common header length ${length} < ${COMMON_HEADER_BYTES})`;
      throw new Invalid();
    }
    const version = byteAt(0) >> 4;
    const nextHeader = byteAt(0) & 0x0f;
    const headerType = byteAt(1) >> 4;
    const headerSubtype = byteAt(1) & 0x0f;
    const payloadLength = u16(4);
    const hopLimit = byteAt(7);
    const nextHeaderText = NEXT_HEADERS[nextHeader] ?? 'Unknown';
    const headerTypeText = HEADER_TYPES[headerType] ?? SUBTYPED_HEADERS[headerType]?.[headerSubtype] ?? 'Unknown';
    text += `v:${version} NH:${nextHeader}-${nextHeaderText} HT:${headerType}-${headerSubtype}-${headerTypeText} HopLim:${hopLimit} Payload:${payloadLength} `;
    const address = Array.from({ length: GEONET_ADDRESS_BYTES }, (_, index) => byteAt(8 + index).toString(16).padStart(2, '0')).join(':');
    text += `GN_ADDR:${address} `;
    text += `lat:${u32(20)} `;
    text += `lon:${u32(24)}`;
    need(0, COMMON_HEADER_BYTES);
    let remaining = length - COMMON_HEADER_BYTES;
    let at = COMMON_HEADER_BYTES;
    let extendedSize = -1;
    if (headerType === 0 || headerType === 1) extendedSize = 0;
    else if (headerType === 5 && headerSubtype === 0) extendedSize = 0;
    else if (headerType === 5 && headerSubtype === 1) extendedSize = 68 - 36;
    if (extendedSize >= 0) {
      if (remaining < extendedSize) {
        text += ` (header size ${extendedSize} > ${remaining})`;
        throw new Invalid();
      }
      need(at, extendedSize);
      remaining -= extendedSize;
      at += extendedSize;
      if (nextHeader === 1 || nextHeader === 2) {
        if (remaining < 4) {
          text += ` (BTP length ${remaining} < 4)`;
          throw new Invalid();
        }
        text += `; BTP Dst:${u16(at)}`;
        text += ` Src:${u16(at + 2)}`;
        remaining -= 4;
        at += 4;
        if (remaining >= 2) {
          text += `; ItsPduHeader v:${byteAt(at)}`;
          const messageType = byteAt(at + 1);
          text += ` t:${messageType}-${ITS_MESSAGES[messageType] ?? `unknown (${messageType})`}`;
        }
      }
    }
    if (verbose) text += defaultPrint(bytes, at, remaining);
  } catch (error) {
    if (error instanceof TruncatedAfter) return text + error.text + TRUNCATED_GEONET;
    if (error instanceof Truncated) return text + TRUNCATED_GEONET;
    if (error instanceof Invalid) return text + INVALID;
    throw error;
  }
  return text;
}

export function calmFastText(bytes: readonly number[], length: number, verbose: number, source: string | null): string {
  let text = 'CALM FAST';
  const { byteAt, need } = reader(bytes);
  try {
    if (source !== null) text += ` src:${source}`;
    text += '; ';
    if (length < 2) {
      text += ` (length ${length} < 2)`;
      text += INVALID;
      need(0, length);
      return text;
    }
    text += `SrcNwref:${byteAt(0)}; `;
    text += `DstNwref:${byteAt(1)}; `;
    if (verbose) text += defaultPrint(bytes, 2, length - 2);
  } catch (error) {
    if (error instanceof TruncatedAfter) return text + error.text + TRUNCATED_CALM_FAST;
    if (error instanceof Truncated) return text + TRUNCATED_CALM_FAST;
    throw error;
  }
  return text;
}

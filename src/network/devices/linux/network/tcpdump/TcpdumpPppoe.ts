import { type PppContext, pppPrint } from './TcpdumpPpp';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const HEADER_BYTES = 6;
const MAXIMUM_TAG_PRINT = 80;
const INVALID = ' (invalid)';
const TRUNCATED = ' [|pppoe]';
const PADI = 0x09;

const CODES: Readonly<Record<number, string>> = { 0x09: 'PADI', 0x07: 'PADO', 0x19: 'PADR', 0x65: 'PADS', 0xa7: 'PADT', 0: '' };
const TAGS: Readonly<Record<number, string>> = {
  0: 'EOL', 0x0101: 'Service-Name', 0x0102: 'AC-Name', 0x0103: 'Host-Uniq', 0x0104: 'AC-Cookie', 0x0105: 'Vendor-Specific', 0x0110: 'Relay-Session-ID',
  0x0120: 'PPP-Max-Payload', 0x0201: 'Service-Name-Error', 0x0202: 'AC-System-Error', 0x0203: 'Generic-Error',
};

export interface PppoeResult {
  text: string;
  headerLength: number;
}

export function pppoePrint(bytes: readonly number[], length: number, ppp: PppContext): PppoeResult {
  let text = '';
  const byteAt = (at: number): number => {
    if (at >= bytes.length) throw new LongjmpTruncated();
    return bytes[at];
  };
  const u16 = (at: number): number => (byteAt(at) << 8) | byteAt(at + 1);
  try {
    if (length < HEADER_BYTES) return { text: ` (length ${length} < ${HEADER_BYTES})${INVALID}`, headerLength: 0 };
    let left = length - HEADER_BYTES;
    if (bytes.length < HEADER_BYTES) throw new LongjmpTruncated();
    const version = (byteAt(0) & 0xf0) >> 4;
    const type = byteAt(0) & 0x0f;
    const code = byteAt(1);
    const sessionId = u16(2);
    let payloadLength = u16(4);
    if (version !== 1) text += ` [ver ${version}]`;
    if (type !== 1) text += ` [type ${type}]`;
    text += `PPPoE ${CODES[code] ?? `PAD-${code.toString(16)}`}`;
    if (code === PADI && payloadLength > 1484 - HEADER_BYTES) text += ` [len ${payloadLength}!]`;
    if (payloadLength > left) {
      text += ` [len ${payloadLength} > ${left}!]`;
      payloadLength = left;
    }
    left = payloadLength;
    if (sessionId) text += ` [ses 0x${sessionId.toString(16)}]`;
    if (code) {
      let tagType = 0xffff;
      let at = HEADER_BYTES;
      while (tagType && at < HEADER_BYTES + payloadLength) {
        tagType = u16(at);
        const tagLength = u16(at + 2);
        at += 4;
        const name = TAGS[tagType] ?? `TAG-0x${tagType.toString(16)}`;
        if (tagLength) {
          if (at + tagLength > bytes.length) throw new LongjmpTruncated();
          let ascii = 0;
          let garbage = 0;
          let shown = '';
          for (let i = 0; i < tagLength && shown.length < MAXIMUM_TAG_PRINT - 1; i++) {
            const c = byteAt(at + i);
            if (c >= 0x20 && c <= 0x7e) {
              shown += String.fromCharCode(c);
              ascii++;
            } else {
              shown += '.';
              garbage++;
            }
          }
          if (ascii > garbage) {
            text += ` [${name} "${shown}"]`;
          } else {
            text += ` [${name} 0x`;
            for (let i = 0; i < tagLength; i++) text += byteAt(at + i).toString(16).toUpperCase().padStart(2, '0');
            text += ']';
          }
        } else {
          text += ` [${name}]`;
        }
        at += tagLength;
      }
      return { text, headerLength: HEADER_BYTES };
    }
    text += ' ';
    const result = pppPrint(bytes.slice(HEADER_BYTES), payloadLength, ppp);
    return { text: text + result.text, headerLength: HEADER_BYTES + result.headerLength };
  } catch (error) {
    if (error instanceof Truncated) return { text: text + TRUNCATED, headerLength: 0 };
    throw error;
  }
}

export function pppoeText(bytes: readonly number[], length: number, ppp: PppContext): string {
  return pppoePrint(bytes, length, ppp).text;
}

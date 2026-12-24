import { bitTokens, type BitToken } from './TcpdumpTokens';
import { hexPrintLines } from './TcpdumpHex';
import { Truncated } from './TcpdumpTruncated';

export const LWAPP_DATA_PORT = 12222;
export const LWAPP_CONTROL_PORT = 12223;

const TRANSPORT_HEADER_BYTES = 6;
const CONTROL_HEADER_BYTES = 8;
const HEADER_FLAGS: readonly BitToken[] = [[0x01, 'Last Fragment Bit'], [0x02, 'Fragment Bit'], [0x04, 'Control Bit']];

const MESSAGE_TYPES: Readonly<Record<number, string>> = {
  1: 'Discovery req', 2: 'Discovery resp', 3: 'Join req', 4: 'Join resp', 5: 'Join ack', 6: 'Join confirm', 10: 'Configure req', 11: 'Configure resp',
  12: 'Update req', 13: 'Update resp', 14: 'WTP event req', 15: 'WTP event resp', 16: 'Change state event req', 17: 'Change state event resp',
  22: 'Echo req', 23: 'Echo resp', 24: 'Image data req', 25: 'Image data resp', 26: 'Channel status req', 27: 'Channel status resp',
  30: 'Key update req', 31: 'Key update resp', 32: 'Primary discovery req', 33: 'Primary discovery resp', 34: 'Data transfer req',
  35: 'Data transfer resp', 36: 'Clear config ind', 37: 'Wlan config req', 38: 'Wlan config resp', 39: 'Mobile config req', 40: 'Mobile config resp',
};

function reader(bytes: readonly number[]): { u8: (at: number) => number; be: (at: number, width: number) => number; need: (at: number, count: number) => void } {
  const u8 = (at: number): number => {
    if (at >= bytes.length) throw new Truncated();
    return bytes[at];
  };
  return {
    u8,
    be: (at, width) => {
      let value = 0;
      for (let index = 0; index < width; index++) value = value * 256 + u8(at + index);
      return value;
    },
    need: (at, count) => {
      if (count > 0) u8(at + count - 1);
    },
  };
}

function frameKind(version: number): string {
  return (version & 0x04) !== 0 ? 'Control' : 'Data';
}

export function lwappControlText(bytes: readonly number[], length: number, verbose: number, hasApIdentity: boolean, ether: (mac: string) => string): string {
  const { u8, be, need } = reader(bytes);
  let text = '';
  try {
    if (hasApIdentity) need(0, 6);
    const base = hasApIdentity ? 6 : 0;
    need(base, TRANSPORT_HEADER_BYTES);
    const version = u8(base);
    const protocolVersion = (version & 0xc0) >> 6;
    if (protocolVersion !== 0) return `LWAPP version ${protocolVersion} packet not supported`;
    const flags = bitTokens(HEADER_FLAGS, version & 0x07, 'none');
    if (verbose < 1) return `LWAPPv${protocolVersion}, ${frameKind(version)} frame, Flags [${flags}], length ${length}`;
    let remaining = be(base + 2, 2);
    text += `LWAPPv${protocolVersion}, ${frameKind(version)} frame, Radio-id ${(version & 0x38) >> 3}, Flags [${flags}], Frag-id ${u8(base + 1)}, length ${remaining}`;
    let at: number;
    if (hasApIdentity) {
      text += `\n\tAP identity: ${ether(Array.from({ length: 6 }, (_, index) => u8(index).toString(16).padStart(2, '0')).join(':'))}`;
      at = TRANSPORT_HEADER_BYTES + 6;
    } else {
      at = TRANSPORT_HEADER_BYTES;
    }
    while (remaining !== 0) {
      need(at, CONTROL_HEADER_BYTES);
      if (remaining < CONTROL_HEADER_BYTES) {
        text += '\n\t  Msg goes past end of PDU';
        break;
      }
      const messageLength = be(at + 2, 2);
      if (remaining < CONTROL_HEADER_BYTES + messageLength) {
        text += '\n\t  Msg goes past end of PDU';
        break;
      }
      const type = u8(at);
      text += `\n\t  Msg type: ${MESSAGE_TYPES[type] ?? 'Unknown'} (${type}), Seqnum: ${u8(at + 1)}, Msg len: ${messageLength}, Session: 0x${be(at + 4, 4).toString(16).padStart(8, '0')}`;
      need(at, messageLength);
      at += CONTROL_HEADER_BYTES + messageLength;
      remaining -= CONTROL_HEADER_BYTES + messageLength;
    }
    return text;
  } catch (error) {
    if (!(error instanceof Truncated)) throw error;
    return `${text} [|lwapp_control]`;
  }
}

export function lwappDataText(bytes: readonly number[], length: number, verbose: number): string {
  const { u8, be, need } = reader(bytes);
  try {
    need(0, TRANSPORT_HEADER_BYTES);
    const version = u8(0);
    const protocolVersion = (version & 0xc0) >> 6;
    if (protocolVersion !== 0) return `LWAPP version ${protocolVersion} packet not supported`;
    const flags = bitTokens(HEADER_FLAGS, version & 0x07, 'none');
    if (verbose < 1) return `LWAPPv${protocolVersion}, ${frameKind(version)} frame, Flags [${flags}], length ${length}`;
    const total = be(2, 2);
    const radio = (version & 0x38) >> 3;
    if (total < TRANSPORT_HEADER_BYTES) return `LWAPPv${protocolVersion}, ${frameKind(version)} frame, Radio-id  ${radio}, Flags [${flags}], length ${total} < transport header length`;
    const text = `LWAPPv${protocolVersion}, ${frameKind(version)} frame, Radio-id  ${radio}, Flags [${flags}], Frag-id  ${u8(1)}, length ${total}`;
    const payloadLength = total - TRANSPORT_HEADER_BYTES;
    const available = Math.max(0, Math.min(payloadLength, bytes.length - TRANSPORT_HEADER_BYTES));
    return `${text}${payloadLength === 0 ? '' : hexPrintLines(bytes.slice(TRANSPORT_HEADER_BYTES, TRANSPORT_HEADER_BYTES + available), '\n\t')}`;
  } catch (error) {
    if (!(error instanceof Truncated)) throw error;
    return ' [|lwapp_data]';
  }
}

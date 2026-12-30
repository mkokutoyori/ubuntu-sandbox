import type { IkeExchangeMessage } from '../exchange/IkeExchange';
import { ikeDatagramBytes } from '../exchange/IkeWire';

const FIRST_PAYLOAD_OFFSET = 16;
const EXCHANGE_TYPE_OFFSET = 18;
const HEADER_LENGTH = 28;
const PAYLOAD_HEADER_LENGTH = 4;
const NOTIFY_PAYLOAD = 41;
const ENCRYPTED_PAYLOAD = 46;

const PAYLOAD_NAMES: ReadonlyMap<number, string> = new Map([
  [33, 'SA'], [34, 'KE'], [35, 'IDi'], [36, 'IDr'], [37, 'CERT'], [38, 'CERTREQ'], [39, 'AUTH'], [40, 'N'], [42, 'DELETE'],
  [43, 'VID'], [44, 'TSi'], [45, 'TSr'], [ENCRYPTED_PAYLOAD, 'ENCR'], [47, 'CFG'],
]);

const NOTIFY_NAMES: ReadonlyMap<number, string> = new Map([
  [14, 'NO_PROPOSAL_CHOSEN'], [17, 'INVALID_KE_PAYLOAD'], [24, 'AUTHENTICATION_FAILED'], [38, 'TS_UNACCEPTABLE'],
  [16388, 'NAT_DETECTION_SOURCE_IP'], [16389, 'NAT_DETECTION_DESTINATION_IP'], [16390, 'COOKIE'],
]);

const EXCHANGE_NAMES: ReadonlyMap<number, string> = new Map([
  [34, 'IKE_SA_INIT'], [35, 'IKE_AUTH'], [36, 'CREATE_CHILD_SA'], [37, 'INFORMATIONAL'],
]);

export interface Ikev2PacketEnds {
  readonly to: string;
  readonly from: string;
  readonly port: number;
}

function word(bytes: readonly number[], at: number): number {
  return ((bytes[at] ?? 0) << 8) | (bytes[at + 1] ?? 0);
}

function payloadNames(bytes: readonly number[]): string[] {
  const names: string[] = [];
  let type = bytes[FIRST_PAYLOAD_OFFSET] ?? 0;
  let at = HEADER_LENGTH;
  while (type !== 0 && at + PAYLOAD_HEADER_LENGTH <= bytes.length) {
    const notify = word(bytes, at + PAYLOAD_HEADER_LENGTH + 2);
    names.push(type === NOTIFY_PAYLOAD ? `NOTIFY(${NOTIFY_NAMES.get(notify) ?? notify})` : PAYLOAD_NAMES.get(type) ?? String(type));
    if (type === ENCRYPTED_PAYLOAD) break;
    type = bytes[at];
    at += Math.max(PAYLOAD_HEADER_LENGTH, word(bytes, at + 2));
  }
  return names;
}

const spiText = (spi: string): string => spi.replace(/^0x/, '').toUpperCase().padStart(16, '0');

export function ikev2PacketLines(action: 'Sending' | 'Received', message: IkeExchangeMessage, ends: Ikev2PacketEnds): string[] {
  const bytes = ikeDatagramBytes(message);
  const { initiatorSpi, responderSpi, messageId, fromInitiator } = message.header;
  const [first, second] = action === 'Sending' ? [`To ${ends.to}`, `From ${ends.from}`] : [`From ${ends.from}`, `To ${ends.to}`];
  return [
    `IKEv2:${action} Packet [${first}:${ends.port}/${second}:${ends.port}/VRF i0:f0]`,
    `Initiator SPI : ${spiText(initiatorSpi)} - Responder SPI : ${spiText(responderSpi)} Message id: ${messageId}`,
    `IKEv2 ${EXCHANGE_NAMES.get(bytes[EXCHANGE_TYPE_OFFSET]) ?? 'UNKNOWN'} Exchange ${fromInitiator ? 'REQUEST' : 'RESPONSE'}`,
    'Payload contents:',
    ` ${payloadNames(bytes).join(' ')}`,
  ];
}

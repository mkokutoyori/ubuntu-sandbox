const SOMEIP_PORT = 30490;
const INVALID = ' (invalid)';

const MESSAGE_TYPES: Readonly<Record<number, string>> = {
  0x00: 'REQUEST', 0x01: 'REQUEST_NO_RETURN', 0x02: 'NOTIFICATION', 0x80: 'RESPONSE', 0x81: 'ERROR', 0x20: 'TP_REQUEST', 0x21: 'TP_REQUEST_NO_RETURN',
  0x22: 'TP_NOTIFICATION', 0xa0: 'TP_RESPONSE', 0xa1: 'TP_ERROR',
};
const RETURN_CODES: readonly string[] = [
  'E_OK', 'E_NOT_OK', 'E_UNKNOWN_SERVICE', 'E_UNKNOWN_METHOD', 'E_NOT_READY', 'E_NOT_REACHABLE', 'E_TIMEOUT', 'E_WRONG_PROTOCOL_VERSION',
  'E_WRONG_INTERFACE_VERSION', 'E_MALFORMED_MESSAGE', 'E_WRONG_MESSAGE_TYPE', 'E_E2E_REPEATED', 'E_E2E_WRONG_SEQUENCE', 'E_E2E', 'E_E2E_NOT_AVAILABLE',
  'E_E2E_NO_NEW_DATA',
];

export function isSomeipPort(port: number): boolean {
  return port === SOMEIP_PORT;
}

export function someipText(bytes: readonly number[], length: number): string {
  if (length < 16) return `SOMEIP${INVALID}`;
  if (bytes.length < 16) return 'SOMEIP [|someip]';
  const u32 = (at: number): number => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
  const messageId = u32(0);
  const requestId = u32(8);
  return `SOMEIP, service ${messageId >>> 16}, ${(messageId & 0x8000) >>> 15 ? 'event' : 'method'} ${messageId & 0x7fff}, len ${u32(4)}, client ${requestId >>> 16}, session ${requestId & 0xffff}, `
    + `pver ${bytes[12]}, iver ${bytes[13]}, msgtype ${MESSAGE_TYPES[bytes[14]] ?? 'Unknown'}, retcode ${RETURN_CODES[bytes[15]] ?? 'Unknown'}\n`;
}

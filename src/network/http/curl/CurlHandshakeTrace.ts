import { alertText } from '@/network/crypto/openssl/HandshakeTraceText';
import { HANDSHAKE_MESSAGE, type TraceEvent } from '@/network/tls/handshakeTrace';
import type { TlsProtocolVersion } from '@/network/tls/legacy/legacyCipherSuites';

const MESSAGE_NAMES: Readonly<Record<number, string>> = {
  0: 'Hello request', 1: 'Client hello', 2: 'Server hello', 4: 'Newsession Ticket', 5: 'End of early data', 8: 'Encrypted Extensions',
  11: 'Certificate', 12: 'Server key exchange', 13: 'Request CERT', 14: 'Server finished', 15: 'CERT verify', 16: 'Client key exchange',
  20: 'Finished', 22: 'Certificate Status', 23: 'Supplemental data', 24: 'Key update', 67: 'Next protocol',
};

function described(event: Extract<TraceEvent, { kind: 'message' }>): string {
  if (event.content === 'change_cipher_spec') return `TLS change cipher, Change cipher spec (${event.bytes[0]})`;
  if (event.content === 'alert') return `TLS alert, ${alertText(event.bytes[1])} (${(event.bytes[0] << 8) + event.bytes[1]})`;
  return `TLS handshake, ${MESSAGE_NAMES[event.bytes[0]] ?? 'Unknown'} (${event.bytes[0]})`;
}

const carries = (event: TraceEvent, message: number): boolean =>
  event.kind === 'message' && event.content === 'handshake' && event.bytes[0] === message;

export interface CurlHandshakeLines {
  readonly handshake: readonly string[];
  readonly afterwards: readonly string[];
}

export function curlHandshakeLines(events: readonly TraceEvent[], offered: TlsProtocolVersion, negotiated: TlsProtocolVersion | null): CurlHandshakeLines {
  const messages = events.filter((event): event is Extract<TraceEvent, { kind: 'message' }> => event.kind === 'message');
  const hello = messages.findIndex((event) => carries(event, HANDSHAKE_MESSAGE.serverHello));
  const lines = messages.map((event, index) => {
    const version = hello >= 0 && index > hello && negotiated !== null ? negotiated : offered;
    return `* TLSv${version} (${event.sent ? 'OUT' : 'IN'}), ${described(event)}:`;
  });
  const ticket = messages.findIndex((event) => !event.sent && negotiated === '1.3' && carries(event, HANDSHAKE_MESSAGE.newSessionTicket));
  return ticket < 0 ? { handshake: lines, afterwards: [] } : { handshake: lines.slice(0, ticket), afterwards: lines.slice(ticket) };
}

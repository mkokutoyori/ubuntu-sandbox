import { bytesToHex } from '@/crypto/encoding';
import { ALERT_DESCRIPTION_CODE, type AlertDescription } from '@/network/tls/alerts';
import { HANDSHAKE_MESSAGE, type TraceEvent } from '@/network/tls/handshakeTrace';
import { opensslHexDump } from './OpenSslText';

const VERSION_TEXTS: Readonly<Record<number, string>> = { 0x0300: 'SSL 3.0', 0x0301: 'TLS 1.0', 0x0302: 'TLS 1.1', 0x0303: 'TLS 1.2', 0x0304: 'TLS 1.3' };
export const versionText = (code: number, otherwise = '???'): string => VERSION_TEXTS[code] ?? otherwise;

export const MESSAGE_TEXTS: Readonly<Record<number, string>> = {
  0: 'HelloRequest', 1: 'ClientHello', 2: 'ServerHello', 4: 'NewSessionTicket', 5: 'EndOfEarlyData', 8: 'EncryptedExtensions', 11: 'Certificate', 12: 'ServerKeyExchange',
  13: 'CertificateRequest', 14: 'ServerHelloDone', 15: 'CertificateVerify', 16: 'ClientKeyExchange', 20: 'Finished', 21: 'CertificateUrl', 22: 'CertificateStatus',
  23: 'SupplementalData', 24: 'KeyUpdate', 254: 'MessageHash',
};

const EXTENSION_TEXTS: Readonly<Record<number, string>> = {
  0: 'server name', 1: 'max fragment length', 2: 'client certificate URL', 3: 'trusted CA keys', 4: 'truncated HMAC', 5: 'status request', 6: 'user mapping',
  7: 'client authz', 8: 'server authz', 9: 'cert type', 10: 'supported_groups', 11: 'EC point formats', 12: 'SRP', 13: 'signature algorithms', 14: 'use SRTP',
  16: 'application layer protocol negotiation', 18: 'signed certificate timestamps', 21: 'TLS padding', 22: 'encrypt-then-mac', 23: 'extended master secret',
  35: 'session ticket', 41: 'psk', 43: 'supported versions', 45: 'psk kex modes', 47: 'certificate authorities', 49: 'post handshake auth', 51: 'key share',
  13172: 'next protocol', 65281: 'renegotiation info',
};

const HEADER_CONTENT_TYPE = 256;
const TLS_1_3 = 0x0304;
const HEADER_LENGTH = 5;
const BYTES_PER_ROW = 16;
const SOCKET_POINTER = '0x5581d2a4d8f0';
const HEADER_POINTER = '0x5581d2b0dfe3';
const BODY_POINTER = '0x5581d2b0dfe8';
const DRAIN_POINTER = '0x5581d2a09320';
const WRITE_POINTER = '0x5581d2b17210';

const alertNamed = (code: number): AlertDescription | undefined => (Object.keys(ALERT_DESCRIPTION_CODE) as AlertDescription[]).find((name) => ALERT_DESCRIPTION_CODE[name] === code);

function hexRows(bytes: Uint8Array): string[] {
  const rows: string[] = [];
  for (let at = 0; at < bytes.length; at += BYTES_PER_ROW) rows.push(`    ${bytesToHex(bytes.subarray(at, at + BYTES_PER_ROW)).replace(/..(?!$)/g, '$& ')}`);
  return rows;
}

function messageDetails(content: string, bytes: Uint8Array): string {
  if (content === 'handshake') return `, ${MESSAGE_TEXTS[bytes[0]] ?? '???'}`;
  if (content !== 'alert') return '';
  return `, ${bytes[0] === 1 ? 'warning' : 'fatal'} ${alertNamed(bytes[1]) ?? '???'}`;
}

const CONTENT_TEXTS = { handshake: 'Handshake', alert: 'Alert', change_cipher_spec: 'ChangeCipherSpec', application_data: 'ApplicationData' } as const;

export function messageLines(event: TraceEvent, version: number): string[] {
  if (event.kind === 'wire' || event.kind === 'unread' || (event.kind === 'message' && event.content === 'change_cipher_spec' && !event.sent)) return [];
  const row = (shown: number, name: string, bytes: Uint8Array, details = ''): string[] => [
    `${event.sent ? '>>>' : '<<<'} ${shown in VERSION_TEXTS ? `${versionText(shown)}, ${name}` : `Not TLS data or unknown version (version=${shown}, content_type=${HEADER_CONTENT_TYPE})`} [length ${bytes.length.toString(16).padStart(4, '0')}]${details}`, ...hexRows(bytes),
  ];
  if (event.kind === 'header') return row((event.bytes[1] << 8) | event.bytes[2], 'RecordHeader', event.bytes);
  if (event.kind === 'inner') return row(event.sent ? 0x0303 : version, 'InnerContent', Uint8Array.of(event.type));
  return row(version, CONTENT_TEXTS[event.content], event.bytes, messageDetails(event.content, event.bytes));
}

export function transferLines(event: TraceEvent): string[] {
  if (event.kind !== 'wire' || event.bytes.length === 0) return [];
  const { length } = event.bytes;
  const pointer = event.sent ? WRITE_POINTER : length === HEADER_LENGTH ? HEADER_POINTER : BODY_POINTER;
  return [
    `${event.sent ? 'write to' : 'read from'} ${SOCKET_POINTER} [${pointer}] (${length} bytes => ${length} (0x${length.toString(16).toUpperCase()}))`,
    ...opensslHexDump(event.bytes, ''),
  ];
}

const LARGEST_READ = 8192;

export function drainedLines(bytes: Uint8Array): string[] {
  const read = (count: string): string => `read from ${SOCKET_POINTER} [${DRAIN_POINTER}] (${LARGEST_READ} bytes => ${count})`;
  const lines: string[] = [];
  for (let at = 0; at < bytes.length; at += LARGEST_READ) {
    const part = bytes.subarray(at, at + LARGEST_READ);
    lines.push(read(`${part.length} (0x${part.length.toString(16).toUpperCase()})`), ...opensslHexDump(part, ''));
  }
  return [...lines, read('0')];
}

const u16 = (bytes: Uint8Array, at: number): number => (bytes[at] << 8) | bytes[at + 1];
const u24 = (bytes: Uint8Array, at: number): number => (bytes[at] << 16) | u16(bytes, at + 1);

function extensionBlock(bytes: Uint8Array, at: number): readonly (readonly [number, Uint8Array])[] {
  const extensions: (readonly [number, Uint8Array])[] = [];
  if (at + 2 > bytes.length) return extensions;
  const end = at + 2 + u16(bytes, at);
  for (let next = at + 2; next + 4 <= end;) {
    const length = u16(bytes, next + 2);
    extensions.push([u16(bytes, next), bytes.subarray(next + 4, next + 4 + length)]);
    next += 4 + length;
  }
  return extensions;
}

function certificateExtensions(bytes: Uint8Array): readonly (readonly [number, Uint8Array])[] {
  const found: (readonly [number, Uint8Array])[] = [];
  const start = 5 + bytes[4];
  for (let at = start + 3; at < start + 3 + u24(bytes, start);) {
    const block = at + 3 + u24(bytes, at);
    found.push(...extensionBlock(bytes, block));
    at = block + 2 + u16(bytes, block);
  }
  return found;
}

function ticketExtensions(bytes: Uint8Array): readonly (readonly [number, Uint8Array])[] {
  const ticket = 13 + bytes[12];
  return extensionBlock(bytes, ticket + 2 + u16(bytes, ticket));
}

function clientHelloExtensions(bytes: Uint8Array): ReturnType<typeof extensionBlock> {
  const suites = 38 + 1 + bytes[38];
  const compression = suites + 2 + ((bytes[suites] << 8) | bytes[suites + 1]);
  return extensionBlock(bytes, compression + 1 + bytes[compression]);
}

export function extensionLines(event: TraceEvent, version: number, sender: 'client' | 'server'): string[] {
  if (event.kind !== 'message' || event.sent || event.content !== 'handshake') return [];
  const { bytes } = event;
  const extensions = bytes[0] === HANDSHAKE_MESSAGE.clientHello ? clientHelloExtensions(bytes) : bytes[0] === HANDSHAKE_MESSAGE.serverHello ? extensionBlock(bytes, 38 + 1 + bytes[38] + 3)
    : bytes[0] === HANDSHAKE_MESSAGE.encryptedExtensions ? extensionBlock(bytes, 4)
      : version !== TLS_1_3 ? [] : bytes[0] === HANDSHAKE_MESSAGE.certificate ? certificateExtensions(bytes)
        : bytes[0] === HANDSHAKE_MESSAGE.certificateRequest ? extensionBlock(bytes, 5 + bytes[4])
          : bytes[0] === HANDSHAKE_MESSAGE.newSessionTicket ? ticketExtensions(bytes) : [];
  return extensions.flatMap(([type, data]) => [
    `TLS ${sender} extension "${EXTENSION_TEXTS[type] ?? 'unknown'}" (id=${type}), len=${data.length}`, ...opensslHexDump(data, ''),
  ]);
}

export const READ_STATES: Readonly<Record<number, string>> = {
  2: 'SSLv3/TLS read server hello', 4: 'SSLv3/TLS read server session ticket', 8: 'TLSv1.3 read encrypted extensions', 11: 'SSLv3/TLS read server certificate',
  12: 'SSLv3/TLS read server key exchange', 13: 'SSLv3/TLS read server certificate request', 14: 'SSLv3/TLS read server done',
  15: 'TLSv1.3 read server certificate verify', 20: 'SSLv3/TLS read finished', 22: 'SSLv3/TLS read certificate status', 24: 'TLSv1.3 read server key update',
};
export const WRITE_STATES: Readonly<Record<number, string>> = {
  1: 'SSLv3/TLS write client hello', 5: 'TLSv1.3 write end of early data', 11: 'SSLv3/TLS write client certificate', 15: 'SSLv3/TLS write certificate verify',
  16: 'SSLv3/TLS write client key exchange', 20: 'SSLv3/TLS write finished', 24: 'TLSv1.3 write client key update',
};

export const SERVER_READ_STATES: Readonly<Record<number, string>> = {
  1: 'SSLv3/TLS read client hello', 5: 'TLSv1.3 read end of early data', 11: 'SSLv3/TLS read client certificate', 15: 'SSLv3/TLS read certificate verify',
  16: 'SSLv3/TLS read client key exchange', 20: 'SSLv3/TLS read finished', 24: 'TLSv1.3 read client key update',
};
export const SERVER_WRITE_STATES: Readonly<Record<number, string>> = {
  0: 'SSLv3/TLS write hello request', 2: 'SSLv3/TLS write server hello', 4: 'SSLv3/TLS write session ticket', 8: 'TLSv1.3 write encrypted extensions',
  11: 'SSLv3/TLS write certificate', 12: 'SSLv3/TLS write key exchange', 13: 'SSLv3/TLS write certificate request', 14: 'SSLv3/TLS write server done',
  15: 'TLSv1.3 write server certificate verify', 20: 'SSLv3/TLS write finished', 22: 'SSLv3/TLS write certificate status', 24: 'TLSv1.3 write server key update',
};

const ALERT_TEXTS: Readonly<Partial<Record<AlertDescription, string>>> = {
  unexpected_message: 'unexpected_message', unknown_ca: 'unknown CA', unknown_psk_identity: 'unknown PSK identity', missing_extension: 'unknown',
  certificate_required: 'unknown', inappropriate_fallback: 'unknown',
};
export const alertText = (code: number): string => {
  const name = alertNamed(code);
  return name === undefined ? 'unknown' : ALERT_TEXTS[name] ?? name.replace(/_/g, ' ');
};

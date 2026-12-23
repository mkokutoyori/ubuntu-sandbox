import { concatBytes } from '@/crypto/encoding';

export const PROTOCOL_RDP = 0x00000000;
export const PROTOCOL_SSL = 0x00000001;
export const PROTOCOL_HYBRID = 0x00000002;

export const SSL_REQUIRED_BY_SERVER = 0x00000001;
export const SSL_NOT_ALLOWED_BY_SERVER = 0x00000002;
export const HYBRID_REQUIRED_BY_SERVER = 0x00000005;

export const RDP_SECURITY_LAYER = 0;
export const NEGOTIATE_SECURITY_LAYER = 1;
export const TLS_SECURITY_LAYER = 2;

export interface RdpServerSecurity {
  readonly networkLevelAuthentication: boolean;
  readonly securityLayer: number;
}

export type RdpNegotiationAnswer =
  | { readonly kind: 'selected'; readonly protocol: number }
  | { readonly kind: 'failure'; readonly code: number };

const TPKT_VERSION = 3;
const TPKT_HEADER_LENGTH = 4;
const X224_HEADER_LENGTH = 7;
const X224_CONNECTION_REQUEST = 0xe0;
const X224_CONNECTION_CONFIRM = 0xd0;
const NEGOTIATION_BLOCK_LENGTH = 8;
const NEGOTIATION_REQUEST = 0x01;
const NEGOTIATION_RESPONSE = 0x02;
const NEGOTIATION_FAILURE = 0x03;
const NO_REFERENCE = 0x0000;
const SERVER_REFERENCE = 0x1234;
const NO_FLAGS = 0x00;
const EXTENDED_CLIENT_DATA_SUPPORTED = 0x01;
const DYNVC_GFX_PROTOCOL_SUPPORTED = 0x02;
const NEGRSP_FLAG_RESERVED = 0x04;
const RESTRICTED_ADMIN_MODE_SUPPORTED = 0x08;
const REDIRECTED_AUTHENTICATION_MODE_SUPPORTED = 0x10;
const SERVER_CAPABILITIES = EXTENDED_CLIENT_DATA_SUPPORTED | DYNVC_GFX_PROTOCOL_SUPPORTED | NEGRSP_FLAG_RESERVED
  | RESTRICTED_ADMIN_MODE_SUPPORTED | REDIRECTED_AUTHENTICATION_MODE_SUPPORTED;

export function wireBytes(data: unknown): Uint8Array {
  if (data instanceof Uint8Array) return data;
  return Uint8Array.from(String(data), (character) => character.charCodeAt(0) & 0xff);
}

export function encodeTpkt(payload: Uint8Array): Uint8Array {
  const length = payload.length + TPKT_HEADER_LENGTH;
  return concatBytes([new Uint8Array([TPKT_VERSION, 0, (length >> 8) & 0xff, length & 0xff]), payload]);
}

export function decodeTpkt(data: Uint8Array): { payload: Uint8Array; consumed: number } | null {
  if (data.length < TPKT_HEADER_LENGTH || data[0] !== TPKT_VERSION) return null;
  const length = (data[2] << 8) | data[3];
  if (length < TPKT_HEADER_LENGTH || data.length < length) return null;
  return { payload: data.subarray(TPKT_HEADER_LENGTH, length), consumed: length };
}

function encodeX224(
  code: number, sourceReference: number, cookie: string, blockType: number, flags: number, value: number,
): Uint8Array {
  const block = new Uint8Array([
    blockType, flags, NEGOTIATION_BLOCK_LENGTH, 0, value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >> 24) & 0xff,
  ]);
  const cookieBytes = wireBytes(cookie);
  const lengthIndicator = X224_HEADER_LENGTH + cookieBytes.length + block.length - 1;
  return concatBytes([new Uint8Array([lengthIndicator, code, 0, 0, sourceReference >> 8, sourceReference & 0xff, 0]), cookieBytes, block]);
}

function negotiationBlock(payload: Uint8Array): { type: number; value: number } | null {
  if (payload.length < X224_HEADER_LENGTH + NEGOTIATION_BLOCK_LENGTH) return null;
  const block = payload.subarray(payload.length - NEGOTIATION_BLOCK_LENGTH);
  return { type: block[0], value: block[4] | (block[5] << 8) | (block[6] << 16) | (block[7] << 24) };
}

export function encodeX224ConnectionRequest(requestedProtocols: number, userName?: string): Uint8Array {
  const cookie = userName === undefined ? '' : `Cookie: mstshash=${userName}\r\n`;
  return encodeX224(X224_CONNECTION_REQUEST, NO_REFERENCE, cookie, NEGOTIATION_REQUEST, NO_FLAGS, requestedProtocols);
}

export function decodeX224ConnectionRequest(payload: Uint8Array): { requestedProtocols: number } | null {
  if (payload.length < 2 || payload[1] !== X224_CONNECTION_REQUEST) return null;
  const block = negotiationBlock(payload);
  return { requestedProtocols: block?.type === NEGOTIATION_REQUEST ? block.value : PROTOCOL_RDP };
}

export function encodeX224ConnectionConfirm(answer: RdpNegotiationAnswer): Uint8Array {
  return answer.kind === 'selected'
    ? encodeX224(X224_CONNECTION_CONFIRM, SERVER_REFERENCE, '', NEGOTIATION_RESPONSE, SERVER_CAPABILITIES, answer.protocol)
    : encodeX224(X224_CONNECTION_CONFIRM, SERVER_REFERENCE, '', NEGOTIATION_FAILURE, NO_FLAGS, answer.code);
}

export function decodeX224ConnectionConfirm(payload: Uint8Array): RdpNegotiationAnswer | null {
  if (payload.length < 2 || payload[1] !== X224_CONNECTION_CONFIRM) return null;
  const block = negotiationBlock(payload);
  if (block?.type === NEGOTIATION_RESPONSE) return { kind: 'selected', protocol: block.value };
  return block?.type === NEGOTIATION_FAILURE ? { kind: 'failure', code: block.value } : null;
}

export function selectSecurityProtocol(security: RdpServerSecurity, requestedProtocols: number): RdpNegotiationAnswer {
  if ((requestedProtocols & PROTOCOL_HYBRID) !== 0 && (security.networkLevelAuthentication || security.securityLayer !== RDP_SECURITY_LAYER)) {
    return { kind: 'selected', protocol: PROTOCOL_HYBRID };
  }
  if (security.networkLevelAuthentication) return { kind: 'failure', code: HYBRID_REQUIRED_BY_SERVER };
  if ((requestedProtocols & PROTOCOL_SSL) !== 0) {
    return security.securityLayer === RDP_SECURITY_LAYER
      ? { kind: 'failure', code: SSL_NOT_ALLOWED_BY_SERVER }
      : { kind: 'selected', protocol: PROTOCOL_SSL };
  }
  return security.securityLayer === TLS_SECURITY_LAYER
    ? { kind: 'failure', code: SSL_REQUIRED_BY_SERVER }
    : { kind: 'selected', protocol: PROTOCOL_RDP };
}

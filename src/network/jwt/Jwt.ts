import { rsaVerify, type RsaPublicKey } from '@/crypto/rsa';
import { hmac } from '@/crypto/mac';
import { SHA256 } from '@/crypto/hash';
import { bytesToUtf8, utf8ToBytes } from '@/crypto/encoding';

export type JwtStatus =
  | 'Ok' | 'JwtMissed' | 'JwtNotYetValid' | 'JwtExpired' | 'JwtBadFormat' | 'JwtHeaderParseErrorBadBase64'
  | 'JwtHeaderParseErrorBadJson' | 'JwtHeaderBadAlg' | 'JwtHeaderNotImplementedAlg' | 'JwtHeaderBadKid'
  | 'JwtPayloadParseErrorBadBase64' | 'JwtPayloadParseErrorBadJson' | 'JwtPayloadParseErrorIssNotString'
  | 'JwtPayloadParseErrorExpNotInteger' | 'JwtPayloadParseErrorNbfNotInteger' | 'JwtPayloadParseErrorAudNotString'
  | 'JwtSignatureParseErrorBadBase64' | 'JwtUnknownIssuer' | 'JwtAudienceNotAllowed' | 'JwtVerificationFail'
  | 'JwksParseError' | 'JwksNoKeys' | 'JwksBadKeys' | 'JwksNoValidKeys' | 'JwksKidAlgMismatch' | 'JwksRsaParseError';

export const JWT_STATUS_TEXT: Readonly<Record<JwtStatus, string>> = {
  Ok: 'OK',
  JwtMissed: 'Jwt is missing',
  JwtNotYetValid: 'Jwt not yet valid',
  JwtExpired: 'Jwt is expired',
  JwtBadFormat: 'Jwt is not in the form of Header.Payload.Signature with two dots and 3 sections',
  JwtHeaderParseErrorBadBase64: 'Jwt header is an invalid Base64url encoded',
  JwtHeaderParseErrorBadJson: 'Jwt header is an invalid JSON',
  JwtHeaderBadAlg: 'Jwt header [alg] field is required and must be a string',
  JwtHeaderNotImplementedAlg: 'Jwt header [alg] is not supported',
  JwtHeaderBadKid: 'Jwt header [kid] field is not a string',
  JwtPayloadParseErrorBadBase64: 'Jwt payload is an invalid Base64url encoded',
  JwtPayloadParseErrorBadJson: 'Jwt payload is an invalid JSON',
  JwtPayloadParseErrorIssNotString: 'Jwt payload [iss] field is not a string',
  JwtPayloadParseErrorExpNotInteger: 'Jwt payload [exp] field is not an integer',
  JwtPayloadParseErrorNbfNotInteger: 'Jwt payload [nbf] field is not an integer',
  JwtPayloadParseErrorAudNotString: 'Jwt payload [aud] field is not a string or string list',
  JwtSignatureParseErrorBadBase64: 'Jwt signature is an invalid Base64url encoded',
  JwtUnknownIssuer: 'Jwt issuer is not configured',
  JwtAudienceNotAllowed: 'Audiences in Jwt are not allowed',
  JwtVerificationFail: 'Jwt verification fails',
  JwksParseError: 'Jwks is an invalid JSON',
  JwksNoKeys: 'Jwks does not have [keys] field',
  JwksBadKeys: '[keys] in Jwks is not an array',
  JwksNoValidKeys: "Jwks doesn't have any valid public key",
  JwksKidAlgMismatch: "Jwks doesn't have key to match kid or alg from Jwt",
  JwksRsaParseError: 'Jwks RSA [n] or [e] field is missing or has a parse error',
};

export const DEFAULT_CLOCK_SKEW_SECONDS = 60;

export function base64UrlDecode(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text.replace(/=+$/, ''))) return null;
  const padded = text.replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/');
  const remainder = padded.length % 4;
  if (remainder === 1) return null;
  const binary = atob(padded + '='.repeat((4 - remainder) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export interface Jwk {
  readonly kid: string | null;
  readonly alg: string | null;
  readonly kty: 'RSA' | 'oct';
  readonly rsa?: RsaPublicKey;
  readonly secret?: Uint8Array;
}

export type JwksParse = { readonly ok: true; readonly keys: readonly Jwk[] } | { readonly ok: false; readonly status: JwtStatus };

function bigFromBase64Url(text: unknown): bigint | null {
  if (typeof text !== 'string') return null;
  const bytes = base64UrlDecode(text);
  if (bytes === null || bytes.length === 0) return null;
  return BigInt('0x' + Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(''));
}

export function parseJwks(text: string): JwksParse {
  let document: unknown;
  try { document = JSON.parse(text); } catch { return { ok: false, status: 'JwksParseError' }; }
  if (document === null || typeof document !== 'object') return { ok: false, status: 'JwksParseError' };
  const list = (document as Record<string, unknown>)['keys'];
  if (list === undefined) return { ok: false, status: 'JwksNoKeys' };
  if (!Array.isArray(list)) return { ok: false, status: 'JwksBadKeys' };
  const keys: Jwk[] = [];
  for (const raw of list) {
    if (raw === null || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const kid = typeof entry['kid'] === 'string' ? entry['kid'] : null;
    const alg = typeof entry['alg'] === 'string' ? entry['alg'] : null;
    if (entry['kty'] === 'RSA') {
      const n = bigFromBase64Url(entry['n']);
      const e = bigFromBase64Url(entry['e']);
      if (n === null || e === null) return { ok: false, status: 'JwksRsaParseError' };
      keys.push({ kid, alg, kty: 'RSA', rsa: { n, e } });
    } else if (entry['kty'] === 'oct' && typeof entry['k'] === 'string') {
      const secret = base64UrlDecode(entry['k']);
      if (secret !== null) keys.push({ kid, alg, kty: 'oct', secret });
    }
  }
  return keys.length === 0 ? { ok: false, status: 'JwksNoValidKeys' } : { ok: true, keys };
}

export interface ParsedJwt {
  readonly alg: string;
  readonly kid: string | null;
  readonly issuer: string | null;
  readonly audiences: readonly string[];
  readonly expiresAt: number | null;
  readonly notBefore: number | null;
  readonly signingInput: Uint8Array;
  readonly signature: Uint8Array;
}

const IMPLEMENTED = new Set(['RS256', 'HS256']);

export function parseJwt(token: string): ParsedJwt | JwtStatus {
  const parts = token.split('.').filter((section) => section.length > 0);
  if (parts.length !== 3) return 'JwtBadFormat';
  const headerBytes = base64UrlDecode(parts[0]);
  if (headerBytes === null) return 'JwtHeaderParseErrorBadBase64';
  let header: unknown;
  try { header = JSON.parse(bytesToUtf8(headerBytes)); } catch { return 'JwtHeaderParseErrorBadJson'; }
  if (header === null || typeof header !== 'object') return 'JwtHeaderParseErrorBadJson';
  const head = header as Record<string, unknown>;
  if (typeof head['alg'] !== 'string') return 'JwtHeaderBadAlg';
  if (!IMPLEMENTED.has(head['alg'])) return 'JwtHeaderNotImplementedAlg';
  if (head['kid'] !== undefined && typeof head['kid'] !== 'string') return 'JwtHeaderBadKid';
  const payloadBytes = base64UrlDecode(parts[1]);
  if (payloadBytes === null) return 'JwtPayloadParseErrorBadBase64';
  let payload: unknown;
  try { payload = JSON.parse(bytesToUtf8(payloadBytes)); } catch { return 'JwtPayloadParseErrorBadJson'; }
  if (payload === null || typeof payload !== 'object') return 'JwtPayloadParseErrorBadJson';
  const claims = payload as Record<string, unknown>;
  if (claims['iss'] !== undefined && typeof claims['iss'] !== 'string') return 'JwtPayloadParseErrorIssNotString';
  if (claims['nbf'] !== undefined && !Number.isInteger(claims['nbf'])) return 'JwtPayloadParseErrorNbfNotInteger';
  if (claims['exp'] !== undefined && !Number.isInteger(claims['exp'])) return 'JwtPayloadParseErrorExpNotInteger';
  const aud = claims['aud'];
  if (aud !== undefined && typeof aud !== 'string' && !(Array.isArray(aud) && aud.every((entry) => typeof entry === 'string'))) {
    return 'JwtPayloadParseErrorAudNotString';
  }
  const signature = base64UrlDecode(parts[2]);
  if (signature === null) return 'JwtSignatureParseErrorBadBase64';
  return {
    alg: head['alg'], kid: typeof head['kid'] === 'string' ? head['kid'] : null,
    issuer: typeof claims['iss'] === 'string' ? claims['iss'] : null,
    audiences: aud === undefined ? [] : typeof aud === 'string' ? [aud] : (aud as string[]),
    expiresAt: claims['exp'] === undefined ? null : Number(claims['exp']),
    notBefore: claims['nbf'] === undefined ? null : Number(claims['nbf']),
    signingInput: utf8ToBytes(`${parts[0]}.${parts[1]}`), signature,
  };
}

export function verifyTimeConstraint(jwt: ParsedJwt, nowSeconds: number, skewSeconds = DEFAULT_CLOCK_SKEW_SECONDS): JwtStatus {
  if (jwt.notBefore !== null && nowSeconds + skewSeconds < jwt.notBefore) return 'JwtNotYetValid';
  if (jwt.expiresAt !== null && jwt.expiresAt !== 0 && nowSeconds > jwt.expiresAt + skewSeconds) return 'JwtExpired';
  return 'Ok';
}

export function verifySignature(jwt: ParsedJwt, keys: readonly Jwk[]): JwtStatus {
  let matched = false;
  for (const key of keys) {
    if (jwt.kid !== null && key.kid !== null && key.kid !== jwt.kid) continue;
    if (key.alg !== null && key.alg !== jwt.alg) continue;
    if (jwt.alg === 'RS256' && key.kty !== 'RSA') continue;
    if (jwt.alg === 'HS256' && key.kty !== 'oct') continue;
    matched = true;
    if (jwt.alg === 'RS256' && key.rsa !== undefined && rsaVerify(key.rsa, jwt.signingInput, jwt.signature, 'sha256')) return 'Ok';
    if (jwt.alg === 'HS256' && key.secret !== undefined) {
      const expected = hmac(SHA256, key.secret, jwt.signingInput);
      if (expected.length === jwt.signature.length && expected.every((byte, index) => byte === jwt.signature[index])) return 'Ok';
    }
  }
  return matched ? 'JwtVerificationFail' : 'JwksKidAlgMismatch';
}

import { createAesEncryptor } from '@/crypto/cipher/aes';
import { IPAddress, IPv6Address } from '@/network/core/types';
import { sipHash24 } from '@/network/rsyslog/SipHash';

export type CookieAlgorithm = 'siphash24' | 'aes';

export const CLIENT_COOKIE_LENGTH = 8;
export const SERVER_COOKIE_LENGTH = 16;
export const COOKIE_LENGTH = CLIENT_COOKIE_LENGTH + SERVER_COOKIE_LENGTH;
export const COOKIE_SECRET_LENGTH = 16;
export const COOKIE_VERSION_1 = 1;
export const COOKIE_MAX_FUTURE_SECONDS = 300;
export const COOKIE_MAX_AGE_SECONDS = 3600;

const AES_BLOCK = 16;
const HEADER_LENGTH = 16;

export interface CookieSecrets {
  readonly primary: Uint8Array;
  readonly alternates: readonly Uint8Array[];
}

export interface ServerCookieInput {
  readonly algorithm: CookieAlgorithm;
  readonly secret: Uint8Array;
  readonly clientCookie: Uint8Array;
  readonly when: number;
  readonly nonce: number;
  readonly peer: IPAddress | IPv6Address;
}

export interface CookieAssessment {
  readonly clientCookie: Uint8Array;
  readonly serverCookieValid: boolean;
}

function peerBytes(peer: IPAddress | IPv6Address): Uint8Array {
  if (peer instanceof IPAddress) return Uint8Array.from(peer.getOctets());
  const bytes = new Uint8Array(16);
  peer.getHextets().forEach((hextet, index) => {
    bytes[index * 2] = hextet >> 8;
    bytes[index * 2 + 1] = hextet & 0xff;
  });
  return bytes;
}

function putUint32(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function getUint32(source: Uint8Array, offset: number): number {
  return ((source[offset] << 24) | (source[offset + 1] << 16) | (source[offset + 2] << 8) | source[offset + 3]) >>> 0;
}

function foldedBlock(block: Uint8Array): Uint8Array {
  const folded = new Uint8Array(8);
  for (let index = 0; index < 8; index++) folded[index] = block[index] ^ block[index + 8];
  return folded;
}

function siphashDigest(secret: Uint8Array, header: Uint8Array, peer: Uint8Array): Uint8Array {
  const input = new Uint8Array(HEADER_LENGTH + peer.length);
  input.set(header, 0);
  input.set(peer, HEADER_LENGTH);
  return sipHash24(input, secret.subarray(0, COOKIE_SECRET_LENGTH));
}

function aesDigest(secret: Uint8Array, header: Uint8Array, peer: Uint8Array): Uint8Array {
  const encrypt = createAesEncryptor(secret.subarray(0, COOKIE_SECRET_LENGTH));
  const block = new Uint8Array(AES_BLOCK);
  block.set(foldedBlock(encrypt(header)), 0);
  if (peer.length === 4) {
    block.set(peer, 8);
    return foldedBlock(encrypt(block));
  }
  block.set(peer.subarray(0, 8), 8);
  const second = new Uint8Array(AES_BLOCK);
  second.set(foldedBlock(encrypt(block)), 0);
  second.set(peer.subarray(8, 16), 8);
  return foldedBlock(encrypt(second));
}

export function serverCookie(input: ServerCookieInput): Uint8Array {
  const cookie = new Uint8Array(COOKIE_LENGTH);
  cookie.set(input.clientCookie.subarray(0, CLIENT_COOKIE_LENGTH), 0);
  if (input.algorithm === 'siphash24') {
    cookie[8] = COOKIE_VERSION_1;
  } else {
    putUint32(cookie, 8, input.nonce);
  }
  putUint32(cookie, 12, input.when);
  const peer = peerBytes(input.peer);
  const header = cookie.subarray(0, HEADER_LENGTH);
  const digest = input.algorithm === 'siphash24' ? siphashDigest(input.secret, header, peer) : aesDigest(input.secret, header, peer);
  cookie.set(digest.subarray(0, 8), HEADER_LENGTH);
  return cookie;
}

function serialAfter(a: number, b: number): boolean {
  return ((a - b) | 0) > 0;
}

function serialBefore(a: number, b: number): boolean {
  return ((a - b) | 0) < 0;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function assessCookie(
  algorithm: CookieAlgorithm, secrets: CookieSecrets, received: Uint8Array, peer: IPAddress | IPv6Address, now: number,
): CookieAssessment | null {
  if (received.length < CLIENT_COOKIE_LENGTH) return null;
  const clientCookie = received.slice(0, CLIENT_COOKIE_LENGTH);
  if (received.length !== COOKIE_LENGTH) return { clientCookie, serverCookieValid: false };
  const nonce = getUint32(received, 8);
  const when = getUint32(received, 12);
  if (serialAfter(when, now + COOKIE_MAX_FUTURE_SECONDS) || serialBefore(when, now - COOKIE_MAX_AGE_SECONDS)) {
    return { clientCookie, serverCookieValid: false };
  }
  const matches = [secrets.primary, ...secrets.alternates].some((secret) => sameBytes(
    received, serverCookie({ algorithm, secret, clientCookie, when, nonce, peer }),
  ));
  return { clientCookie, serverCookieValid: matches };
}

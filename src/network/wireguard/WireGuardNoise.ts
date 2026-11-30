import { blake2s, hmacBlake2s, Blake2s } from '@/crypto/hash/blake2s';
import { chacha20Poly1305Decrypt, chacha20Poly1305Encrypt } from '@/crypto/cipher/chacha20Poly1305';
import { clampScalar, isAllZero, x25519, x25519Base } from '@/crypto/ecc/x25519';
import { systemRandom, type RandomSource } from '@/crypto/random';

export const KEY_LEN = 32;
export const HASH_LEN = 32;
export const TAG_LEN = 16;
export const TIMESTAMP_LEN = 12;
export const COOKIE_LEN = 16;

export const MESSAGE_INITIATION = 1;
export const MESSAGE_RESPONSE = 2;
export const MESSAGE_COOKIE = 3;
export const MESSAGE_DATA = 4;

export const INITIATION_LEN = 148;
export const RESPONSE_LEN = 92;
export const DATA_HEADER_LEN = 16;

const HANDSHAKE_NAME = new TextEncoder().encode('Noise_IKpsk2_25519_ChaChaPoly_BLAKE2s');
const IDENTIFIER_NAME = new TextEncoder().encode('WireGuard v1 zx2c4 Jason@zx2c4.com');
const MAC1_LABEL = new TextEncoder().encode('mac1----');

const INITIAL_CHAINING_KEY = blake2s(HANDSHAKE_NAME);
const INITIAL_HASH = new Blake2s().update(INITIAL_CHAINING_KEY).update(IDENTIFIER_NAME).digest();

export function concat(...parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index++) diff |= a[index] ^ b[index];
  return diff === 0;
}

export function generatePrivateKey(random: RandomSource = systemRandom): Uint8Array {
  return clampScalar(random(KEY_LEN));
}

export function publicKeyOf(privateKey: Uint8Array): Uint8Array {
  return x25519Base(privateKey);
}

function kdf(chainingKey: Uint8Array, data: Uint8Array, outputs: 1 | 2 | 3): Uint8Array[] {
  const secret = hmacBlake2s(chainingKey, data);
  const first = hmacBlake2s(secret, Uint8Array.of(1));
  if (outputs === 1) return [first];
  const second = hmacBlake2s(secret, concat(first, Uint8Array.of(2)));
  if (outputs === 2) return [first, second];
  const third = hmacBlake2s(secret, concat(second, Uint8Array.of(3)));
  return [first, second, third];
}

function mixHash(hash: Uint8Array, data: Uint8Array): Uint8Array {
  return new Blake2s().update(hash).update(data).digest();
}

function mixDh(state: NoiseState, privateKey: Uint8Array, publicKey: Uint8Array): Uint8Array | null {
  const shared = x25519(privateKey, publicKey);
  if (isAllZero(shared)) return null;
  const [chainingKey, key] = kdf(state.chainingKey, shared, 2);
  state.chainingKey = chainingKey;
  return key;
}

function mixPrecomputedDh(state: NoiseState, precomputed: Uint8Array): Uint8Array | null {
  if (isAllZero(precomputed)) return null;
  const [chainingKey, key] = kdf(state.chainingKey, precomputed, 2);
  state.chainingKey = chainingKey;
  return key;
}

function mixPsk(state: NoiseState, psk: Uint8Array): Uint8Array {
  const [chainingKey, temp, key] = kdf(state.chainingKey, psk, 3);
  state.chainingKey = chainingKey;
  state.hash = mixHash(state.hash, temp);
  return key;
}

function nonceOf(counter: bigint): Uint8Array {
  const nonce = new Uint8Array(12);
  new DataView(nonce.buffer).setBigUint64(4, counter, true);
  return nonce;
}

export function aeadSeal(key: Uint8Array, counter: bigint, aad: Uint8Array, plaintext: Uint8Array): Uint8Array {
  const { ciphertext, tag } = chacha20Poly1305Encrypt(key, nonceOf(counter), aad, plaintext);
  return concat(ciphertext, tag);
}

export function aeadOpen(key: Uint8Array, counter: bigint, aad: Uint8Array, sealed: Uint8Array): Uint8Array | null {
  if (sealed.length < TAG_LEN) return null;
  return chacha20Poly1305Decrypt(key, nonceOf(counter), aad, sealed.subarray(0, sealed.length - TAG_LEN), sealed.subarray(sealed.length - TAG_LEN));
}

function messageEncrypt(state: NoiseState, key: Uint8Array, plaintext: Uint8Array): Uint8Array {
  const sealed = aeadSeal(key, 0n, state.hash, plaintext);
  state.hash = mixHash(state.hash, sealed);
  return sealed;
}

function messageDecrypt(state: NoiseState, key: Uint8Array, sealed: Uint8Array): Uint8Array | null {
  const plaintext = aeadOpen(key, 0n, state.hash, sealed);
  if (plaintext === null) return null;
  state.hash = mixHash(state.hash, sealed);
  return plaintext;
}

function messageEphemeral(state: NoiseState, ephemeral: Uint8Array): void {
  state.hash = mixHash(state.hash, ephemeral);
  [state.chainingKey] = kdf(state.chainingKey, ephemeral, 1);
}

export interface NoiseState {
  chainingKey: Uint8Array;
  hash: Uint8Array;
}

function initialState(remoteStatic: Uint8Array): NoiseState {
  return { chainingKey: INITIAL_CHAINING_KEY, hash: mixHash(INITIAL_HASH, remoteStatic) };
}

export function tai64n(nowMs: number): Uint8Array {
  const seconds = BigInt(Math.floor(nowMs / 1000));
  const nanoseconds = Math.floor((nowMs % 1000) * 1_000_000);
  const aligned = nanoseconds - (nanoseconds % 16_777_216);
  const out = new Uint8Array(TIMESTAMP_LEN);
  const view = new DataView(out.buffer);
  view.setBigUint64(0, 0x400000000000000an + seconds, false);
  view.setUint32(8, aligned, false);
  return out;
}

export function compareBytes(a: Uint8Array, b: Uint8Array): number {
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return a.length - b.length;
}

export function mac1KeyFor(publicKey: Uint8Array): Uint8Array {
  return blake2s(concat(MAC1_LABEL, publicKey));
}

export function addMacs(message: Uint8Array, remotePublic: Uint8Array): void {
  const body = message.subarray(0, message.length - 2 * COOKIE_LEN);
  message.set(blake2s(body, COOKIE_LEN, mac1KeyFor(remotePublic)), body.length);
  message.fill(0, body.length + COOKIE_LEN);
}

export function validMac1(message: Uint8Array, ownPublic: Uint8Array): boolean {
  const body = message.subarray(0, message.length - 2 * COOKIE_LEN);
  const expected = blake2s(body, COOKIE_LEN, mac1KeyFor(ownPublic));
  return equalBytes(expected, message.subarray(body.length, body.length + COOKIE_LEN));
}

export interface InitiatorHandshake {
  readonly state: NoiseState;
  readonly ephemeralPrivate: Uint8Array;
  readonly senderIndex: number;
}

export function createInitiation(
  senderIndex: number, ownStatic: { privateKey: Uint8Array; publicKey: Uint8Array },
  remoteStatic: Uint8Array, staticStatic: Uint8Array, nowMs: number, random: RandomSource = systemRandom,
): { message: Uint8Array; handshake: InitiatorHandshake } | null {
  const message = new Uint8Array(INITIATION_LEN);
  const view = new DataView(message.buffer);
  view.setUint32(0, MESSAGE_INITIATION, true);
  view.setUint32(4, senderIndex, true);
  const state = initialState(remoteStatic);
  const ephemeralPrivate = generatePrivateKey(random);
  const ephemeralPublic = publicKeyOf(ephemeralPrivate);
  message.set(ephemeralPublic, 8);
  messageEphemeral(state, ephemeralPublic);
  const es = mixDh(state, ephemeralPrivate, remoteStatic);
  if (es === null) return null;
  message.set(messageEncrypt(state, es, ownStatic.publicKey), 40);
  const ss = mixPrecomputedDh(state, staticStatic);
  if (ss === null) return null;
  message.set(messageEncrypt(state, ss, tai64n(nowMs)), 88);
  addMacs(message, remoteStatic);
  return { message, handshake: { state, ephemeralPrivate, senderIndex } };
}

export interface ConsumedInitiation {
  readonly remoteStatic: Uint8Array;
  readonly remoteEphemeral: Uint8Array;
  readonly remoteIndex: number;
  readonly timestamp: Uint8Array;
  readonly state: NoiseState;
}

export function consumeInitiation(
  message: Uint8Array, ownStatic: { privateKey: Uint8Array; publicKey: Uint8Array },
  staticStaticFor: (remoteStatic: Uint8Array) => Uint8Array | null,
): ConsumedInitiation | null {
  if (message.length !== INITIATION_LEN) return null;
  const view = new DataView(message.buffer, message.byteOffset, message.byteLength);
  const state = initialState(ownStatic.publicKey);
  const remoteEphemeral = message.slice(8, 40);
  messageEphemeral(state, remoteEphemeral);
  const es = mixDh(state, ownStatic.privateKey, remoteEphemeral);
  if (es === null) return null;
  const remoteStatic = messageDecrypt(state, es, message.subarray(40, 88));
  if (remoteStatic === null) return null;
  const precomputed = staticStaticFor(remoteStatic);
  if (precomputed === null) return null;
  const ss = mixPrecomputedDh(state, precomputed);
  if (ss === null) return null;
  const timestamp = messageDecrypt(state, ss, message.subarray(88, 116));
  if (timestamp === null) return null;
  return { remoteStatic, remoteEphemeral, remoteIndex: view.getUint32(4, true), timestamp, state };
}

export function createResponse(
  senderIndex: number, consumed: ConsumedInitiation, presharedKey: Uint8Array, random: RandomSource = systemRandom,
): { message: Uint8Array; state: NoiseState } | null {
  const message = new Uint8Array(RESPONSE_LEN);
  const view = new DataView(message.buffer);
  view.setUint32(0, MESSAGE_RESPONSE, true);
  view.setUint32(4, senderIndex, true);
  view.setUint32(8, consumed.remoteIndex, true);
  const state: NoiseState = { chainingKey: consumed.state.chainingKey, hash: consumed.state.hash };
  const ephemeralPrivate = generatePrivateKey(random);
  const ephemeralPublic = publicKeyOf(ephemeralPrivate);
  message.set(ephemeralPublic, 12);
  messageEphemeral(state, ephemeralPublic);
  if (mixDh(state, ephemeralPrivate, consumed.remoteEphemeral) === null) return null;
  if (mixDh(state, ephemeralPrivate, consumed.remoteStatic) === null) return null;
  const key = mixPsk(state, presharedKey);
  message.set(messageEncrypt(state, key, new Uint8Array(0)), 44);
  addMacs(message, consumed.remoteStatic);
  return { message, state };
}

export function consumeResponse(
  message: Uint8Array, handshake: InitiatorHandshake, ownStatic: { privateKey: Uint8Array },
  presharedKey: Uint8Array,
): { remoteIndex: number; state: NoiseState } | null {
  if (message.length !== RESPONSE_LEN) return null;
  const view = new DataView(message.buffer, message.byteOffset, message.byteLength);
  const state: NoiseState = { chainingKey: handshake.state.chainingKey, hash: handshake.state.hash };
  const remoteEphemeral = message.slice(12, 44);
  messageEphemeral(state, remoteEphemeral);
  if (mixDh(state, handshake.ephemeralPrivate, remoteEphemeral) === null) return null;
  if (mixDh(state, ownStatic.privateKey, remoteEphemeral) === null) return null;
  const key = mixPsk(state, presharedKey);
  if (messageDecrypt(state, key, message.subarray(44, 60)) === null) return null;
  return { remoteIndex: view.getUint32(4, true), state };
}

export function deriveSessionKeys(state: NoiseState, initiator: boolean): { sending: Uint8Array; receiving: Uint8Array } {
  const [first, second] = kdf(state.chainingKey, new Uint8Array(0), 2);
  return initiator ? { sending: first, receiving: second } : { sending: second, receiving: first };
}

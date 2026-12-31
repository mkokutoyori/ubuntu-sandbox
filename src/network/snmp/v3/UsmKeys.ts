import type { HashAlgorithm } from '@/crypto/hash';
import { MD5 } from '@/crypto/hash/md5';
import { SHA1 } from '@/crypto/hash/sha1';
import { SHA224, SHA256 } from '@/crypto/hash/sha256';
import { SHA384, SHA512 } from '@/crypto/hash/sha512';
import { concatBytes, utf8ToBytes } from '@/crypto/encoding';

export type UsmAuthProtocol = 'md5' | 'sha1' | 'sha224' | 'sha256' | 'sha384' | 'sha512';
export type UsmPrivProtocol = 'des' | '3des' | 'aes128' | 'aes192' | 'aes256' | 'aes192-cisco' | 'aes256-cisco';

export const USM_MIN_PASSPHRASE_LENGTH = 8;
const EXPANDED_PASSPHRASE_LENGTH = 1_048_576;

interface AuthProfile {
  readonly hash: HashAlgorithm;
  readonly macLength: number;
}

const AUTH_PROFILES: Readonly<Record<UsmAuthProtocol, AuthProfile>> = Object.freeze({
  md5: { hash: MD5, macLength: 12 },
  sha1: { hash: SHA1, macLength: 12 },
  sha224: { hash: SHA224, macLength: 16 },
  sha256: { hash: SHA256, macLength: 24 },
  sha384: { hash: SHA384, macLength: 32 },
  sha512: { hash: SHA512, macLength: 48 },
});

const PRIVACY_KEY_LENGTH: Readonly<Record<UsmPrivProtocol, number>> = Object.freeze({
  des: 16, '3des': 32, aes128: 16, aes192: 24, aes256: 32, 'aes192-cisco': 24, 'aes256-cisco': 32,
});

export function authProfile(protocol: UsmAuthProtocol): AuthProfile {
  return AUTH_PROFILES[protocol];
}

const passphraseKeys = new Map<string, Uint8Array>();

function digestOfRepeated(secret: Uint8Array, hash: HashAlgorithm): Uint8Array {
  const expanded = new Uint8Array(EXPANDED_PASSPHRASE_LENGTH);
  expanded.set(secret.subarray(0, expanded.length));
  for (let filled = secret.length; filled > 0 && filled < expanded.length; filled *= 2) expanded.copyWithin(filled, 0, filled);
  return hash.digest(expanded);
}

export function passphraseToKey(protocol: UsmAuthProtocol, passphrase: string): Uint8Array {
  const id = `${protocol}\n${passphrase}`;
  const known = passphraseKeys.get(id);
  if (known !== undefined) return known;
  const key = digestOfRepeated(utf8ToBytes(passphrase), AUTH_PROFILES[protocol].hash);
  passphraseKeys.set(id, key);
  return key;
}

export function localizeKey(protocol: UsmAuthProtocol, key: Uint8Array, engineId: Uint8Array): Uint8Array {
  return AUTH_PROFILES[protocol].hash.digest(concatBytes([key, engineId, key]));
}

function extendByHashing(protocol: UsmAuthProtocol, localized: Uint8Array, needed: number): Uint8Array {
  let key = localized;
  while (key.length < needed) key = concatBytes([key, AUTH_PROFILES[protocol].hash.digest(key)]);
  return key;
}

function extendByLocalizing(protocol: UsmAuthProtocol, localized: Uint8Array, engineId: Uint8Array, needed: number): Uint8Array {
  let key = localized;
  let last = localized;
  while (key.length < needed) {
    last = localizeKey(protocol, digestOfRepeated(last, AUTH_PROFILES[protocol].hash), engineId);
    key = concatBytes([key, last]);
  }
  return key;
}

export interface UsmCredentials {
  readonly auth?: { readonly protocol: UsmAuthProtocol; readonly passphrase: string };
  readonly priv?: { readonly protocol: UsmPrivProtocol; readonly passphrase: string };
  readonly localized?: UsmLocalizedKeys;
}

export interface UsmLocalizedKeys {
  readonly auth?: { readonly protocol: UsmAuthProtocol; readonly key: Uint8Array };
  readonly priv?: { readonly protocol: UsmPrivProtocol; readonly key: Uint8Array };
}

const localizedKeys = new Map<string, UsmLocalizedKeys>();

export function localizeCredentials(credentials: UsmCredentials, engineId: Uint8Array): UsmLocalizedKeys {
  if (credentials.localized !== undefined) return credentials.localized;
  const id = JSON.stringify([credentials.auth ?? null, credentials.priv ?? null, [...engineId]]);
  const known = localizedKeys.get(id);
  if (known !== undefined) return known;
  const keys = deriveLocalizedKeys(credentials, engineId);
  localizedKeys.set(id, keys);
  return keys;
}

function deriveLocalizedKeys(credentials: UsmCredentials, engineId: Uint8Array): UsmLocalizedKeys {
  const { auth, priv } = credentials;
  if (auth === undefined) return {};
  const authKey = localizeKey(auth.protocol, passphraseToKey(auth.protocol, auth.passphrase), engineId);
  if (priv === undefined) return { auth: { protocol: auth.protocol, key: authKey } };
  const needed = PRIVACY_KEY_LENGTH[priv.protocol];
  const localized = localizeKey(auth.protocol, passphraseToKey(auth.protocol, priv.passphrase), engineId);
  const extended = priv.protocol === '3des' || priv.protocol.endsWith('-cisco')
    ? extendByLocalizing(auth.protocol, localized, engineId, needed)
    : extendByHashing(auth.protocol, localized, needed);
  return {
    auth: { protocol: auth.protocol, key: authKey },
    priv: { protocol: priv.protocol, key: extended.slice(0, needed) },
  };
}

import { desEncryptSaltedChain } from '../cipher/des';
import { utf8ToBytes } from '../encoding';
import { systemRandom, type RandomSource } from '../random';
import { cryptBase64 } from './cryptBase64';
import { atoi64, ITOA64 } from './itoa64';

const ITERATIONS = 25;
const KEY_BYTES = 8;
const HASH_CHARACTERS = 11;
const SETTING_CHARACTERS = 2;
const DES_SECRET_LENGTH = SETTING_CHARACTERS + HASH_CHARACTERS;
const MAX_SEGMENTS = 16;
const DES_SECRET = /^[./0-9A-Za-z]{2}/;

function saltOf(characters: string): number {
  return atoi64(characters[0]) | (atoi64(characters[1]) << 6);
}

function segmentHash(phrase: Uint8Array, segment: number, salt: number): string {
  const key = new Uint8Array(KEY_BYTES);
  phrase.subarray(segment * KEY_BYTES, (segment + 1) * KEY_BYTES).forEach((byte, index) => { key[index] = byte << 1; });
  return cryptBase64(desEncryptSaltedChain(key, salt, ITERATIONS));
}

export function bigCrypt(password: string, setting: string): string {
  const phrase = utf8ToBytes(password);
  const segments = Math.min(MAX_SEGMENTS, Math.max(1, Math.ceil(phrase.length / KEY_BYTES)));
  let out = setting.slice(0, SETTING_CHARACTERS);
  let salt = saltOf(out);
  for (let segment = 0; segment < segments; segment++) {
    const hash = segmentHash(phrase, segment, salt);
    out += hash;
    salt = saltOf(hash);
  }
  return out;
}

export function desCrypt(password: string, secret: string): string | null {
  if (!DES_SECRET.test(secret)) return null;
  if (secret.length > DES_SECRET_LENGTH) return bigCrypt(password, secret);
  const phrase = utf8ToBytes(password);
  return secret.slice(0, SETTING_CHARACTERS) + segmentHash(phrase, 0, saltOf(secret));
}

export function newDesSetting(random: RandomSource = systemRandom): string {
  return Array.from(random(SETTING_CHARACTERS), (byte) => ITOA64[byte & 0x3f]).join('');
}

import { Blowfish } from '../cipher/blowfish';
import { utf8ToBytes } from '../encoding';
import { systemRandom, type RandomSource } from '../random';

const ALPHABET = './ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const MAGIC_TEXT = utf8ToBytes('OrpheanBeholderScryDoubt');
const SECRET = /^(\$2[aby]\$(\d{2})\$)([./A-Za-z0-9]{22})/;
const TEXT_WORDS = 6;
const TEXT_ROUNDS = 64;
const SALT_BYTES = 16;
const HASH_BYTES = 23;
const MAX_KEY_BYTES = 72;
const MIN_COST = 4;
const MAX_COST = 31;

function encode(bytes: Uint8Array): string {
  let out = '';
  let value = 0;
  let bits = 0;
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 6) {
      bits -= 6;
      out += ALPHABET[(value >>> bits) & 0x3f];
    }
    value &= (1 << bits) - 1;
  }
  return bits === 0 ? out : out + ALPHABET[(value << (6 - bits)) & 0x3f];
}

function decode(text: string, length: number): Uint8Array {
  const out: number[] = [];
  let value = 0;
  let bits = 0;
  for (const character of text) {
    value = ((value << 6) | ALPHABET.indexOf(character)) & 0xffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 0xff);
    }
  }
  return Uint8Array.from(out.slice(0, length));
}

export function bcryptCrypt(password: string, secret: string): string | null {
  const match = SECRET.exec(secret);
  if (match === null) return null;
  const cost = Number(match[2]);
  if (cost < MIN_COST || cost > MAX_COST) return null;
  const salt = decode(match[3], SALT_BYTES);
  const phrase = utf8ToBytes(password);
  const key = new Uint8Array(Math.min(phrase.length + 1, MAX_KEY_BYTES));
  key.set(phrase.subarray(0, key.length));
  const state = new Blowfish();
  state.expandState(salt, key);
  for (let round = 0; round < 2 ** cost; round++) {
    state.expandZeroState(key);
    state.expandZeroState(salt);
  }
  const cursor = { at: 0 };
  const words = Uint32Array.from({ length: TEXT_WORDS }, () => Blowfish.streamWord(MAGIC_TEXT, cursor));
  for (let round = 0; round < TEXT_ROUNDS; round++) {
    for (let at = 0; at < TEXT_WORDS; at += 2) state.encipher(words, at);
  }
  const out = new Uint8Array(4 * TEXT_WORDS);
  const view = new DataView(out.buffer);
  words.forEach((word, index) => view.setUint32(index * 4, word));
  return `${match[1]}${encode(salt)}${encode(out.subarray(0, HASH_BYTES))}`;
}

export function newBcryptSetting(cost: number, random: RandomSource = systemRandom): string {
  return `$2b$${String(cost).padStart(2, '0')}$${encode(random(SALT_BYTES))}`;
}

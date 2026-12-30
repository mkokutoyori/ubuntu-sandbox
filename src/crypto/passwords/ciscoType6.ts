import { aesEncryptBlock } from '../cipher';
import { bytesToUtf8, concatBytes, equalBytes, utf8ToBytes } from '../encoding';
import { md5, SHA1 } from '../hash';
import { hmac } from '../mac';

const SALT_BYTES = 8;
const MAC_BYTES = 4;
const BLOCK_BYTES = 16;
const BASE = 41;
const FIRST_SYMBOL = 'A'.charCodeAt(0);
const TRIPLETS = /^(?:[A-i]{3})+$/;

const deriveKey = (masterKey: string, salt: Uint8Array, purpose: 0 | 1): Uint8Array => {
  const block = new Uint8Array(BLOCK_BYTES);
  block.set(salt);
  block[BLOCK_BYTES - 1] = purpose;
  return aesEncryptBlock(md5(utf8ToBytes(masterKey)), block);
};

function keystreamXor(masterKey: string, salt: Uint8Array, data: Uint8Array): Uint8Array {
  const key = deriveKey(masterKey, salt, 1);
  const out = new Uint8Array(data.length);
  for (let start = 0; start < data.length; start += BLOCK_BYTES) {
    const counter = new Uint8Array(BLOCK_BYTES);
    counter[3] = start / BLOCK_BYTES;
    const stream = aesEncryptBlock(key, counter);
    for (let i = start; i < Math.min(start + BLOCK_BYTES, data.length); i++) out[i] = data[i] ^ stream[i - start];
  }
  return out;
}

const macOf = (masterKey: string, salt: Uint8Array, encrypted: Uint8Array): Uint8Array =>
  hmac(SHA1, deriveKey(masterKey, salt, 0), encrypted).slice(0, MAC_BYTES);

function toBase41(bytes: Uint8Array): string {
  const padded = concatBytes([bytes, new Uint8Array(bytes.length % 2 === 0 ? [0, 1] : [0])]);
  let text = '';
  for (let i = 0; i < padded.length; i += 2) {
    const pair = padded[i] * 256 + padded[i + 1];
    text += String.fromCharCode(...[Math.floor(pair / BASE ** 2), Math.floor(pair / BASE) % BASE, pair % BASE].map((digit) => FIRST_SYMBOL + digit));
  }
  return text;
}

function fromBase41(text: string): Uint8Array | null {
  if (!TRIPLETS.test(text)) return null;
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i += 3) {
    const pair = [0, 1, 2].reduce((value, place) => value * BASE + text.charCodeAt(i + place) - FIRST_SYMBOL, 0);
    if (pair > 0xffff) return null;
    bytes.push(pair >> 8, pair & 0xff);
  }
  return Uint8Array.from(bytes.slice(0, bytes[bytes.length - 1] === 0 ? -1 : -2));
}

export function encryptType6(plaintext: string, masterKey: string, salt: Uint8Array): string {
  if (salt.length !== SALT_BYTES) throw new Error(`encryptType6: the salt holds ${SALT_BYTES} bytes`);
  const encrypted = keystreamXor(masterKey, salt, utf8ToBytes(plaintext));
  return toBase41(concatBytes([salt, encrypted, macOf(masterKey, salt, encrypted)]));
}

export function decryptType6(ciphertext: string, masterKey: string): string | null {
  const bytes = fromBase41(ciphertext);
  if (bytes === null || bytes.length < SALT_BYTES + MAC_BYTES) return null;
  const salt = bytes.slice(0, SALT_BYTES);
  const encrypted = bytes.slice(SALT_BYTES, -MAC_BYTES);
  return equalBytes(macOf(masterKey, salt, encrypted), bytes.slice(-MAC_BYTES)) ? bytesToUtf8(keystreamXor(masterKey, salt, encrypted)) : null;
}

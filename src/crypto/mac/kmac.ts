import { concatBytes, utf8ToBytes } from '../encoding';
import { customizedShakeBlock, shakeRate, type ShakeBits } from '../hash/sha3';

export interface KmacOptions { readonly custom?: Uint8Array; readonly extendable?: boolean }

const FUNCTION_NAME = utf8ToBytes('KMAC');

function bigEndian(value: number): number[] {
  const bytes: number[] = [];
  for (let rest = value; rest > 0; rest = Math.floor(rest / 256)) bytes.unshift(rest % 256);
  return bytes.length === 0 ? [0] : bytes;
}

function leftEncoded(value: number): Uint8Array {
  const bytes = bigEndian(value);
  return Uint8Array.from([bytes.length, ...bytes]);
}

function rightEncoded(value: number): Uint8Array {
  const bytes = bigEndian(value);
  return Uint8Array.from([...bytes, bytes.length]);
}

const encodedString = (bytes: Uint8Array): Uint8Array => concatBytes([leftEncoded(bytes.length * 8), bytes]);

function padded(bytes: Uint8Array, rate: number): Uint8Array {
  const content = concatBytes([leftEncoded(rate), bytes]);
  const out = new Uint8Array(Math.ceil(content.length / rate) * rate);
  out.set(content, 0);
  return out;
}

export function kmac(bits: ShakeBits, key: Uint8Array, message: Uint8Array, outputBytes: number = bits / 4, options: KmacOptions = {}): Uint8Array {
  const rate = shakeRate(bits);
  const { custom = new Uint8Array(0), extendable = false } = options;
  const input = concatBytes([
    padded(concatBytes([encodedString(FUNCTION_NAME), encodedString(custom)]), rate), padded(encodedString(key), rate), message,
    rightEncoded(extendable ? 0 : outputBytes * 8),
  ]);
  return customizedShakeBlock(bits, input, outputBytes);
}

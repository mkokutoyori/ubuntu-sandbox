import { base64ToBytes, bytesToBase64, bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { zlibCompress, zlibDecompress } from '@/network/rsyslog/Zlib';
import { through } from './gzippedText';

const DEFLATE_LEVEL = 9;
const WORTH_A_STREAM = 8_192;

const unpackedAhead = new Map<string, string>();

export function deflatedText(text: string): string {
  return bytesToBase64(zlibCompress(fileTextToBytes(text), DEFLATE_LEVEL));
}

export async function withTextsUnpackedAhead<T>(packed: Iterable<string>, run: () => Promise<T>): Promise<T> {
  const large = [...new Set(packed)].filter((text) => text.length >= WORTH_A_STREAM);
  await Promise.all(large.map(async (text) => {
    try {
      unpackedAhead.set(text, bytesToFileText(await through(base64ToBytes(text), new DecompressionStream('deflate'))));
    } catch {
      unpackedAhead.delete(text);
    }
  }));
  try {
    return await run();
  } finally {
    unpackedAhead.clear();
  }
}

export function inflatedText(packed: string): string {
  return unpackedAhead.get(packed) ?? bytesToFileText(zlibDecompress(base64ToBytes(packed)));
}

export function packedJson(value: unknown): string {
  return deflatedText(JSON.stringify(value));
}

export function packedExactJson(value: unknown): string {
  return deflatedText(JSON.stringify(value).replace(/[\u0080-\uffff]/g, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`));
}

export function unpackedJson<T>(packed: string): T {
  return JSON.parse(inflatedText(packed)) as T;
}

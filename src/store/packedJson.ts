import { base64ToBytes, bytesToBase64, bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { zlibCompress, zlibDecompress } from '@/network/rsyslog/Zlib';
import { through } from './gzippedText';

const DEFLATE_LEVEL = 9;
const WORTH_A_STREAM = 8_192;

const unpackedAhead = new Map<string, Uint8Array>();

export function deflatedText(text: string): string {
  return bytesToBase64(zlibCompress(fileTextToBytes(text), DEFLATE_LEVEL));
}

export async function withTextsUnpackedAhead<T>(packed: Iterable<string>, run: () => Promise<T>): Promise<T> {
  const large = [...new Set(packed)].filter((text) => text.length >= WORTH_A_STREAM);
  await Promise.all(large.map(async (text) => {
    try {
      unpackedAhead.set(text, await through(base64ToBytes(text), new DecompressionStream('deflate')));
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

export function inflatedBytes(packed: string): Uint8Array {
  return unpackedAhead.get(packed) ?? zlibDecompress(base64ToBytes(packed));
}

export function inflatedText(packed: string): string {
  return bytesToFileText(inflatedBytes(packed));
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

export function withRepeatedTextsShared<T extends object>(value: T): T {
  const known = new Map<string, string>();
  const share = (holder: Record<string, unknown>, key: string, text: string): void => {
    const first = known.get(text);
    if (first === undefined) known.set(text, text);
    else holder[key] = first;
  };
  const visit = (holder: Record<string, unknown>): void => {
    for (const key in holder) {
      const held = holder[key];
      if (typeof held === 'string') share(holder, key, held);
      else if (typeof held === 'object' && held !== null) visit(held as Record<string, unknown>);
    }
  };
  visit(value as Record<string, unknown>);
  return value;
}

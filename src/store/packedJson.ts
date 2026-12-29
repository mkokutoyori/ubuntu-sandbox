import { base64ToBytes, bytesToBase64, bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { RepeatedTexts } from '@/lib/repeatedTexts';
import { zlibCompress, zlibDecompress } from '@/network/rsyslog/Zlib';
import type { PackedText } from '@/network/core/DeferredContent';
import { through } from './gzippedText';

const DEFLATE_LEVEL = 9;
const WORTH_A_STREAM = 8_192;
const WORTH_KEEPING_PACKED = 524_288;
const LINE_FEED = 0x0a;

const unpackedAhead = new Map<string, Uint8Array>();

export function deflatedBytes(bytes: Uint8Array): string {
  return bytesToBase64(zlibCompress(bytes, DEFLATE_LEVEL));
}

export function deflatedText(text: string): string {
  return deflatedBytes(fileTextToBytes(text));
}

export async function withTextsUnpackedAhead<T>(packed: Iterable<string>, run: () => Promise<T>): Promise<T> {
  const large = [...new Set(packed)].filter((text) => text.length >= WORTH_A_STREAM);
  await Promise.all(large.map(async (text) => {
    try {
      unpackedAhead.set(text, await inflatedAhead(text));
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

function inflatedAhead(packed: string): Promise<Uint8Array> {
  return through(base64ToBytes(packed), new DecompressionStream('deflate'));
}

export function packedTextIn(packed: string): PackedText | null {
  const bytes = inflatedBytes(packed);
  const endOfFirstLine = bytes.length < WORTH_KEEPING_PACKED ? -1 : bytes.indexOf(LINE_FEED);
  if (endOfFirstLine < 0) return null;
  return {
    packed,
    bytes: bytes.length,
    firstLine: bytesToFileText(bytes.subarray(0, endOfFirstLine)),
    read: () => inflatedText(packed),
    readAhead: async () => bytesToFileText(await inflatedAhead(packed)),
  };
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
  const texts = new RepeatedTexts();
  const visit = (holder: Record<string, unknown>): void => {
    for (const key in holder) {
      const held = holder[key];
      if (typeof held === 'string') holder[key] = texts.once(held);
      else if (typeof held === 'object' && held !== null) visit(held as Record<string, unknown>);
    }
  };
  visit(value as Record<string, unknown>);
  return value;
}

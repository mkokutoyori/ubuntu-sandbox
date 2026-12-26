import { base64ToBytes, bytesToBase64, bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { zlibCompress, zlibDecompress } from '@/network/rsyslog/Zlib';

const DEFLATE_LEVEL = 9;

export function deflatedText(text: string): string {
  return bytesToBase64(zlibCompress(fileTextToBytes(text), DEFLATE_LEVEL));
}

export function inflatedText(packed: string): string {
  return bytesToFileText(zlibDecompress(base64ToBytes(packed)));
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

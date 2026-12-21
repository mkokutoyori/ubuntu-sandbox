import { zlibCompress } from '@/network/rsyslog/Zlib';

const DEFLATE_LEVEL_OF_ALGORITHM: Readonly<Record<string, number>> = { LOW: 1, BASIC: 6, MEDIUM: 6, HIGH: 9 };

export function binaryCompressedBytes(rawBytes: number, content: string, algorithm: string): number {
  const bytes = new TextEncoder().encode(content);
  if (bytes.length === 0) return rawBytes;
  const level = DEFLATE_LEVEL_OF_ALGORITHM[algorithm.toUpperCase()] ?? DEFLATE_LEVEL_OF_ALGORITHM.BASIC;
  const ratio = Math.min(1, zlibCompress(bytes, level).length / bytes.length);
  return Math.max(1, Math.ceil(rawBytes * ratio));
}

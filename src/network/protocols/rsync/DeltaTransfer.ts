import { concatBytes, equalBytes } from '@/crypto/encoding';
import { md5 } from '@/crypto/hash/md5';
import { deflateRawDecompress, zlibCompress } from '@/network/rsyslog/Zlib';
import type { RsyncPeer } from './RsyncPeer';

const BLOCK_SIZE = 700;
const MAX_BLOCK_SIZE = 1 << 17;
const SHORT_SUM_LENGTH = 2;
const SUM_LENGTH = 16;
const BLOCKSUM_BIAS = 10;
const CHUNK_SIZE = 32 * 1024;

export interface SumHead {
  readonly count: number;
  readonly blockLength: number;
  readonly strongLength: number;
  readonly remainder: number;
}

export interface BlockSums extends SumHead {
  readonly blocks: readonly { readonly weak: number; readonly strong: Uint8Array }[];
}

export const NO_SUMS: BlockSums = { count: 0, blockLength: 0, strongLength: 0, remainder: 0, blocks: [] };

function weakSum(bytes: Uint8Array, start: number, end: number): readonly [number, number] {
  let low = 0;
  let high = 0;
  for (let at = start; at < end; at++) {
    low = (low + bytes[at]) & 0xffff;
    high = (high + low) & 0xffff;
  }
  return [low, high];
}

const joined = (low: number, high: number): number => ((high << 16) | low) >>> 0;

function sizes(length: number, wanted: number): SumHead {
  let blockLength = wanted;
  if (blockLength === 0) {
    const root = Math.floor(Math.sqrt(length));
    blockLength = length <= BLOCK_SIZE * BLOCK_SIZE ? BLOCK_SIZE : Math.min(MAX_BLOCK_SIZE, Math.max(BLOCK_SIZE, root - (root % 8)));
  }
  let bits = BLOCKSUM_BIAS + 2 * Math.floor(Math.log2(Math.max(1, length)));
  for (let left = blockLength >> 1; left > 0 && bits > 0; left >>= 1) bits--;
  const strongLength = Math.min(SUM_LENGTH, Math.max(SHORT_SUM_LENGTH, Math.trunc((bits + 1 - 32 + 7) / 8)));
  return { count: Math.ceil(length / blockLength), blockLength, strongLength, remainder: length % blockLength };
}

export function blockSums(basis: Uint8Array, wantedBlock: number): BlockSums {
  const head = sizes(basis.length, wantedBlock);
  const blocks = Array.from({ length: head.count }, (_unused, at) => {
    const start = at * head.blockLength;
    const end = Math.min(basis.length, start + head.blockLength);
    return { weak: joined(...weakSum(basis, start, end)), strong: md5(basis.subarray(start, end)).subarray(0, head.strongLength) };
  });
  return { ...head, blocks };
}

export function sendSums(peer: RsyncPeer, sums: BlockSums): void {
  sendHead(peer, sums);
  for (const { weak, strong } of sums.blocks) {
    peer.int(weak);
    peer.bytes(strong);
  }
}

function sendHead(peer: RsyncPeer, head: SumHead): void {
  for (const value of [head.count, head.blockLength, head.strongLength, head.remainder]) peer.int(value);
}

export async function receiveHead(peer: RsyncPeer): Promise<SumHead> {
  return { count: await peer.readInt(), blockLength: await peer.readInt(), strongLength: await peer.readInt(), remainder: await peer.readInt() };
}

export async function receiveSums(peer: RsyncPeer): Promise<BlockSums> {
  const head = await receiveHead(peer);
  const blocks: { weak: number; strong: Uint8Array }[] = [];
  for (let at = 0; at < head.count; at++) blocks.push({ weak: (await peer.readInt()) >>> 0, strong: await peer.take(head.strongLength) });
  return { ...head, blocks };
}

type Token = { readonly kind: 'data'; readonly bytes: Uint8Array } | { readonly kind: 'block'; readonly index: number };

export function matchedTokens(bytes: Uint8Array, sums: BlockSums): Token[] {
  const tokens: Token[] = [];
  const literal = (start: number, end: number): void => {
    for (let at = start; at < end; at += CHUNK_SIZE) tokens.push({ kind: 'data', bytes: bytes.subarray(at, Math.min(end, at + CHUNK_SIZE)) });
  };
  if (sums.count === 0 || bytes.length === 0) { literal(0, bytes.length); return tokens; }
  const byWeak = new Map<number, number[]>();
  sums.blocks.forEach(({ weak }, index) => byWeak.set(weak, [...(byWeak.get(weak) ?? []), index]));
  const lengthOf = (index: number): number => (index === sums.count - 1 && sums.remainder > 0 ? sums.remainder : sums.blockLength);
  let unmatched = 0;
  let start = 0;
  let length = Math.min(sums.blockLength, bytes.length);
  let [low, high] = weakSum(bytes, 0, length);
  while (start < bytes.length) {
    const candidates = byWeak.get(joined(low, high))?.filter((index) => lengthOf(index) === length) ?? [];
    const strong = candidates.length === 0 ? null : md5(bytes.subarray(start, start + length));
    const found = strong === null ? undefined : candidates.find((index) => equalBytes(strong.subarray(0, sums.strongLength), sums.blocks[index].strong));
    if (found !== undefined) {
      literal(unmatched, start);
      tokens.push({ kind: 'block', index: found });
      start += length;
      unmatched = start;
      length = Math.min(sums.blockLength, bytes.length - start);
      [low, high] = weakSum(bytes, start, start + length);
      continue;
    }
    const leaving = bytes[start];
    low = (low - leaving) & 0xffff;
    high = (high - length * leaving) & 0xffff;
    if (start + length < bytes.length) {
      low = (low + bytes[start + length]) & 0xffff;
      high = (high + low) & 0xffff;
    } else length--;
    start++;
  }
  literal(unmatched, bytes.length);
  return tokens;
}

export interface TransferCounts {
  literal: number;
  matched: number;
}

export function sendDelta(peer: RsyncPeer, bytes: Uint8Array, sums: BlockSums, compress: boolean, counts: TransferCounts): void {
  sendHead(peer, sums);
  for (const token of matchedTokens(bytes, sums)) {
    if (token.kind === 'block') {
      counts.matched += token.index === sums.count - 1 && sums.remainder > 0 ? sums.remainder : sums.blockLength;
      peer.int(-(token.index + 1));
      continue;
    }
    counts.literal += token.bytes.length;
    const payload = compress ? zlibCompress(token.bytes, 6).slice(2, -4) : token.bytes;
    peer.int(payload.length);
    peer.bytes(payload);
  }
  peer.int(0);
  peer.bytes(md5(bytes));
}

export async function receiveDelta(peer: RsyncPeer, basis: Uint8Array | null, compress: boolean, counts: TransferCounts): Promise<{ bytes: Uint8Array; intact: boolean }> {
  const head = await receiveHead(peer);
  const parts: Uint8Array[] = [];
  for (;;) {
    const token = await peer.readInt();
    if (token === 0) break;
    if (token > 0) {
      const payload = await peer.take(token);
      const literal = compress ? deflateRawDecompress(payload) : payload;
      counts.literal += literal.length;
      parts.push(literal);
      continue;
    }
    const start = (-token - 1) * head.blockLength;
    const block = (basis ?? new Uint8Array(0)).subarray(start, start + head.blockLength);
    counts.matched += block.length;
    parts.push(block);
  }
  const bytes = concatBytes(parts);
  return { bytes, intact: equalBytes(md5(bytes), await peer.take(16)) };
}

import type { Value } from './GawkValues';

const TABLE_SIZES = [13, 127, 1021, 8191, 16381, 32749, 65497, 131101, 262147, 524309, 1048583, 2097169, 4194319, 8388617, 16777259];
const LONGEST_CHAIN = 2;
const PAIR = 2;
const LEAF_BITS = 10;
const WASTE_THRESHOLD = 2 ** (LEAF_BITS + 1);
const INT32_MAX = 0x7fffffff;
const INT32_MIN = -0x80000000;
const HASH_FACTOR = 65599;

const integerIndex = (key: string): number | null => {
  if (!/^(?:0|-?[1-9]\d*)$/.test(key)) return null;
  const value = Number(key);
  return value <= INT32_MAX && value >= INT32_MIN ? value : null;
};

function stringCode(key: string): number {
  let hash = 0;
  for (const byte of new TextEncoder().encode(key)) hash = (Math.imul(hash, HASH_FACTOR) + ((byte << 24) >> 24)) >>> 0;
  return hash;
}

function integerHash(index: number, size: number): number {
  let k = index >>> 0;
  k = (k ^ (k << 3)) >>> 0;
  k = (k + (k >>> 5)) >>> 0;
  k = (k ^ (k << 4)) >>> 0;
  k = (k + (k >>> 17)) >>> 0;
  k = (k ^ (k << 25)) >>> 0;
  k = (k + (k >>> 6)) >>> 0;
  return k >= size ? k % size : k;
}

const largerTable = (size: number): number => TABLE_SIZES.find((candidate) => candidate > size) ?? size;

interface IndexOrder {
  readonly kind: string;
  readonly count: number;
  add(key: string): void;
  remove(key: string): void;
  list(): string[];
}

class StringOrder implements IndexOrder {
  readonly kind = 'str';
  private buckets: { readonly key: string; readonly code: number }[][] = [];
  count = 0;

  private bucketOf(code: number): { readonly key: string; readonly code: number }[] {
    return this.buckets[code % this.buckets.length];
  }

  private grow(): void {
    const old = this.buckets;
    const size = largerTable(old.length);
    if (size === old.length) return;
    this.buckets = Array.from({ length: size }, () => []);
    for (const chain of old) for (const entry of chain) this.bucketOf(entry.code).unshift(entry);
  }

  add(key: string): void {
    if (this.buckets.length === 0) this.grow();
    this.count++;
    if (Math.floor(this.count / this.buckets.length) > LONGEST_CHAIN) this.grow();
    const code = stringCode(key);
    this.bucketOf(code).unshift({ key, code });
  }

  remove(key: string): void {
    const chain = this.bucketOf(stringCode(key));
    chain.splice(chain.findIndex((entry) => entry.key === key), 1);
    if (--this.count === 0) this.buckets = [];
  }

  list(): string[] {
    return this.buckets.flatMap((chain) => chain.map(({ key }) => key));
  }
}

class IntegerOrder implements IndexOrder {
  readonly kind = 'int';
  private buckets: number[][][] = [];
  private others: StringOrder | null = null;
  private integers = 0;

  get count(): number {
    return this.integers + (this.others?.count ?? 0);
  }

  private grow(): void {
    const old = this.buckets;
    const size = largerTable(old.length);
    if (size === old.length) return;
    this.buckets = Array.from({ length: size }, () => []);
    for (const chain of old) for (const pair of chain) for (const index of pair) this.insert(index);
  }

  private insert(index: number): void {
    const chain = this.buckets[integerHash(index, this.buckets.length)];
    if (chain.length === 0 || chain[0].length === PAIR) chain.unshift([index]);
    else chain[0].push(index);
  }

  add(key: string): void {
    const index = integerIndex(key);
    if (index === null) {
      this.others ??= new StringOrder();
      this.others.add(key);
      return;
    }
    if (this.buckets.length === 0) this.grow();
    this.integers++;
    if (Math.floor(this.integers / this.buckets.length) > LONGEST_CHAIN) this.grow();
    this.insert(index);
  }

  remove(key: string): void {
    const index = integerIndex(key);
    if (index === null) {
      this.others?.remove(key);
      if (this.others?.count === 0) this.others = null;
      return;
    }
    const chain = this.buckets[integerHash(index, this.buckets.length)];
    const at = chain.findIndex((pair) => pair.includes(index));
    const pair = chain[at];
    const place = pair.indexOf(index);
    pair.splice(place, 1);
    if (pair.length === 0) chain.splice(at, 1);
    else if (at > 0) {
      const moved = chain[0].pop();
      if (moved !== undefined) pair.push(moved);
      if (chain[0].length === 0) chain.shift();
    }
    this.integers--;
    if (this.integers === 0) this.buckets = [];
  }

  list(): string[] {
    return [...this.others?.list() ?? [], ...this.buckets.flatMap((chain) => chain.flat().map(String))];
  }
}

const treeBits = (index: number): number => Math.max(LEAF_BITS, index === 0 ? 0 : 31 - Math.clz32(index));

const halvedWhile = (bits: number, continues: (bits: number) => boolean): number => {
  let size = Math.floor((bits + 1) / 2);
  while (continues(size)) size = Math.floor((size + 1) / 2);
  return size;
};

const leafSize = (index: number): number => 2 ** halvedWhile(treeBits(index), (bits) => bits > LEAF_BITS);
const expectedLeafSize = (index: number): number => 2 ** halvedWhile(treeBits(index), (bits) => bits >= LEAF_BITS);
const leafOf = (index: number): number => Math.floor(index / leafSize(index)) * leafSize(index);

class CompactOrder implements IndexOrder {
  readonly kind = 'cint';
  private readonly indices = new Set<number>();
  private readonly leaves = new Map<number, number>();
  private capacity = 0;
  private others: IndexOrder | null = null;

  get count(): number {
    return this.indices.size + (this.others?.count ?? 0);
  }

  add(key: string): void {
    const index = integerIndex(key);
    if (index !== null && index >= 0 && this.capacity + expectedLeafSize(index) - this.indices.size <= WASTE_THRESHOLD) {
      this.indices.add(index);
      const leaf = leafOf(index);
      const used = this.leaves.get(leaf) ?? 0;
      if (used === 0) this.capacity += leafSize(index);
      this.leaves.set(leaf, used + 1);
      return;
    }
    this.others ??= index === null ? new StringOrder() : new IntegerOrder();
    this.others.add(key);
  }

  remove(key: string): void {
    const index = integerIndex(key);
    if (index !== null && this.indices.delete(index)) {
      const leaf = leafOf(index);
      const used = (this.leaves.get(leaf) ?? 1) - 1;
      this.leaves.set(leaf, used);
      if (used === 0) this.capacity -= leafSize(index);
      return;
    }
    this.others?.remove(key);
    if (this.others?.count === 0) this.others = null;
  }

  list(): string[] {
    return [...this.others?.list() ?? [], ...[...this.indices].sort((a, b) => a - b).map(String)];
  }
}

function orderFor(firstKey: string): IndexOrder {
  const index = integerIndex(firstKey);
  if (index === null) return new StringOrder();
  return index >= 0 ? new CompactOrder() : new IntegerOrder();
}

export class GawkArray {
  private readonly elements = new Map<string, Value>();
  private order: IndexOrder | null = null;

  constructor(readonly name: string, readonly parent: GawkArray | null = null) {}

  get kind(): string {
    return this.order?.kind ?? 'null';
  }

  get displayName(): string {
    return this.parent === null ? this.name : `${this.parent.displayName}["${this.name}"]`;
  }

  get size(): number {
    return this.elements.size;
  }

  has(key: string): boolean {
    return this.elements.has(key);
  }

  get(key: string): Value | undefined {
    return this.elements.get(key);
  }

  set(key: string, value: Value): void {
    if (!this.elements.has(key)) {
      this.order ??= orderFor(key);
      this.order.add(key);
    }
    this.elements.set(key, value);
  }

  delete(key: string): boolean {
    if (!this.elements.delete(key)) return false;
    if (this.elements.size === 0) this.order = null;
    else this.order?.remove(key);
    return true;
  }

  clear(): void {
    this.elements.clear();
    this.order = null;
  }

  keys(): string[] {
    return this.order?.list() ?? [];
  }

  isInside(other: GawkArray): boolean {
    for (let at: GawkArray | null = this.parent; at !== null; at = at.parent) if (at === other) return true;
    return false;
  }
}

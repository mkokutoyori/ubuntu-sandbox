const FNV_OFFSET = 2166136261;
const FNV_PRIME = 16777619;
const ENTRIES_PER_BUCKET = 2;
const GROWTH = 4;
const encoder = new TextEncoder();

export const ASSOCIATIVE_ARRAY_BUCKETS = 1024;
export const ALIAS_BUCKETS = 64;
export const HASHED_COMMAND_BUCKETS = 256;
export const COMPLETION_BUCKETS = 512;

function hashOf(key: string): number {
  let hash = FNV_OFFSET;
  for (const byte of encoder.encode(key)) hash = Math.imul(hash, FNV_PRIME) ^ (byte << 24 >> 24);
  return hash >>> 0;
}

export class BucketTable<T> extends Map<string, T> {
  private chains: string[][] = [];

  constructor(private buckets: number, source?: BucketTable<T>) {
    super();
    if (source === undefined) return;
    this.buckets = source.buckets;
    this.chains = [];
    source.chains.forEach((chain, bucket) => { this.chains[bucket] = [...chain]; });
    for (const [key, value] of source.stored()) super.set(key, value);
  }

  private stored(): IterableIterator<[string, T]> {
    return super.entries();
  }

  private bucketOf(key: string): number {
    return hashOf(key) & (this.buckets - 1);
  }

  private grow(): void {
    const previous = this.chains;
    this.buckets *= GROWTH;
    this.chains = [];
    previous.forEach((chain) => chain.forEach((key) => this.link(key)));
  }

  private link(key: string): void {
    const bucket = this.bucketOf(key);
    this.chains[bucket] = [key, ...(this.chains[bucket] ?? [])];
  }

  override set(key: string, value: T): this {
    if (!this.has(key)) {
      if (this.size >= this.buckets * ENTRIES_PER_BUCKET) this.grow();
      this.link(key);
    }
    return super.set(key, value);
  }

  override delete(key: string): boolean {
    if (!super.delete(key)) return false;
    const bucket = this.bucketOf(key);
    this.chains[bucket] = this.chains[bucket].filter((candidate) => candidate !== key);
    return true;
  }

  override clear(): void {
    super.clear();
    this.chains = [];
  }

  override *keys(): Generator<string, undefined, unknown> {
    for (const chain of this.chains) if (chain !== undefined) yield* chain;
    return undefined;
  }

  override *values(): Generator<T, undefined, unknown> {
    for (const key of this.keys()) yield this.get(key)!;
    return undefined;
  }

  override *entries(): Generator<[string, T], undefined, unknown> {
    for (const key of this.keys()) yield [key, this.get(key)!];
    return undefined;
  }

  override [Symbol.iterator](): Generator<[string, T], undefined, unknown> {
    return this.entries();
  }

  override forEach(visit: (value: T, key: string, map: Map<string, T>) => void): void {
    for (const [key, value] of this.entries()) visit(value, key, this);
  }
}

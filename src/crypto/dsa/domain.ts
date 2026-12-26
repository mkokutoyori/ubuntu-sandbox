import { SHA1, SHA224, SHA256, type HashAlgorithm } from '../hash';
import { concatBytes, utf8ToBytes } from '../encoding';
import { bitLength, defaultRandom, hasSmallFactor, isProbablePrime, modPow, primalityRounds, type PrimeGenerationEvent, type RandomBytes } from '../numbers/primes';
import { beToBig } from '../rsa/rsa';

export interface DsaDomain { readonly p: bigint; readonly q: bigint; readonly g: bigint }

export interface DsaGenerationProof {
  readonly seed: Uint8Array;
  readonly counter: number;
  readonly h: number | null;
  readonly index: number | null;
}

export interface GeneratedDsaDomain extends DsaDomain { readonly proof: DsaGenerationProof }

export type DsaGenerationMethod = 'fips186_2' | 'fips186_4';

export interface DsaDomainRequest {
  readonly primeBits: number;
  readonly subprimeBits: number;
  readonly method?: DsaGenerationMethod;
  readonly digest?: HashAlgorithm;
  readonly index?: number;
  readonly seed?: Uint8Array;
  readonly random?: RandomBytes;
  readonly progress?: (event: PrimeGenerationEvent) => void;
}

const GENERATOR_LABEL = utf8ToBytes('ggen');
const LEGACY_SMALLEST_PRIME = 512;
const HIGHEST_COUNTER = 0xffff;

const DIGEST_OF_SIZE: ReadonlyMap<number, HashAlgorithm> = new Map([[160, SHA1], [224, SHA224], [256, SHA256]]);

function incremented(seed: Uint8Array): Uint8Array {
  const next = Uint8Array.from(seed);
  for (let at = next.length - 1; at >= 0; at--) {
    next[at] = (next[at] + 1) & 0xff;
    if (next[at] !== 0) break;
  }
  return next;
}

function acceptableSizes({ primeBits, subprimeBits }: DsaDomainRequest, method: DsaGenerationMethod): boolean {
  if (method === 'fips186_2') return primeBits >= LEGACY_SMALLEST_PRIME && DIGEST_OF_SIZE.has(subprimeBits);
  if (primeBits <= subprimeBits) return false;
  return [[1024, 160], [2048, 224], [3072, 256]].some(([prime, subprime]) => primeBits >= prime && subprimeBits >= subprime);
}

function isPrime(candidate: bigint, { random = defaultRandom, progress }: DsaDomainRequest): boolean {
  if (hasSmallFactor(candidate)) return false;
  const rounds = primalityRounds(bitLength(candidate), progress !== undefined);
  return isProbablePrime(candidate, rounds, random, () => progress?.(1));
}

function subprimeOf(seed: Uint8Array, size: number, digest: HashAlgorithm, method: DsaGenerationMethod): bigint {
  const hashed = digest.digest(seed);
  const mixed = method === 'fips186_2' ? digest.digest(incremented(seed)) : null;
  const bytes = new Uint8Array(size);
  bytes.set(hashed.length > size ? hashed.slice(hashed.length - size) : hashed);
  if (mixed !== null) for (let at = 0; at < size; at++) bytes[at] ^= mixed[at];
  bytes[0] |= 0x80;
  bytes[size - 1] |= 0x01;
  return beToBig(bytes);
}

function primeOver(q: bigint, start: Uint8Array, bits: number, blocks: number, digest: HashAlgorithm, request: DsaDomainRequest): { readonly p: bigint; readonly counter: number } | null {
  const top = 1n << BigInt(bits - 1);
  let seed = start;
  for (let counter = 0; counter < 4 * bits; counter++) {
    if (counter > 0) request.progress?.(0);
    const pieces: Uint8Array[] = [];
    for (let block = 0; block <= blocks; block++) {
      seed = incremented(seed);
      pieces.unshift(digest.digest(seed));
    }
    const x = (beToBig(concatBytes(pieces)) & (top - 1n)) + top;
    const p = x - (x % (2n * q)) + 1n;
    if (p >= top && isPrime(p, request)) return { p, counter };
  }
  return null;
}

function canonicalGenerator(p: bigint, q: bigint, seed: Uint8Array, index: number, digest: HashAlgorithm): bigint | null {
  const cofactor = (p - 1n) / q;
  for (let counter = 1; counter <= HIGHEST_COUNTER; counter++) {
    const w = digest.digest(concatBytes([seed, GENERATOR_LABEL, Uint8Array.of(index & 0xff, counter >> 8, counter & 0xff)]));
    const g = modPow(beToBig(w), cofactor, p);
    if (g > 1n) return g;
  }
  return null;
}

function plainGenerator(p: bigint, q: bigint): { readonly g: bigint; readonly h: number } {
  for (let h = 2; ; h++) {
    const g = modPow(BigInt(h), (p - 1n) / q, p);
    if (g > 1n) return { g, h };
  }
}

export function generateDsaDomain(request: DsaDomainRequest): GeneratedDsaDomain | null {
  const { subprimeBits, random = defaultRandom, progress } = request;
  const method = request.method ?? (request.primeBits >= 2048 ? 'fips186_4' : 'fips186_2');
  const digest = request.digest ?? DIGEST_OF_SIZE.get(subprimeBits);
  if (digest === undefined || !acceptableSizes(request, method)) return null;
  const primeBits = method === 'fips186_2' ? Math.ceil(request.primeBits / 64) * 64 : request.primeBits;
  const size = subprimeBits >> 3;
  const blocks = method === 'fips186_2' ? Math.floor((primeBits - 1) / 160) : Math.floor((primeBits - 1) / (digest.digestSize * 8));
  for (let given = request.seed; ; given = undefined) {
    let seed = given ?? random(method === 'fips186_2' ? size : digest.digestSize);
    let q: bigint;
    for (;;) {
      progress?.(0);
      q = subprimeOf(seed, size, digest, method);
      if (isPrime(q, request)) break;
      if (given !== undefined && method === 'fips186_4') return null;
      seed = random(seed.length);
    }
    progress?.(2);
    progress?.(3);
    const found = primeOver(q, method === 'fips186_2' ? incremented(seed) : seed, primeBits, blocks, digest, request);
    if (found === null) {
      if (given !== undefined && method === 'fips186_4') return null;
      continue;
    }
    progress?.(2);
    const { p, counter } = found;
    const canonical = request.index === undefined || method === 'fips186_2' ? null : canonicalGenerator(p, q, seed, request.index, digest);
    const { g, h } = canonical === null ? plainGenerator(p, q) : { g: canonical, h: null };
    progress?.(3);
    return { p, q, g, proof: { seed, counter, h, index: canonical === null ? null : request.index! } };
  }
}

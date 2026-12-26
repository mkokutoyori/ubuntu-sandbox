export function modPow(base: bigint, exp: bigint, m: bigint): bigint {
  let result = 1n;
  let b = base % m;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return result;
}

export function bitLength(n: bigint): number {
  return n.toString(2).length;
}

const SMALL_PRIMES: readonly bigint[] = [
  3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n, 43n, 47n,
  53n, 59n, 61n, 67n, 71n, 73n, 79n, 83n, 89n, 97n, 101n, 103n, 107n, 109n,
];

export type RandomBytes = (n: number) => Uint8Array;

export function defaultRandom(n: number): Uint8Array {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
  return out;
}

/**
 * Un candidat impair de `bits` bits dont les DEUX bits de tête sont à un :
 * cela garantit que le produit de deux premiers de n/2 bits fasse
 * exactement n bits, sans quoi `openssl genrsa 2048` rendrait de temps en
 * temps un module de 2047.
 */
function randomOddCandidate(bits: number, random: RandomBytes): bigint {
  let n = 0n;
  for (const b of random(Math.ceil(bits / 8))) n = (n << 8n) | BigInt(b);
  n &= (1n << BigInt(bits)) - 1n;
  n |= (3n << BigInt(bits - 2)) | 1n;
  return n;
}

/** Miller-Rabin (RFC 8017 le laisse au générateur ; c'est le test usuel). */
export function isProbablePrime(n: bigint, rounds = 20, random: RandomBytes = defaultRandom, onRoundPassed: () => void = () => {}): boolean {
  if (n < 2n || (n & 1n) === 0n) return n === 2n;
  for (const p of SMALL_PRIMES) {
    if (n === p) return true;
    if (n % p === 0n) return false;
  }
  let d = n - 1n;
  let s = 0n;
  while ((d & 1n) === 0n) { d >>= 1n; s++; }

  for (let i = 0; i < rounds; i++) {
    // Une base tirée au hasard dans [2, n-2]. Des bases fixes rendraient
    // le test contournable par un menteur de Carmichael construit exprès.
    let a = 0n;
    for (const b of random(8)) a = (a << 8n) | BigInt(b);
    a = 2n + (a % (n - 4n < 1n ? 1n : n - 4n));
    let x = modPow(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    let temoin = true;
    for (let r = 1n; r < s; r++) {
      x = (x * x) % n;
      if (x === n - 1n) { temoin = false; break; }
    }
    if (temoin) return false;
    onRoundPassed();
  }
  return true;
}

const SIEVE_LIMIT = 1 << 14;

const SIEVE_PRIMES: readonly number[] = (() => {
  const composite = new Uint8Array(SIEVE_LIMIT);
  const primes: number[] = [];
  for (let n = 3; n < SIEVE_LIMIT; n += 2) {
    if (composite[n]) continue;
    primes.push(n);
    for (let m = n * n; m < SIEVE_LIMIT; m += 2 * n) composite[m] = 1;
  }
  return primes;
})();

const SEARCH_SPAN = 1 << 11;

export function hasSmallFactor(n: bigint): boolean {
  return SIEVE_PRIMES.some((p) => n % BigInt(p) === 0n && n !== BigInt(p));
}

function divisibleBySievePrime(residues: readonly number[], delta: number, safe: boolean): boolean {
  const worst = safe ? 1 : 0;
  for (let i = 0; i < residues.length; i++) {
    if ((residues[i] + delta) % SIEVE_PRIMES[i] <= worst) return true;
  }
  return false;
}

function millerRabinRounds(bits: number): number {
  if (bits >= 1536) return 4;
  if (bits >= 1024) return 5;
  return 20;
}

export type PrimeGenerationEvent = 0 | 1 | 2 | 3;

function openSslMillerRabinChecks(bits: number): number {
  return bits > 2048 ? 128 : 64;
}


export function primalityRounds(bits: number, traced: boolean): number {
  return traced ? openSslMillerRabinChecks(bits) : millerRabinRounds(bits);
}

export interface PrimeSearch {
  readonly random?: RandomBytes;
  readonly safe?: boolean;
  readonly congruence?: { readonly modulus: bigint; readonly remainder: bigint };
  readonly rounds?: number;
  readonly progress?: (event: PrimeGenerationEvent) => void;
  readonly accepts?: (candidate: bigint) => boolean;
}

const SMALL_CANDIDATE_BITS = 27;

function isSmallPrime(n: bigint): boolean {
  if (n < 2n || (n % 2n === 0n && n !== 2n)) return false;
  for (let p = 3n; p * p <= n; p += 2n) if (n % p === 0n) return false;
  return true;
}

function generateSmallPrime(bits: number, random: RandomBytes, safe: boolean): bigint {
  for (;;) {
    const candidate = randomOddCandidate(bits, random);
    if (isSmallPrime(candidate) && (!safe || isSmallPrime(candidate >> 1n))) return candidate;
  }
}

export function generatePrime(bits: number, search: PrimeSearch = {}): bigint {
  const { random = defaultRandom, safe = false, congruence, progress, accepts = () => true } = search;
  if (bits <= SMALL_CANDIDATE_BITS && congruence === undefined) return generateSmallPrime(bits, random, safe);
  const step = congruence === undefined ? (safe ? 4 : 2) : Number(congruence.modulus);
  const rounds = search.rounds ?? primalityRounds(bits, progress !== undefined);
  for (;;) {
    let start = randomOddCandidate(bits, random);
    if (congruence !== undefined) start += congruence.remainder - (start % congruence.modulus);
    else if (safe) start |= 2n;
    const residues = SIEVE_PRIMES.map((p) => Number(start % BigInt(p)));
    for (let delta = 0; delta < SEARCH_SPAN * step; delta += step) {
      if (divisibleBySievePrime(residues, delta, safe)) continue;
      const candidate = start + BigInt(delta);
      if (bitLength(candidate) !== bits) break;
      if (!accepts(candidate)) continue;
      progress?.(0);
      if (!safe) {
        if (isProbablePrime(candidate, rounds, random, () => progress?.(1))) return candidate;
        continue;
      }
      const half = candidate >> 1n;
      if (!isProbablePrime(candidate, 1, random) || !isProbablePrime(half, 1, random)) continue;
      if (isProbablePrime(candidate, rounds, random, () => progress?.(1)) && isProbablePrime(half, rounds, random)) return candidate;
    }
  }
}

export function squareRoot(value: bigint, prime: bigint): bigint | null {
  if (value === 0n) return 0n;
  if (modPow(value, (prime - 1n) / 2n, prime) !== 1n) return null;
  let [odd, twos] = [prime - 1n, 0n];
  while ((odd & 1n) === 0n) { odd >>= 1n; twos++; }
  let nonResidue = 2n;
  while (modPow(nonResidue, (prime - 1n) / 2n, prime) === 1n) nonResidue++;
  let step = modPow(nonResidue, odd, prime);
  let root = modPow(value, (odd + 1n) / 2n, prime);
  let rest = modPow(value, odd, prime);
  while (rest !== 1n) {
    let exponent = 0n;
    for (let power = rest; power !== 1n; exponent++) power = (power * power) % prime;
    const factor = modPow(step, 1n << (twos - exponent - 1n), prime);
    [twos, step] = [exponent, (factor * factor) % prime];
    [root, rest] = [(root * factor) % prime, (rest * step) % prime];
  }
  return root;
}

import { IPv6Address } from '../../core/types';

const WORD_MASK = 0xffff;
const MANGLED_ZERO = 0xffff;
const MAXIMUM_PREFIX_LENGTH = 64;

export interface Nptv6Prefix {
  readonly address: IPv6Address;
  readonly length: number;
}

function foldOnesComplement(value: number): number {
  let folded = value;
  while (folded > WORD_MASK) folded = (folded & WORD_MASK) + Math.floor(folded / 0x10000);
  return folded;
}

function onesComplementAdd(left: number, right: number): number {
  return foldOnesComplement(left + right);
}

function onesComplementSum(words: readonly number[]): number {
  return words.reduce((sum, word) => onesComplementAdd(sum, word), 0);
}

function prefixBits(prefix: Nptv6Prefix): number[] {
  const words = [...prefix.address.getHextets()];
  return words.map((word, index) => {
    const covered = Math.max(0, Math.min(16, prefix.length - index * 16));
    const mask = covered === 0 ? 0 : (WORD_MASK << (16 - covered)) & WORD_MASK;
    return word & mask;
  });
}

export function isValidNptv6Prefix(prefix: Nptv6Prefix): boolean {
  if (prefix.length < 1 || prefix.length > MAXIMUM_PREFIX_LENGTH) return false;
  const hextets = prefix.address.getHextets();
  return prefixBits(prefix).every((word, index) => word === hextets[index]);
}

export class Nptv6Mapping {
  private readonly source: readonly number[];
  private readonly destination: readonly number[];
  private readonly adjustment: number;
  private readonly prefixLength: number;

  constructor(readonly from: Nptv6Prefix, readonly to: Nptv6Prefix) {
    if (!isValidNptv6Prefix(from) || !isValidNptv6Prefix(to)) {
      throw new Error('NPTv6 prefixes are at most 64 bits long and carry no host bits');
    }
    this.source = prefixBits(from);
    this.destination = prefixBits(to);
    this.prefixLength = Math.max(from.length, to.length);
    const sourceSum = onesComplementSum(this.source);
    const destinationSum = onesComplementSum(this.destination);
    this.adjustment = onesComplementAdd(sourceSum, WORD_MASK - destinationSum);
  }

  matches(address: IPv6Address): boolean {
    const hextets = address.getHextets();
    return prefixBits(this.from).every((word, index) => {
      const covered = Math.max(0, Math.min(16, this.from.length - index * 16));
      const mask = covered === 0 ? 0 : (WORD_MASK << (16 - covered)) & WORD_MASK;
      return (hextets[index] & mask) === word;
    });
  }

  map(address: IPv6Address): IPv6Address | null {
    const hextets = [...address.getHextets()];
    for (let index = 0; index * 16 < this.prefixLength; index++) {
      const covered = Math.max(0, Math.min(16, this.prefixLength - index * 16));
      const mask = (WORD_MASK << (16 - covered)) & WORD_MASK;
      hextets[index] = (hextets[index] & ~mask & WORD_MASK) | (this.destination[index] & mask);
    }
    let adjusted = 3;
    if (this.prefixLength > 48) {
      adjusted = 4;
      while (adjusted < 8 && hextets[adjusted] === MANGLED_ZERO) adjusted++;
      if (adjusted === 8) return null;
    }
    const sum = onesComplementAdd(hextets[adjusted], this.adjustment);
    hextets[adjusted] = sum === MANGLED_ZERO ? 0 : sum;
    return new IPv6Address(hextets);
  }
}

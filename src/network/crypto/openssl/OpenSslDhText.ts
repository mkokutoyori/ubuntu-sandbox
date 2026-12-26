import type { DhParameters } from '@/crypto/dh/keys';
import type { DsaGenerationProof } from '@/crypto/dsa';
import { bitLength } from '@/crypto/numbers/primes';
import { fieldParametersLines } from './KeyText';

export function dhParametersText(parameters: DhParameters, indent = 4, proof?: DsaGenerationProof): string {
  return [`DH Parameters: (${bitLength(parameters.prime)} bit)`, ...fieldParametersLines(parameters, proof)].map((line) => `${' '.repeat(indent)}${line}`).join('\n');
}

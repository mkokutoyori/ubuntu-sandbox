import { materialToEcPublic } from '@/crypto/ecc';
import type { CertificateRevocationList } from '../CertificateRevocationList';
import type { PkiPublicKey } from '../PkiKeyPair';
import type { CertificateFacts } from './CertificateFacts';
import { VERIFY_ERROR, type VerifyErrorCode } from './verificationErrors';

export type SuiteBLevel = '128only' | '128' | '192';

interface Allowance { p256: boolean; p384: boolean }

const allowanceOf = (level: SuiteBLevel): Allowance => ({ p256: level !== '192', p384: level !== '128only' });

function keyProblem(key: PkiPublicKey, signature: string | null, allowance: Allowance): VerifyErrorCode | null {
  const curve = key.algorithm === 'ecdsa' ? materialToEcPublic(key.material)?.curve.name : undefined;
  if (key.algorithm !== 'ecdsa') return VERIFY_ERROR.SUITE_B_INVALID_ALGORITHM;
  if (curve !== 'nistp384' && curve !== 'nistp256') return VERIFY_ERROR.SUITE_B_INVALID_CURVE;
  const large = curve === 'nistp384';
  if (signature !== null && signature !== (large ? 'ecdsa-with-SHA384' : 'ecdsa-with-SHA256')) return VERIFY_ERROR.SUITE_B_INVALID_SIGNATURE_ALGORITHM;
  if (!(large ? allowance.p384 : allowance.p256)) return VERIFY_ERROR.SUITE_B_LOS_NOT_ALLOWED;
  if (large) allowance.p256 = false;
  return null;
}

export interface LocatedProblem { readonly error: VerifyErrorCode; readonly depth: number }

export function suiteBChainProblem(chain: readonly CertificateFacts[], level: SuiteBLevel): LocatedProblem | null {
  const allowance = allowanceOf(level);
  const initial = { ...allowance };
  const [leaf] = chain;
  if (leaf.version !== 3) return { error: VERIFY_ERROR.SUITE_B_INVALID_VERSION, depth: 0 };
  const signedWithSmallerCurve = (error: VerifyErrorCode, index: number): LocatedProblem => ({
    error: error === VERIFY_ERROR.SUITE_B_LOS_NOT_ALLOWED && initial.p256 !== allowance.p256 ? VERIFY_ERROR.SUITE_B_CANNOT_SIGN_P_384_WITH_P_256 : error,
    depth: error === VERIFY_ERROR.SUITE_B_INVALID_SIGNATURE_ALGORITHM || error === VERIFY_ERROR.SUITE_B_LOS_NOT_ALLOWED ? Math.max(0, index - 1) : index,
  });
  const own = keyProblem(leaf.certificate.publicKey, null, allowance);
  if (own !== null) return signedWithSmallerCurve(own, 0);
  for (let index = 1; index < chain.length; index++) {
    if (chain[index].version !== 3) return { error: VERIFY_ERROR.SUITE_B_INVALID_VERSION, depth: index };
    const problem = keyProblem(chain[index].certificate.publicKey, chain[index - 1].certificate.signatureAlgorithm, allowance);
    if (problem !== null) return signedWithSmallerCurve(problem, index);
  }
  const top = chain[chain.length - 1].certificate;
  const last = keyProblem(top.publicKey, top.signatureAlgorithm, allowance);
  return last === null ? null : signedWithSmallerCurve(last, chain.length);
}

export function suiteBListProblem(list: CertificateRevocationList, key: PkiPublicKey, level: SuiteBLevel): VerifyErrorCode | null {
  return keyProblem(key, list.signatureAlgorithm, allowanceOf(level));
}

import type { X509Certificate } from './X509Certificate';
import type { CertificateRevocationList } from './CertificateRevocationList';
import type { VerificationReason } from './CertificateVerifier';
import { VERIFY_ERROR, verifyErrorText, type VerifyErrorCode } from './validation/verificationErrors';

const ERROR_OF_REASON: Readonly<Record<Exclude<VerificationReason, 'unknown' | 'crl-stale'>, VerifyErrorCode>> = {
  expired: VERIFY_ERROR.CERT_HAS_EXPIRED, 'not-yet-valid': VERIFY_ERROR.CERT_NOT_YET_VALID, 'bad-signature': VERIFY_ERROR.CERT_SIGNATURE_FAILURE,
  revoked: VERIFY_ERROR.CERT_REVOKED, 'crl-untrusted': VERIFY_ERROR.CRL_SIGNATURE_FAILURE, 'not-a-ca': VERIFY_ERROR.INVALID_CA,
  'path-length': VERIFY_ERROR.PATH_LENGTH_EXCEEDED, 'chain-too-long': VERIFY_ERROR.CERT_CHAIN_TOO_LONG, purpose: VERIFY_ERROR.INVALID_PURPOSE,
  'key-usage': VERIFY_ERROR.KEYUSAGE_NO_CERTSIGN, 'weak-key': VERIFY_ERROR.EE_KEY_TOO_SMALL, 'weak-ca-key': VERIFY_ERROR.CA_KEY_TOO_SMALL,
  'weak-digest': VERIFY_ERROR.CA_MD_TOO_WEAK, 'hostname-mismatch': VERIFY_ERROR.HOSTNAME_MISMATCH, 'permitted-subtree': VERIFY_ERROR.PERMITTED_VIOLATION,
  'excluded-subtree': VERIFY_ERROR.EXCLUDED_VIOLATION, 'name-syntax': VERIFY_ERROR.UNSUPPORTED_NAME_SYNTAX,
  'critical-extension': VERIFY_ERROR.UNHANDLED_CRITICAL_EXTENSION, rejected: VERIFY_ERROR.CERT_REJECTED,
};

const REASON_OF_ERROR: Readonly<Partial<Record<VerifyErrorCode, VerificationReason>>> = {
  ...Object.fromEntries(Object.entries(ERROR_OF_REASON).map(([reason, error]) => [error, reason])),
  [VERIFY_ERROR.UNABLE_TO_GET_CRL]: 'crl-stale', [VERIFY_ERROR.CRL_HAS_EXPIRED]: 'crl-stale', [VERIFY_ERROR.CRL_NOT_YET_VALID]: 'crl-stale',
  [VERIFY_ERROR.UNABLE_TO_GET_CRL_ISSUER]: 'crl-untrusted', [VERIFY_ERROR.KEYUSAGE_NO_CRL_SIGN]: 'crl-untrusted',
  [VERIFY_ERROR.DIFFERENT_CRL_SCOPE]: 'crl-untrusted', [VERIFY_ERROR.CRL_PATH_VALIDATION_ERROR]: 'crl-untrusted',
  [VERIFY_ERROR.UNHANDLED_CRITICAL_CRL_EXTENSION]: 'crl-untrusted', [VERIFY_ERROR.INVALID_EXTENSION]: 'crl-untrusted',
  [VERIFY_ERROR.INVALID_NON_CA]: 'not-a-ca', [VERIFY_ERROR.PROXY_CERTIFICATES_NOT_ALLOWED]: 'critical-extension',
  [VERIFY_ERROR.KEYUSAGE_NO_DIGITAL_SIGNATURE]: 'key-usage', [VERIFY_ERROR.UNABLE_TO_VERIFY_LEAF_SIGNATURE]: 'unknown',
  [VERIFY_ERROR.SUBTREE_MINMAX]: 'name-syntax', [VERIFY_ERROR.UNSUPPORTED_CONSTRAINT_TYPE]: 'name-syntax', [VERIFY_ERROR.UNSUPPORTED_CONSTRAINT_SYNTAX]: 'name-syntax',
};

export function reasonForError(error: VerifyErrorCode): VerificationReason {
  return REASON_OF_ERROR[error] ?? 'unknown';
}

function errorOf(
  reason: VerificationReason, cert: X509Certificate, lists: readonly CertificateRevocationList[], chain: readonly X509Certificate[],
): VerifyErrorCode {
  if (reason === 'crl-stale') return [cert, ...chain].every((member) => lists.some((list) => list.issuer === member.issuer)) ? VERIFY_ERROR.CRL_HAS_EXPIRED : VERIFY_ERROR.UNABLE_TO_GET_CRL;
  if (reason !== 'unknown') return ERROR_OF_REASON[reason];
  const top = chain[chain.length - 1];
  if (chain.length > 1 && top.subject === top.issuer) return VERIFY_ERROR.SELF_SIGNED_CERT_IN_CHAIN;
  return cert.subject === cert.issuer ? VERIFY_ERROR.DEPTH_ZERO_SELF_SIGNED_CERT : VERIFY_ERROR.UNABLE_TO_GET_ISSUER_CERT_LOCALLY;
}

export function x509VerifyError(
  reason: VerificationReason, cert: X509Certificate, lists: readonly CertificateRevocationList[], chain: readonly X509Certificate[] = [],
): { n: number; texte: string } {
  const error = errorOf(reason, cert, lists, chain);
  return { n: error, texte: verifyErrorText(error) };
}

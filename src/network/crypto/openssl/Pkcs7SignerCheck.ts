import type { X509Certificate } from '@/network/pki/X509Certificate';
import { carriesDigest, signatureErrors } from './MessageSignature';
import { LIBRARY, namedError } from './namedErrors';
import type { QueuedError } from './OpenSslErrorQueue';
import { ATTRIBUTE, attributesOf, attributeValue, digestOfAlgorithm, identifies, signedBytes, type SignedData, type SignerRecord } from './SignedData';

const verifyError = (reason: string, line: number): QueuedError =>
  namedError(LIBRARY.pkcs7, reason, 'PKCS7_signatureVerify', '../crypto/pkcs7/pk7_doit.c', line);

export const SIGNER_NOT_FOUND = namedError(LIBRARY.pkcs7, 'signer certificate not found', 'PKCS7_get0_signers', '../crypto/pkcs7/pk7_smime.c', 428);

export function signerOf(record: SignerRecord, candidates: readonly X509Certificate[]): X509Certificate | null {
  return candidates.find((candidate) => identifies(record.identifier, candidate)) ?? null;
}

export function signerRecordErrors(data: SignedData, record: SignerRecord, signer: X509Certificate, content: Uint8Array): readonly QueuedError[] | null {
  const digest = digestOfAlgorithm(record.digestAlgorithm);
  const listed = digest !== null && data.digestAlgorithms.some((present) => digestOfAlgorithm(present)?.name === digest.name);
  if (!listed) return [verifyError('unable to find message digest', 1039)];
  const attributes = attributesOf(record.signedAttributes);
  if (attributes.length > 0) {
    const outcome = carriesDigest(attributeValue(record.signedAttributes, ATTRIBUTE.messageDigest), digest, content);
    if (outcome === 'missing') return [verifyError('unable to find message digest', 1076)];
    if (outcome !== 'same') return [verifyError('digest failure', 1081)];
  }
  const errors = signatureErrors(signer.publicKey, digest, attributes.length > 0 ? signedBytes(record.signedAttributes!) : content, record.signature);
  return errors === null ? null : [...errors, verifyError('signature failure', 1122)];
}

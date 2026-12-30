import { equalBytes } from '@/crypto/encoding';
import { children, contextTag, integerMagnitude, oidValue, parseDer, TAG, type DerNode } from '@/network/pki/der/Asn1';
import { canonicalNameBytes } from '@/network/pki/der/DistinguishedName';
import { certificateExtensionNodes, subjectNameDerOf } from '@/network/pki/der/X509Der';
import { EXTENSION_OID } from '@/network/pki/validation/CertificateFacts';
import { PathValidation, type PathParameters } from '@/network/pki/validation/PathValidation';
import { verifyErrorText } from '@/network/pki/validation/verificationErrors';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { signingCertificateProblem } from './EssCertificates';
import { LIBRARY, namedError } from './namedErrors';
import type { QueuedError } from './OpenSslErrorQueue';
import type { TrustStore } from './OpenSslTrust';
import { SIGNER_NOT_FOUND, signerOf, signerRecordErrors } from './Pkcs7SignerCheck';
import { ATTRIBUTE, attributeValue, digestOfAlgorithm, includedCertificates, type SignedData } from './SignedData';
import { failureNames } from './TimestampText';
import type { Imprint, TimestampInfo, TimestampStatus, TimestampToken } from './TimestampStructures';

const STATUS_NAMES: readonly string[] = ['granted', 'grantedWithMods', 'rejection', 'waiting', 'revocationWarning', 'revocationNotification'];
const DIRECTORY_NAME = contextTag(4, true);

const refusal = (reason: string, routine: string, line: number, data?: string): QueuedError =>
  namedError(LIBRARY.ts, reason, routine, '../crypto/ts/ts_rsp_verify.c', line, data);

export interface ExpectedTimestamp {
  readonly policy: string | null;
  readonly nonce: Uint8Array | null;
  readonly digest: Uint8Array | null;
  readonly algorithm: Uint8Array | null;
  readonly data: Uint8Array | null;
}

export interface TimestampTrust { readonly store: TrustStore; readonly untrusted: readonly X509Certificate[]; readonly settings: PathParameters }

export function statusProblem(status: TimestampStatus): QueuedError | null {
  if (status.status <= 1) return null;
  return refusal(
    'no time stamp token', 'ts_check_status_info', 390,
    `status code: ${STATUS_NAMES[status.status] ?? 'unknown code'}, status text: ${status.texts.join('/') || 'unspecified'}, failure codes: ${failureNames(status)}`,
  );
}

function signerRefusal(signed: SignedData, { store, untrusted, settings }: TimestampTrust): { readonly signer: X509Certificate } | { readonly errors: readonly QueuedError[] } {
  if (signed.signers.length !== 1) return { errors: [refusal('there must be one signer', 'TS_RESP_verify_signature', 112)] };
  const [record] = signed.signers;
  const included = includedCertificates(signed);
  const signer = signerOf(record, [...untrusted, ...included]);
  if (signer === null) return { errors: [SIGNER_NOT_FOUND] };
  const { accepted, error, chain } = new PathValidation(
    signer, { store: store.certificates, untrusted: [...untrusted, ...included], lists: store.lists }, settings,
  ).validate();
  if (!accepted) return { errors: [refusal('certificate verify error', 'ts_verify_cert', 190, `Verify error:${verifyErrorText(error)}`)] };
  const [first, second] = [ATTRIBUTE.signingCertificate, ATTRIBUTE.signingCertificateV2].map((type) => attributeValue(record.signedAttributes, type));
  const problem = signingCertificateProblem(first, second, chain);
  if (problem !== null) return { errors: [problem] };
  const errors = signerRecordErrors(signed, record, signer, signed.content!);
  return errors === null ? { signer } : { errors: [...errors, refusal('signature failure', 'TS_RESP_verify_signature', 148)] };
}

function acceptableParameters(encoded: Uint8Array): boolean {
  const parameters = children(parseDer(encoded))[1];
  return parameters === undefined || parameters.tag === TAG.NULL;
}

const algorithmName = (encoded: Uint8Array): string => oidValue(children(parseDer(encoded))[0]);

function sameImprint(algorithm: Uint8Array | null, digest: Uint8Array, imprint: Imprint): boolean {
  if (algorithm !== null) {
    if (algorithmName(algorithm) !== algorithmName(imprint.algorithm)) return false;
    if (!acceptableParameters(algorithm) || !acceptableParameters(imprint.algorithm)) return false;
  }
  return equalBytes(digest, imprint.digest);
}

function names(certificate: X509Certificate, name: DerNode): boolean {
  if (name.tag === DIRECTORY_NAME && equalBytes(canonicalNameBytes(children(name)[0]), canonicalNameBytes(parseDer(subjectNameDerOf(certificate))))) return true;
  const alternatives = certificateExtensionNodes(certificate).find(({ oid }) => oid === EXTENSION_OID.subjectAltName);
  return alternatives !== undefined && children(parseDer(alternatives.value)).some((candidate) => equalBytes(candidate.raw, name.raw));
}

function contentProblem(info: TimestampInfo, expected: ExpectedTimestamp): readonly QueuedError[] | null {
  const mismatch = [refusal('message imprint mismatch', 'ts_check_imprints', 512)];
  if (info.version !== 1) return [refusal('unsupported version', 'int_ts_RESP_verify_token', 314)];
  if (expected.policy !== null && expected.policy !== info.policy) return [refusal('policy mismatch', 'ts_check_policy', 411)];
  if (expected.digest !== null && !sameImprint(expected.algorithm, expected.digest, info.imprint)) return mismatch;
  if (expected.data !== null) {
    const digest = digestOfAlgorithm(info.imprint.algorithm);
    if (digest === null) return [];
    if (!sameImprint(info.imprint.algorithm, digest.hash.digest(expected.data), info.imprint)) return mismatch;
  }
  if (expected.nonce === null) return null;
  if (info.nonce === null) return [refusal('nonce not returned', 'ts_check_nonces', 521)];
  const [asked, given] = [expected.nonce, info.nonce].map((nonce) => integerMagnitude(parseDer(nonce)));
  return equalBytes(asked, given) ? null : [refusal('nonce mismatch', 'ts_check_nonces', 527)];
}

export function timestampProblem({ signed, info }: TimestampToken, expected: ExpectedTimestamp, trust: TimestampTrust): readonly QueuedError[] | null {
  const checked = signerRefusal(signed, trust);
  if ('errors' in checked) return checked.errors;
  const problem = contentProblem(info, expected);
  if (problem !== null) return problem;
  return info.authority !== null && !names(checked.signer, info.authority) ? [refusal('tsa name mismatch', 'int_ts_RESP_verify_token', 334)] : null;
}

import { equalBytes } from '@/crypto/encoding';
import { children, contextTag, der, integerMagnitude, parseDer, TAG, type DerNode } from '@/network/pki/der/Asn1';
import { canonicalNameBytes } from '@/network/pki/der/DistinguishedName';
import { encodeCertificate } from '@/network/pki/der/X509Der';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { LIBRARY, namedError } from './namedErrors';
import type { OpenSslDigest } from './OpenSslDigests';
import { findDigest } from './OpenSslDigests';
import type { QueuedError } from './OpenSslErrorQueue';
import { algorithm, certificateIdentifier, digestIdentifier, digestOfAlgorithm } from './SignedData';

const ESS_FILE = '../crypto/ess/ess_lib.c';
const DIRECTORY_NAME = 4;
const MISSING_ATTRIBUTE = namedError(LIBRARY.cms, 'content type not signed data', 'OSSL_ESS_check_signing_certs', ESS_FILE, 309);

const findError = (reason: string, line: number): QueuedError => namedError(LIBRARY.ess, reason, 'find', ESS_FILE, line);

function certificateReference(certificate: X509Certificate, digest: OpenSslDigest, version: 1 | 2, withIssuer: boolean): Uint8Array {
  const identifier = certificateIdentifier(certificate);
  const issuer = identifier.kind === 'issuer' && withIssuer ? [der.sequence(der.sequence(der.explicit(DIRECTORY_NAME, identifier.issuer)), identifier.serial)] : [];
  const hashAlgorithm = version === 2 && digest.name !== 'sha256' ? [algorithm(digestIdentifier(digest))] : [];
  return der.sequence(...hashAlgorithm, der.octetString(digest.hash.digest(encodeCertificate(certificate))), ...issuer);
}

export function signingCertificate(signer: X509Certificate, digest: OpenSslDigest, others: readonly X509Certificate[] = [], withIssuer = true): Uint8Array {
  const version = digest.name === 'sha1' ? 1 : 2;
  return der.sequence(der.sequence(
    certificateReference(signer, digest, version, withIssuer), ...others.map((certificate) => certificateReference(certificate, digest, version, true)),
  ));
}

function sameIssuer(node: DerNode, certificate: X509Certificate): boolean {
  const [names, serial] = children(node);
  const own = certificateIdentifier(certificate);
  const [name, ...more] = children(names);
  if (own.kind !== 'issuer' || more.length > 0 || name?.tag !== contextTag(DIRECTORY_NAME, true)) return false;
  return equalBytes(canonicalNameBytes(children(name)[0]), canonicalNameBytes(parseDer(own.issuer)))
    && equalBytes(integerMagnitude(serial), integerMagnitude(parseDer(own.serial)));
}

function referenceProblem(reference: DerNode, version: 1 | 2, index: number, chain: readonly X509Certificate[]): QueuedError | null {
  const fields = children(reference);
  const named = version === 2 && fields[0]?.tag === TAG.SEQUENCE ? fields.shift()! : null;
  const digest = named === null ? findDigest(version === 1 ? 'sha1' : 'sha256')! : digestOfAlgorithm(named.raw);
  if (digest === null) return findError('ess digest alg unknown', 257);
  const [hash, issuer] = fields;
  if (chain.length > 0 && hash.content.length !== digest.hash.digestSize) return findError('ess cert digest error', 267);
  const position = chain.findIndex((certificate) => (
    equalBytes(hash.content, digest.hash.digest(encodeCertificate(certificate))) && (issuer === undefined || sameIssuer(issuer, certificate))));
  if (position < 0) return findError('ess cert id not found', 288);
  return (position === 0) === (index === 0) ? null : findError('ess cert id wrong order', 281);
}

export function signingCertificateProblem(first: DerNode | null, second: DerNode | null, chain: readonly X509Certificate[]): QueuedError | null {
  if (first === null && second === null) return MISSING_ATTRIBUTE;
  const references = [first, second].map((value) => (value === null ? null : children(children(value)[0])));
  if (references.some((list) => list?.length === 0)) return namedError(LIBRARY.ess, 'empty ess cert id list', 'OSSL_ESS_check_signing_certs', ESS_FILE, 313);
  for (const [at, list] of references.entries()) {
    for (const [index, reference] of (list ?? []).entries()) {
      const problem = referenceProblem(reference, at === 0 ? 1 : 2, index, chain);
      if (problem !== null) return problem;
    }
  }
  return null;
}

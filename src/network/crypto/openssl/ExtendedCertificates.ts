import { materialToEcPublic } from '@/crypto/ecc';
import type { NamePrintingStyle } from '@/network/pki/der/NamePrinting';
import { printedName } from '@/network/pki/der/NamePrinting';
import { sameName } from '@/network/pki/der/DistinguishedName';
import { factsOf } from '@/network/pki/validation/CertificateFacts';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { publicKeyOf } from '@/network/pki/PkiKeyPair';
import { CertificateSelectionFailure, type CertificateSelection, type RequestedClientCertificate } from '@/network/tls/TlsClientSession';
import { chosenScheme, signatureSchemeNamed } from '@/network/tls/signatureSchemes';
import { keyMismatchErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost } from './OpenSslHost';
import { loaded, refused, type Loaded } from './OpenSslIo';
import { loadCertificate, loadCertificates, loadPrivateKey, type EncodedFormat } from './OpenSslKeys';
import type { CommandLine } from './OpenSslOptions';
import { chainFromStore, type Credential } from './TlsContextOptions';
import type { TrustStore } from './OpenSslTrust';

interface Entry { certificate?: string; key?: string; chain?: string; built: boolean; certificateFormat?: EncodedFormat; keyFormat?: EncodedFormat }

export interface ExtendedCertificate extends Credential { readonly built: boolean }

const format = (value: string): EncodedFormat => (/^[dD]/.test(value) ? 'DER' : 'PEM');

function entriesOf(line: CommandLine): Loaded<readonly Entry[]> {
  const entries: Entry[] = [];
  for (const [name, value] of line.inOrder()) {
    if (!/^x(cert|key|chain|chain_build|certform|keyform)$/.test(name)) continue;
    let current = entries[entries.length - 1];
    if (current === undefined || (name === 'xcert' && current.certificate !== undefined)) {
      current = { built: false, certificateFormat: current?.certificateFormat, keyFormat: current?.keyFormat };
      entries.push(current);
    }
    if (name === 'xcert') current.certificate = value;
    else if (name === 'xkey') {
      if (current.key !== undefined) return refused(`${line.prog}: Key already specified`);
      current.key = value;
    } else if (name === 'xchain') {
      if (current.chain !== undefined) return refused(`${line.prog}: Chain already specified`);
      current.chain = value;
    } else if (name === 'xchain_build') current.built = true;
    else if (name === 'xcertform') current.certificateFormat = format(value);
    else current.keyFormat = format(value);
  }
  return loaded(entries.length === 1 && entries[0].certificate === undefined ? [] : entries);
}

export function extendedCertificates(host: OpenSslHost, line: CommandLine): Loaded<readonly ExtendedCertificate[]> {
  const entries = entriesOf(line);
  if (entries.ok === false) return entries;
  const certificates: ExtendedCertificate[] = [];
  for (const { certificate, key, chain, built, certificateFormat, keyFormat } of entries.value) {
    if (certificate === undefined) return refused('Missing filename');
    const leaf = loadCertificate(host, certificate, 'Server Certificate', certificateFormat);
    if (leaf.ok === false) return leaf;
    const privateKey = loadPrivateKey(host, key ?? certificate, null, 'server key', key === undefined ? certificateFormat : keyFormat);
    if (privateKey.ok === false) return privateKey;
    const issuers = chain === undefined ? loaded([]) : loadCertificates(host, chain, 'server chain');
    if (issuers.ok === false) return issuers;
    certificates.push({ chain: [leaf.value, ...issuers.value], privateKey: privateKey.value, built });
  }
  return loaded(certificates);
}

const CALLBACK_FAILED: QueuedError = {
  code: 0x0a0000ea, library: 'SSL routines', routine: 'tls_prepare_client_certificate', reason: 'callback failed', file: '../ssl/statem/statem_clnt.c', line: 3460,
};

const KEY_TYPES: Readonly<Record<string, string>> = { rsa: 'rsa_sign', dsa: 'dss_sign', ecdsa: 'ecdsa_sign' };

function signedWithShared(certificate: X509Certificate, shared: readonly string[]): boolean {
  return shared.some((name) => {
    const { family, digest } = signatureSchemeNamed(name) ?? {};
    if (digest === null || digest === undefined) return family !== undefined && certificate.signatureAlgorithm === family.toUpperCase();
    return (family === 'pkcs1' && certificate.signatureAlgorithm === `${digest}WithRSAEncryption`)
      || (family === 'ecdsa' && certificate.signatureAlgorithm === `ecdsa-with-${digest.toUpperCase()}`);
  });
}

function suitability({ chain: [leaf, ...issuers], privateKey }: Credential, { authorities, types, shared, tls13 }: RequestedClientCertificate) {
  const endSignature = tls13 ? chosenScheme(leaf.publicKey, shared, true) !== null : signedWithShared(leaf, shared);
  const parameters = leaf.publicKey.algorithm !== 'ecdsa' || materialToEcPublic(leaf.publicKey.material) !== null;
  const signs = shared.some((name) => chosenScheme(privateKey, [name], tls13) !== null);
  const expectedType = KEY_TYPES[privateKey.algorithm];
  const named = authorities.length === 0 || [leaf, ...issuers].some(({ issuer }) => authorities.some((name) => sameName(name, issuer)));
  return {
    valid: endSignature && parameters, signs, endSignature, authoritySignature: issuers.every((issuer) => signedWithShared(issuer, shared)), parameters, named,
    typed: expectedType === undefined || types.includes(expectedType),
  };
}

function suitabilityLines(candidate: ExtendedCertificate, index: number, request: RequestedClientCertificate, style: NamePrintingStyle): readonly string[] {
  const { valid, signs, endSignature, authoritySignature, parameters, named, typed } = suitability(candidate, request);
  const flag = (name: string, given: boolean): string => `\t${name}: ${given ? 'OK' : 'NOT OK'}`;
  return [
    `Checking cert chain ${index + 1}:`, `Subject: ${printedName(factsOf(candidate.chain[0]).subjectNode, style)}`, flag('Overall Validity', valid), flag('Sign with EE key', signs),
    flag('EE signature', endSignature), flag('CA signature', authoritySignature), flag('EE key parameters', parameters), flag('CA key parameters', true),
    flag('Explicitly sign with EE key', signs), flag('Issuer Name', named), flag('Certificate Type', typed), '\tSuite B: not tested',
  ];
}

export function servedSuitabilityLines(certificates: readonly ExtendedCertificate[], schemes: readonly string[], tls13: boolean, style: NamePrintingStyle): readonly string[] {
  const request = { authorities: [], signatureSchemes: schemes, types: Object.values(KEY_TYPES), shared: schemes, tls13 };
  return certificates.flatMap((candidate, index) => suitabilityLines(candidate, index, request, style));
}

export function selectionAmong(
  host: OpenSslHost, certificates: readonly ExtendedCertificate[], store: TrustStore, style: NamePrintingStyle, say: (...lines: readonly string[]) => void,
  onFailure: (errors: readonly QueuedError[]) => void,
): CertificateSelection {
  return (request) => {
    let selected: Credential | null = null;
    certificates.forEach((candidate, index) => {
      const { valid } = suitability(candidate, request);
      const [leaf] = candidate.chain;
      say(...suitabilityLines(candidate, index, request, style));
      if (!valid) return;
      if (publicKeyOf(candidate.privateKey).material !== leaf.publicKey.material) {
        onFailure([...keyMismatchErrors(leaf.publicKey, candidate.privateKey), CALLBACK_FAILED]);
        throw new CertificateSelectionFailure();
      }
      const issuers = candidate.built || candidate.chain.length === 1 ? chainFromStore(host, leaf, store) : candidate.chain.slice(1);
      selected = { chain: [leaf, ...issuers], privateKey: candidate.privateKey };
    });
    return selected;
  };
}

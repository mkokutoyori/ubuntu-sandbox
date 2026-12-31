import { PkiKeyPair, publicKeyOf, type PkiPrivateKey, type PkiPublicKey } from '@/network/pki/PkiKeyPair';
import { buildCertificateRequest } from '@/network/pki/CertificateSigningRequest';
import { tbsPayload, type X509Certificate } from '@/network/pki/X509Certificate';
import { csrToPem, pemToCert, pemToCrl } from '@/network/pki/pem';
import { certificateFingerprints, iosDate } from './CertificateDisplay';
import type { CryptoRsaKey, PkiTrustpoint } from '../security/CiscoSecurityConfig';
import type { CryptoEcKey } from './EcKeyPairs';
import type { RsaPrivateKey } from '@/crypto/rsa';
import { privateKeyToMaterial } from '@/crypto/rsa';
import { generateSelfSignedCertificate } from '@/network/pki/SelfSignedCertificate';
import { rsaKeyOf } from './KeyFamilies';
import { requestContent, serialAnnouncement, subjectAnnouncements, type EnrollmentAnswers, type RouterIdentityHost } from './EnrollmentRequest';
import { parseEnrollmentUrl, type PkiEnrollmentClient } from './PkiEnrollmentClient';

export interface PkiStore {
  readonly pkiTrustpoints: ReadonlyMap<string, PkiTrustpoint>;
  readonly ecKeys: readonly Pick<CryptoEcKey, 'label' | 'exportable' | 'privateKey'>[];
  readonly defaultRsaLabel?: string;
  rsaKeyFor(purpose: 'signature', label?: string): CryptoRsaKey | undefined;
}

export interface TrustpointEnrollmentHost extends RouterIdentityHost {
  security(): PkiStore;
  client(): PkiEnrollmentClient;
  downloadCrl(trustpoint: PkiTrustpoint): Promise<boolean>;
  hostname(): string;
  install(trustpoint: PkiTrustpoint): void;
  now(): number;
  after(ms: number, fn: () => void): unknown;
  cancel(handle: unknown): void;
}

interface PendingEnrollment {
  readonly transaction: number | null;
  readonly key: PkiPrivateKey;
  readonly publicKey: PkiPublicKey;
}

const pending = new WeakMap<PkiTrustpoint, PendingEnrollment>();
const crlTimers = new WeakMap<PkiTrustpoint, unknown>();
const usesCrl = (trustpoint: PkiTrustpoint): boolean =>
  trustpoint.revocationCheck === 'crl' || trustpoint.revocationCheck === 'crl-or-ocsp' || trustpoint.revocationCheck === 'crl-then-ocsp';

export function pendingTransactionOf(trustpoint: PkiTrustpoint): number | null {
  return pending.get(trustpoint)?.transaction ?? null;
}

function endpointOf(trustpoint: PkiTrustpoint) {
  if (!trustpoint.enrollmentUrl) return null;
  return parseEnrollmentUrl(trustpoint.enrollmentUrl);
}

export type OfferedCaCertificate = { readonly certificate: X509Certificate } | { readonly refusal: string };

export type FingerprintVerdict = 'matched' | 'mismatch' | 'unknown';

export async function fetchCaCertificate(host: TrustpointEnrollmentHost, name: string): Promise<OfferedCaCertificate> {
  const trustpoint = host.security().pkiTrustpoints.get(name);
  if (!trustpoint) return { refusal: `% Trustpoint ${name} not configured` };
  const endpoint = endpointOf(trustpoint);
  if (!endpoint) return { refusal: `% Trustpoint ${name} has no usable "enrollment url http://..." (selfsigned and terminal have no CA to ask)` };
  const reply = await host.client().getCaCertificate(endpoint);
  if (!reply.ok || reply.status !== 'SUCCESS') {
    return { refusal: `% Error in receiving Certificate Authority certificate: status = FAIL${reply.error ? ` (${reply.error})` : ''}` };
  }
  const certificate = pemToCert(reply.body);
  return certificate ? { certificate } : { refusal: '% Error in receiving Certificate Authority certificate: status = FAIL (unreadable certificate)' };
}

export function pastedCaCertificate(text: string): OfferedCaCertificate {
  const certificate = pemToCert(text);
  return certificate ? { certificate } : { refusal: '% Error: the pasted text is not a PEM certificate' };
}

export function describeCaCertificate(trustpoint: PkiTrustpoint, certificate: X509Certificate): { readonly text: string; readonly verdict: FingerprintVerdict } {
  const { md5: md5Digest, sha1: sha1Digest } = certificateFingerprints(certificate);
  const lines = ['Certificate has the following attributes:', `       Fingerprint MD5: ${md5Digest}`, `      Fingerprint SHA1: ${sha1Digest}`];
  if (!trustpoint.fingerprint) return { text: lines.join('\n'), verdict: 'unknown' };
  const wanted = trustpoint.fingerprint.replace(/[\s:]/g, '').toUpperCase();
  const matches = [md5Digest, sha1Digest].some((digest) => digest.replace(/\s/g, '') === wanted);
  lines.push(...matches
    ? ['% Certificate validated - fingerprint matched.']
    : ['% Certificate validation failed - fingerprint mismatch', '% Certificate Authority certificate rejected']);
  return { text: lines.join('\n'), verdict: matches ? 'matched' : 'mismatch' };
}

export function acceptCaCertificate(host: TrustpointEnrollmentHost, trustpoint: PkiTrustpoint, certificate: X509Certificate): string {
  trustpoint.caCert = certificate;
  host.install(trustpoint);
  return 'Trustpoint CA certificate accepted.';
}

export async function authenticateTrustpoint(host: TrustpointEnrollmentHost, name: string): Promise<string> {
  const offer = await fetchCaCertificate(host, name);
  if ('refusal' in offer) return offer.refusal;
  const trustpoint = host.security().pkiTrustpoints.get(name)!;
  const { text, verdict } = describeCaCertificate(trustpoint, offer.certificate);
  return verdict === 'mismatch' ? text : `${text}\n${acceptCaCertificate(host, trustpoint, offer.certificate)}`;
}

interface EnrollmentKey { readonly privateKey: PkiPrivateKey; readonly publicKey: PkiPublicKey }

const ofRsa = (key: RsaPrivateKey): PkiPrivateKey => ({ algorithm: 'rsa', material: privateKeyToMaterial(key) });

function enrollmentKeyFor(host: TrustpointEnrollmentHost, trustpoint: PkiTrustpoint): EnrollmentKey {
  const { ecKeys } = host.security();
  const elliptic = ecKeys.find((candidate) => candidate.label === trustpoint.ecKeypair);
  const label = trustpoint.rsaKeypair ?? host.security().defaultRsaLabel;
  const labelled = label === undefined ? undefined : host.security().rsaKeyFor('signature', label);
  trustpoint.keyExportable = (elliptic ?? labelled)?.exportable === true;
  if (elliptic) return { privateKey: elliptic.privateKey, publicKey: publicKeyOf(elliptic.privateKey) };
  const shown = labelled ? rsaKeyOf(host.hostname(), labelled) : null;
  if (!shown) return PkiKeyPair.generate('rsa', labelled?.modulus);
  const privateKey = ofRsa(shown.privateKey);
  return { privateKey, publicKey: publicKeyOf(privateKey) };
}

export function enrollmentProblem(host: TrustpointEnrollmentHost, name: string): string | null {
  const trustpoint = host.security().pkiTrustpoints.get(name);
  if (!trustpoint) return `% Trustpoint ${name} not configured`;
  if (trustpoint.ecKeypair !== undefined && !host.security().ecKeys.some((key) => key.label === trustpoint.ecKeypair)) {
    return `% EC key pair ${trustpoint.ecKeypair} does not exist: use 'crypto key generate ec keysize' first`;
  }
  if (trustpoint.source === 'selfsigned') return null;
  if (!trustpoint.caCert) return `% Trustpoint ${name} is not authenticated — run 'crypto pki authenticate ${name}' first`;
  if (trustpoint.source !== 'terminal' && !endpointOf(trustpoint)) return `% Trustpoint ${name} has no usable "enrollment url http://..."`;
  return null;
}

function buildRequest(host: TrustpointEnrollmentHost, trustpoint: PkiTrustpoint, key: EnrollmentKey, answers: EnrollmentAnswers): string {
  const { subject, alternativeNames, attributes } = requestContent(host, trustpoint, answers);
  return csrToPem(buildCertificateRequest(subject, key, alternativeNames, undefined, attributes));
}

export function requestText(host: TrustpointEnrollmentHost, trustpoint: PkiTrustpoint, answers: EnrollmentAnswers): string {
  const waiting = pending.get(trustpoint);
  const { privateKey, publicKey } = waiting ? { privateKey: waiting.key, publicKey: waiting.publicKey } : enrollmentKeyFor(host, trustpoint);
  pending.set(trustpoint, { transaction: null, key: privateKey, publicKey });
  const request = buildRequest(host, trustpoint, { privateKey, publicKey }, answers);
  return ['Certificate Request follows:', '', request.trimEnd(), '', '---End - This line not part of the certificate request---'].join('\n');
}

const announcements = (host: TrustpointEnrollmentHost, trustpoint: PkiTrustpoint): string[] => [
  ...subjectAnnouncements(host, trustpoint),
  ...(trustpoint.serialNumber !== undefined && trustpoint.serialNumber !== 'none' ? [serialAnnouncement(host)] : []),
];

const SELF_SIGNED_EXPIRY = Date.UTC(2030, 0, 1);
const TEN_YEARS_MS = 10 * 365 * 86_400_000;

export function issueSelfSigned(host: TrustpointEnrollmentHost, trustpoint: PkiTrustpoint, answers: EnrollmentAnswers): string {
  const now = host.now();
  const { subject, alternativeNames } = requestContent(host, trustpoint, answers);
  const { cert, privateKey } = generateSelfSignedCertificate(subject, {
    now, validityMs: SELF_SIGNED_EXPIRY > now ? SELF_SIGNED_EXPIRY - now : TEN_YEARS_MS,
    keyPair: enrollmentKeyFor(host, trustpoint),
    extensions: { basicConstraints: { cA: true }, ...(alternativeNames ? { subjectAltName: alternativeNames } : {}) },
  });
  trustpoint.localCert = cert;
  trustpoint.localKey = privateKey;
  host.install(trustpoint);
  return '\nRouter Self Signed Certificate successfully created';
}

export function importRouterCertificate(host: TrustpointEnrollmentHost, name: string, text: string): string {
  return installSignedCertificate(host, name, text) ?? '% Router Certificate successfully imported';
}

export function installSignedCertificate(host: TrustpointEnrollmentHost, name: string, text: string): string | null {
  const trustpoint = host.security().pkiTrustpoints.get(name);
  if (!trustpoint) return `% Trustpoint ${name} not configured`;
  if (!trustpoint.caCert) return `% Trustpoint ${name} is not authenticated — run 'crypto pki authenticate ${name}' first`;
  const waiting = pending.get(trustpoint);
  if (!waiting) return `% No certificate request is pending for trustpoint ${name}: run 'crypto pki enroll ${name}' first`;
  const certificate = pemToCert(text);
  if (!certificate) return '% Error: the pasted text is not a PEM certificate';
  if (certificate.publicKey.material !== waiting.publicKey.material) return '% Error: the certificate does not carry the public key of the pending request';
  if (certificate.issuer !== trustpoint.caCert.subject
    || !PkiKeyPair.verify(trustpoint.caCert.publicKey, tbsPayload(certificate), certificate.signature, certificate.signatureAlgorithm)) {
    return '% Error: the certificate is not signed by the authenticated CA';
  }
  pending.delete(trustpoint);
  trustpoint.localCert = certificate;
  trustpoint.localKey = waiting.key;
  host.install(trustpoint);
  return null;
}

export async function enrollTrustpoint(host: TrustpointEnrollmentHost, name: string): Promise<string> {
  const problem = enrollmentProblem(host, name);
  if (problem !== null) return problem;
  const trustpoint = host.security().pkiTrustpoints.get(name)!;
  if (trustpoint.source === 'selfsigned') return issueSelfSigned(host, trustpoint, {});
  const lines = ['% Start certificate enrollment ..', ...announcements(host, trustpoint)];
  if (trustpoint.source === 'terminal') return [...lines, requestText(host, trustpoint, {})].join('\n');
  return [...lines, await submitEnrollment(host, trustpoint, {})].join('\n');
}

export type EnrollmentOutcome =
  | { readonly kind: 'granted' | 'pending' | 'rejected' | 'unreadable' }
  | { readonly kind: 'unreachable'; readonly error: string };

export async function exchangeEnrollment(host: TrustpointEnrollmentHost, trustpoint: PkiTrustpoint, answers: EnrollmentAnswers): Promise<EnrollmentOutcome> {
  const { name } = trustpoint;
  const endpoint = endpointOf(trustpoint)!;
  const client = host.client();
  const waiting = pending.get(trustpoint);
  let reply;
  let key: EnrollmentKey;
  if (waiting && waiting.transaction !== null) {
    key = { privateKey: waiting.key, publicKey: waiting.publicKey };
    reply = await client.poll(endpoint, waiting.transaction);
  } else {
    key = enrollmentKeyFor(host, trustpoint);
    reply = await client.submit(endpoint, buildRequest(host, trustpoint, key, answers));
  }
  if (!reply.ok) return { kind: 'unreachable', error: reply.error ?? 'no answer' };
  if (reply.status === 'PENDING') {
    if (reply.transaction !== null) pending.set(trustpoint, { transaction: reply.transaction, key: key.privateKey, publicKey: key.publicKey });
    return { kind: 'pending' };
  }
  if (reply.status !== 'SUCCESS') {
    pending.delete(trustpoint);
    return { kind: 'rejected' };
  }
  const certificate = pemToCert(reply.body);
  if (!certificate) return { kind: 'unreadable' };
  pending.delete(trustpoint);
  trustpoint.localCert = certificate;
  trustpoint.localKey = key.privateKey;
  host.install(trustpoint);
  if (usesCrl(trustpoint)) await requestCrl(host, name);
  return { kind: 'granted' };
}

export async function submitEnrollment(host: TrustpointEnrollmentHost, trustpoint: PkiTrustpoint, answers: EnrollmentAnswers): Promise<string> {
  const { name } = trustpoint;
  const outcome = await exchangeEnrollment(host, trustpoint, answers);
  const sent = `% Certificate request sent to Certificate Authority\n% The 'show crypto pki certificate verbose ${name}' commandwill show the fingerprint.`;
  if (outcome.kind === 'unreachable') return `% Failed to reach the Certificate Authority: ${outcome.error}`;
  if (outcome.kind === 'pending') return `${sent}\n% The certificate request is pending, re-enter "crypto pki enroll ${name}" to collect it.`;
  if (outcome.kind === 'rejected') return '% Certificate request rejected by the Certificate Authority';
  if (outcome.kind === 'unreadable') return '% Certificate received from the Certificate Authority could not be read';
  return `${sent}\n% The certificate has been granted by CA!\n% Router Certificate successfully imported`;
}

export async function requestCrl(host: TrustpointEnrollmentHost, name: string): Promise<string> {
  const trustpoint = host.security().pkiTrustpoints.get(name);
  if (!trustpoint) return `% Trustpoint ${name} not configured`;
  if (!trustpoint.caCert) return `% Trustpoint ${name} is not authenticated — run 'crypto pki authenticate ${name}' first`;
  const endpoint = endpointOf(trustpoint);
  if (!endpoint) return (await host.downloadCrl(trustpoint)) ? '' : '% Error in receiving the CRL from the Certificate Authority';
  const reply = await host.client().getCrl(endpoint);
  if (!reply.ok || reply.status !== 'SUCCESS') return `% Error in receiving the CRL from the Certificate Authority${reply.error ? ` (${reply.error})` : ''}`;
  const crl = pemToCrl(reply.body);
  if (!crl || !crl.isValidSignature(trustpoint.caCert.publicKey)) return '% The CRL received is not signed by the Certificate Authority';
  trustpoint.crl = crl;
  trustpoint.crlOrigin = undefined;
  host.install(trustpoint);
  const previous = crlTimers.get(trustpoint);
  if (previous !== undefined) host.cancel(previous);
  crlTimers.set(trustpoint, host.after(Math.max(1000, crl.nextUpdate - host.now()), () => { void requestCrl(host, name); }));
  return '';
}

export function clearCrls(host: TrustpointEnrollmentHost): void {
  for (const trustpoint of host.security().pkiTrustpoints.values()) {
    trustpoint.crl = undefined;
    trustpoint.crlOrigin = undefined;
    const timer = crlTimers.get(trustpoint);
    if (timer !== undefined) host.cancel(timer);
    crlTimers.delete(trustpoint);
    host.install(trustpoint);
  }
}

export function renderCrls(host: TrustpointEnrollmentHost): string {
  const out: string[] = [];
  for (const trustpoint of host.security().pkiTrustpoints.values()) {
    const crl = trustpoint.crl;
    if (!crl) continue;
    out.push('CRL Issuer Name:', `    ${crl.issuer}`, `LastUpdate: ${iosDate(crl.thisUpdate)}`, `NextUpdate: ${iosDate(crl.nextUpdate)}`,
      'Retrieved from CRL Distribution Point:', trustpoint.crlOrigin === undefined ? '** CDP Not Published - Retrieved via SCEP' : `    ${trustpoint.crlOrigin}`);
  }
  return out.join('\n');
}

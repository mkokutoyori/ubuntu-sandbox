import { simulationNowMs } from '@/network/core/SystemClock';

import { IPAddress, IPv6Address } from '@/network/core/types';
import type { X509Certificate } from './X509Certificate';
import { rejectedForEveryUse } from './CertificateTrust';
import type { CertificateRevocationList } from './CertificateRevocationList';
import type { IOcspResponder } from './OcspResponder';
import { reasonForError } from './x509VerifyErrors';
import { factsOf } from './validation/CertificateFacts';
import { PathValidation, type PathCallback, type PathParameters, type PathResult } from './validation/PathValidation';
import type { PurposeName } from './validation/purposes';
import { VERIFY_ERROR, type VerifyErrorCode } from './validation/verificationErrors';
import { verifyOcspStaple, type OcspResponseMessage, type OcspStapleVerdict } from './OcspWire';

export type VerificationReason =
  | 'unknown' | 'expired' | 'revoked' | 'not-yet-valid' | 'bad-signature' | 'crl-stale' | 'crl-untrusted'
  | 'hostname-mismatch' | 'not-a-ca' | 'path-length' | 'chain-too-long' | 'key-usage' | 'purpose' | 'weak-key' | 'weak-ca-key' | 'weak-digest'
  | 'permitted-subtree' | 'excluded-subtree' | 'name-syntax' | 'critical-extension' | 'rejected';

export type CertificatePurpose = 'serverAuth' | 'clientAuth';

export interface VerificationOk { readonly ok: true; readonly reason?: undefined }
export interface VerificationFailure { readonly ok: false; readonly reason: VerificationReason }
export type VerificationResult = VerificationOk | VerificationFailure;

export interface VerificationDiagnosis {
  readonly reason: VerificationReason | null;
  readonly depth: number;
  readonly chain: readonly X509Certificate[];
}

interface LocatedFailure extends VerificationFailure { readonly depth: number }

const failedAt = (depth: number, reason: VerificationReason): LocatedFailure => ({ ok: false, reason, depth });

export type RevocationCheckMode = 'none' | 'crl' | 'crl-strict' | 'ocsp';

export interface CertificateVerifierOptions {
  readonly trustAnchors: readonly X509Certificate[];
  readonly crls?: readonly CertificateRevocationList[];
  readonly crlSource?: (cert: X509Certificate) => CertificateRevocationList | null;
  readonly revocationCheck?: RevocationCheckMode;
  readonly clock?: () => number;
  readonly ocspResponder?: IOcspResponder;
  readonly securityLevel?: number;
  readonly maxDepth?: number;
  readonly revocationScope?: 'leaf' | 'chain';
  readonly missingCrlOk?: boolean;
  readonly allowStaleCrl?: boolean;
  readonly crlMode?: 'crl' | 'crl-strict';
  readonly ocspScope?: 'leaf' | 'chain';
  readonly missingOcspOk?: boolean;
  readonly partialChain?: boolean;
  readonly unconstrainedAnchors?: boolean;
  readonly outOfDateLeafOk?: boolean;
}

export class CertificateVerifier {
  private readonly trustAnchors: readonly X509Certificate[];
  private readonly crls: readonly CertificateRevocationList[];
  private readonly crlSource?: (cert: X509Certificate) => CertificateRevocationList | null;
  private readonly revocationCheck: RevocationCheckMode;
  private readonly clock: () => number;
  private readonly ocspResponder?: IOcspResponder;
  private readonly securityLevel: number;
  private readonly maxDepth: number | undefined;
  private readonly revocationScope: 'leaf' | 'chain';
  private readonly missingCrlOk: boolean;
  private readonly allowStaleCrl: boolean;
  private readonly crlMode: 'crl' | 'crl-strict';
  private readonly ocspScope: 'leaf' | 'chain';
  private readonly missingOcspOk: boolean;
  private readonly partialChain: boolean | undefined;
  private readonly unconstrainedAnchors: boolean;
  private readonly outOfDateLeafOk: boolean;

  anchorSubjects(): readonly string[] {
    return this.trustAnchors.map((anchor) => anchor.subject);
  }

  constructor(opts: CertificateVerifierOptions) {
    this.trustAnchors = opts.trustAnchors;
    this.crls = opts.crls ?? [];
    this.crlSource = opts.crlSource;
    this.revocationCheck = opts.revocationCheck ?? 'none';
    this.clock = opts.clock ?? simulationNowMs;
    this.ocspResponder = opts.ocspResponder;
    this.securityLevel = opts.securityLevel ?? 0;
    this.maxDepth = opts.maxDepth;
    this.revocationScope = opts.revocationScope ?? 'chain';
    this.missingCrlOk = opts.missingCrlOk ?? false;
    this.allowStaleCrl = opts.allowStaleCrl ?? false;
    this.crlMode = opts.crlMode ?? (this.revocationCheck === 'crl-strict' ? 'crl-strict' : 'crl');
    this.ocspScope = opts.ocspScope ?? 'leaf';
    this.missingOcspOk = opts.missingOcspOk ?? false;
    this.partialChain = opts.partialChain;
    this.unconstrainedAnchors = opts.unconstrainedAnchors ?? false;
    this.outOfDateLeafOk = opts.outOfDateLeafOk ?? false;
  }

  verify(
    cert: X509Certificate, expectedHostname?: string,
    intermediates: readonly X509Certificate[] = [], purpose?: CertificatePurpose, securityLevel?: number,
  ): VerificationResult {
    const { reason } = this.diagnose(cert, expectedHostname, intermediates, purpose, securityLevel);
    return reason === null ? { ok: true } : { ok: false, reason };
  }

  diagnose(
    cert: X509Certificate, expectedHostname?: string,
    intermediates: readonly X509Certificate[] = [], purpose?: CertificatePurpose, securityLevel?: number,
  ): VerificationDiagnosis {
    const now = this.clock();
    let failure: LocatedFailure | null = null;
    const path = this.path(cert, intermediates, {
      now, securityLevel: securityLevel ?? this.securityLevel, ...(purpose === undefined ? {} : { purpose: PURPOSE_NAMES[purpose] }),
      ...(this.checksLists() ? { revocation: this.revocationScope } : {}),
    }, ({ kind, error, depth, certificate }) => {
      const lateLeaf = this.outOfDateLeafOk && depth === 0 && (error === VERIFY_ERROR.CERT_HAS_EXPIRED || error === VERIFY_ERROR.CERT_NOT_YET_VALID);
      if (kind !== 'failure' || lateLeaf || this.tolerates(error, certificate)) return true;
      failure ??= failedAt(depth, reasonForError(error));
      return false;
    });
    const { chain } = path;
    failure ??= this.trustAnchors.some((anchor) => rejectedForEveryUse(anchor) && sameCertificate(anchor, cert)) ? failedAt(0, 'rejected') : null;
    failure ??= path.accepted ? null : failedAt(path.depth, reasonForError(path.error));
    failure ??= expectedHostname && !certificateMatchesHostname(cert, expectedHostname) ? failedAt(0, 'hostname-mismatch') : null;
    failure ??= this.revocationCheck === 'ocsp' ? this.responderFailure(chain, now) : null;
    return { reason: failure?.reason ?? null, depth: failure?.depth ?? 0, chain };
  }

  private path(
    cert: X509Certificate, untrusted: readonly X509Certificate[], parameters: PathParameters, callback: PathCallback,
  ): PathResult {
    const { crlSource, trustAnchors } = this;
    const store = this.partialChain === undefined && !isSelfSigned(cert) ? trustAnchors.filter((anchor) => !sameCertificate(anchor, cert)) : trustAnchors;
    return new PathValidation(cert, {
      store, untrusted, lists: this.crls,
      ...(crlSource === undefined ? {} : { storedLists: (member: X509Certificate) => [crlSource(member)].filter((list) => list !== null) }),
    }, {
      ...parameters, partialChain: this.partialChain !== false, ...(this.maxDepth === undefined ? {} : { depth: this.maxDepth }),
    }, callback).validate();
  }

  private checksLists(): boolean {
    return this.revocationCheck !== 'none' && (this.revocationCheck !== 'ocsp' || this.crls.length > 0);
  }

  private tolerates(error: VerifyErrorCode, certificate: X509Certificate | null): boolean {
    if (error === VERIFY_ERROR.INVALID_CA) {
      return this.unconstrainedAnchors && certificate !== null && certificate.extensions.basicConstraints === undefined
        && this.trustAnchors.some((anchor) => sameCertificate(anchor, certificate));
    }
    if (error === VERIFY_ERROR.UNABLE_TO_GET_CRL) return this.crlMode !== 'crl-strict' || this.missingCrlOk;
    return (error === VERIFY_ERROR.CRL_HAS_EXPIRED || error === VERIFY_ERROR.CRL_NOT_YET_VALID) && (this.crlMode !== 'crl-strict' || this.allowStaleCrl);
  }

  private responderFailure(chain: readonly X509Certificate[], now: number): LocatedFailure | null {
    if (!this.ocspResponder) return failedAt(0, 'crl-stale');
    const asked = this.ocspScope === 'leaf' ? 1 : Math.max(1, chain.length - 1);
    for (let depth = 0; depth < asked; depth++) {
      const { status } = this.ocspResponder.check(chain[depth], now, chain[depth + 1] ?? chain[depth]);
      if (status === 'revoked') return failedAt(depth, 'revoked');
      if (status === 'unknown' && !this.missingOcspOk) return failedAt(depth, 'unknown');
    }
    return null;
  }

  checkOcspStaple(
    cert: X509Certificate, intermediates: readonly X509Certificate[], staple: OcspResponseMessage,
  ): OcspStapleVerdict | { ok: false; reason: 'unknown-issuer' } {
    const now = this.clock();
    let built = true;
    const { chain } = this.path(cert, intermediates, { now: null }, ({ kind }) => {
      if (kind === 'failure') built = false;
      return built;
    });
    return built ? verifyOcspStaple(staple, cert, chain[1] ?? chain[0], now) : { ok: false, reason: 'unknown-issuer' };
  }
}

const PURPOSE_NAMES: Readonly<Record<CertificatePurpose, PurposeName>> = { serverAuth: 'sslserver', clientAuth: 'sslclient' };

export function validityProblem(cert: X509Certificate, nowMs: number): 'not-yet-valid' | 'expired' | null {
  if (nowMs < cert.notBefore) return 'not-yet-valid';
  return nowMs > cert.notAfter ? 'expired' : null;
}

const sameCertificate = (a: X509Certificate, b: X509Certificate): boolean => factsOf(a).identity === factsOf(b).identity;

const isSelfSigned = (cert: X509Certificate): boolean => factsOf(cert).selfSigned;

interface PresentedIdentity {
  readonly type: 'dns' | 'ip';
  readonly value: string;
}

function presentedIdentities(cert: X509Certificate): PresentedIdentity[] {
  const identities: PresentedIdentity[] = [];
  for (const raw of cert.extensions?.subjectAltName ?? []) {
    const typed = /^\s*(DNS|IP|URI|email|dirName|RID|otherName|GN)\s*:\s*(.*?)\s*$/i.exec(raw);
    if (typed) {
      const kind = typed[1].toLowerCase();
      if (kind === 'dns') identities.push({ type: 'dns', value: typed[2] });
      else if (kind === 'ip') identities.push({ type: 'ip', value: typed[2] });
      continue;
    }
    const bare = raw.trim();
    identities.push({ type: IPAddress.tryParse(bare) || IPv6Address.tryParse(bare) ? 'ip' : 'dns', value: bare });
  }
  return identities;
}

function normalizedAddress(text: string): string | null {
  const v4 = IPAddress.tryParse(text);
  if (v4) return v4.toString();
  const v6 = IPv6Address.tryParse(text);
  return v6 ? v6.toString() : null;
}

function dnsIdentityMatches(presented: string, reference: string): boolean {
  const name = presented.toLowerCase().replace(/\.$/, '');
  if (!name.includes('*')) return name === reference;
  const labels = name.split('.');
  if (labels[0] !== '*' || labels.slice(1).some((label) => label.includes('*'))) return false;
  if (labels.length < 3) return false;
  const suffix = labels.slice(1).join('.');
  const referenceLabels = reference.split('.');
  return referenceLabels.length === labels.length && referenceLabels.slice(1).join('.') === suffix
    && referenceLabels[0].length > 0;
}

export function certificateMatchesHostname(cert: X509Certificate, hostname: string): boolean {
  const identities = presentedIdentities(cert);
  const address = normalizedAddress(hostname.replace(/^\[|\]$/g, ''));
  if (address !== null) {
    if (identities.length === 0) {
      const cn = /CN\s*=\s*([^,]+)/.exec(cert.subject);
      return cn !== null && normalizedAddress(cn[1].trim()) === address;
    }
    return identities.some((id) => id.type === 'ip' && normalizedAddress(id.value) === address);
  }
  const reference = hostname.toLowerCase().replace(/\.$/, '');
  const dnsIdentities = identities.filter((id) => id.type === 'dns').map((id) => id.value);
  if (dnsIdentities.length === 0) {
    const cn = /CN\s*=\s*([^,]+)/.exec(cert.subject);
    if (cn) dnsIdentities.push(cn[1].trim());
  }
  return dnsIdentities.some((presented) => dnsIdentityMatches(presented, reference));
}

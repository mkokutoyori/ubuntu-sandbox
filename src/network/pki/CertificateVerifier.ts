import { simulationNowMs } from '@/network/core/SystemClock';

import { IPAddress, IPv6Address } from '@/network/core/types';
import { splitDistinguishedName } from './der/DistinguishedName';
import { PkiKeyPair } from './PkiKeyPair';
import { keyPermitted, signaturePermitted } from '@/network/tls/legacy/securityPolicy';
import type { X509Certificate } from './X509Certificate';
import { tbsPayload } from './X509Certificate';
import type { CertificateRevocationList } from './CertificateRevocationList';
import type { IOcspResponder } from './OcspResponder';
import { verifyOcspStaple, type OcspResponseMessage, type OcspStapleVerdict } from './OcspWire';

export type VerificationReason =
  | 'unknown' | 'expired' | 'revoked' | 'not-yet-valid' | 'bad-signature' | 'crl-stale' | 'crl-untrusted'
  | 'hostname-mismatch' | 'not-a-ca' | 'path-length' | 'chain-too-long' | 'key-usage' | 'purpose' | 'weak-key' | 'weak-ca-key' | 'weak-digest';

export type CertificatePurpose = 'serverAuth' | 'clientAuth';

const MAX_CHAIN_DEPTH = 10;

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
    const path = this.buildPath(cert, intermediates);
    if (path.ok === false) return { reason: path.reason, depth: path.depth, chain: [cert, ...path.intermediates] };
    const chain = anchorIsLeaf(cert, path.anchor) ? [cert] : [cert, ...path.intermediates, path.anchor];
    const failure = this.pathFailure(cert, path, expectedHostname, purpose, securityLevel ?? this.securityLevel);
    return { reason: failure?.reason ?? null, depth: failure?.depth ?? 0, chain };
  }

  private pathFailure(
    cert: X509Certificate, path: BuiltPath, expectedHostname: string | undefined, purpose: CertificatePurpose | undefined, level: number,
  ): LocatedFailure | null {
    const now = this.clock();
    const issuer = path.anchor;
    const selfAnchored = anchorIsLeaf(cert, issuer);
    const signed = selfAnchored ? [] : [cert, ...path.intermediates];
    const weakDigest = signed.findIndex((member) => !signaturePermitted(level, member.signatureAlgorithm));
    const failure = this.checkPath(cert, path.intermediates, purpose, level)
      ?? (weakDigest < 0 ? null : failedAt(weakDigest, 'weak-digest'))
      ?? (selfAnchored || keyPermitted(level, issuer.publicKey) ? null : failedAt(path.intermediates.length + 1, 'weak-ca-key'));
    if (failure) return failure;
    const members = selfAnchored ? [cert] : [cert, ...path.intermediates, issuer];
    for (let depth = members.length - 1; depth >= 0; depth--) {
      if (now < members[depth].notBefore) return failedAt(depth, 'not-yet-valid');
      if (now > members[depth].notAfter) return failedAt(depth, 'expired');
    }
    if (expectedHostname && !certificateMatchesHostname(cert, expectedHostname)) return failedAt(0, 'hostname-mismatch');
    if (this.revocationCheck === 'ocsp') {
      if (!this.ocspResponder) return failedAt(0, 'crl-stale');
      const asked = this.ocspScope === 'leaf' || selfAnchored ? [cert] : [cert, ...path.intermediates];
      const askedIssuers = [...path.intermediates, issuer];
      for (const [position, member] of asked.entries()) {
        const resp = this.ocspResponder.check(member, now, askedIssuers[position]);
        if (resp.status === 'revoked') return failedAt(position, 'revoked');
        if (resp.status === 'unknown' && !this.missingOcspOk) return failedAt(position, 'unknown');
      }
    }
    if (this.revocationCheck !== 'none' && (this.revocationCheck !== 'ocsp' || this.crls.length > 0)) {
      const issuers = selfAnchored ? [issuer] : [...path.intermediates, issuer, issuer];
      const checked = this.revocationScope === 'leaf' ? 1 : members.length;
      for (let depth = 0; depth < checked; depth++) {
        const revocation = this.crlFailure(members[depth], issuers[depth], now);
        if (revocation) return { ...revocation, depth };
      }
    }
    return null;
  }

  private crlFailure(cert: X509Certificate, issuer: X509Certificate, now: number): VerificationFailure | null {
    const held = this.crls.find((candidate) => candidate.issuer === cert.issuer);
    const crl = held?.isFresh(now) ? held : this.crlSource?.(cert) ?? held;
    if (!crl) return this.crlMode === 'crl-strict' && !this.missingCrlOk ? { ok: false, reason: 'crl-stale' } : null;
    if (!crl.isValidSignature(issuer.publicKey)) return { ok: false, reason: 'crl-untrusted' };
    if (!crl.isFresh(now) && this.crlMode === 'crl-strict' && !this.allowStaleCrl) return { ok: false, reason: 'crl-stale' };
    return crl.contains(cert.serialNumber) ? { ok: false, reason: 'revoked' } : null;
  }

  checkOcspStaple(
    cert: X509Certificate, intermediates: readonly X509Certificate[], staple: OcspResponseMessage,
  ): OcspStapleVerdict | { ok: false; reason: 'unknown-issuer' } {
    const path = this.buildPath(cert, intermediates);
    if (path.ok === false) return { ok: false, reason: 'unknown-issuer' };
    const issuer = path.intermediates[0] ?? path.anchor;
    return verifyOcspStaple(staple, cert, issuer, this.clock());
  }

  private buildPath(cert: X509Certificate, intermediates: readonly X509Certificate[]): PathResult {
    const used: X509Certificate[] = [];
    const refuse = (reason: VerificationReason): BrokenPath => ({ ...failedAt(used.length, reason), intermediates: used });
    let current = cert;
    for (let depth = 0; depth <= MAX_CHAIN_DEPTH; depth++) {
      if (this.partialChain === true && this.trustAnchors.some((a) => sameCertificate(a, current))) {
        return { ok: true, anchor: used.pop() ?? cert, intermediates: used };
      }
      const anchor = this.trustAnchors.find((a) => a.subject === current.issuer);
      if (anchor && !(this.partialChain === false && !isSelfIssued(anchor))) {
        if (!PkiKeyPair.verify(anchor.publicKey, tbsPayload(current), current.signature, current.signatureAlgorithm)) return refuse('bad-signature');
        const chainLength = anchorIsLeaf(cert, anchor) ? 1 : used.length + 2;
        if (this.maxDepth !== undefined && chainLength > this.maxDepth + 1) return refuse('chain-too-long');
        return { ok: true, anchor, intermediates: used };
      }
      const next = [...(anchor ? [anchor] : []), ...intermediates].find((candidate) => candidate.subject === current.issuer
        && !used.includes(candidate) && !sameCertificate(candidate, current)
        && PkiKeyPair.verify(candidate.publicKey, tbsPayload(current), current.signature, current.signatureAlgorithm));
      if (!next) {
        const forged = intermediates.some((candidate) => candidate.subject === current.issuer && !sameCertificate(candidate, current) && !used.includes(candidate));
        return refuse(forged ? 'bad-signature' : 'unknown');
      }
      if (this.maxDepth !== undefined && used.length + 3 > this.maxDepth + 1) return refuse('chain-too-long');
      used.push(next);
      current = next;
    }
    return refuse('path-length');
  }

  private checkPath(
    leaf: X509Certificate, intermediates: readonly X509Certificate[], purpose: CertificatePurpose | undefined, level: number,
  ): LocatedFailure | null {
    for (let index = 0; index < intermediates.length; index++) {
      const ca = intermediates[index];
      const refuse = (reason: VerificationReason): LocatedFailure => failedAt(index + 1, reason);
      const constraints = ca.extensions?.basicConstraints;
      if (!constraints || constraints.cA !== true) return refuse('not-a-ca');
      const usage = ca.extensions?.keyUsage;
      if (usage && !usage.includes('keyCertSign')) return refuse('key-usage');
      const below = intermediates.slice(0, index).filter((c) => c.subject !== c.issuer).length;
      if (constraints.pathLenConstraint !== undefined && below > constraints.pathLenConstraint) return refuse('path-length');
      if (!keyPermitted(level, ca.publicKey)) return refuse('weak-ca-key');
    }
    if (purpose) {
      const eku = leaf.extensions?.extKeyUsage;
      if (eku && eku.length > 0 && !eku.includes(purpose) && !eku.includes('anyExtendedKeyUsage')) return failedAt(0, 'purpose');
    }
    return keyPermitted(level, leaf.publicKey) ? null : failedAt(0, 'weak-key');
  }
}

const isSelfIssued = (cert: X509Certificate): boolean => cert.subject === cert.issuer;

const sameCertificate = (a: X509Certificate, b: X509Certificate): boolean =>
  a.signature === b.signature && a.serialNumber === b.serialNumber && a.subject === b.subject;

function anchorIsLeaf(cert: X509Certificate, anchor: X509Certificate): boolean {
  return cert.subject === anchor.subject && cert.publicKey.material === anchor.publicKey.material;
}

interface BuiltPath { readonly ok: true; readonly anchor: X509Certificate; readonly intermediates: readonly X509Certificate[] }

interface BrokenPath extends LocatedFailure { readonly intermediates: readonly X509Certificate[] }

type PathResult = BuiltPath | BrokenPath;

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

function sameMailbox(presented: string, reference: string): boolean {
  const [left, right] = [presented, reference].map((address) => {
    const at = address.lastIndexOf('@');
    return at < 0 ? address : `${address.slice(0, at)}${address.slice(at).toLowerCase()}`;
  });
  return left === right;
}

export function certificateMatchesEmail(cert: X509Certificate, address: string): boolean {
  const presented = (cert.extensions?.subjectAltName ?? []).filter((name) => name.startsWith('email:')).map((name) => name.slice('email:'.length));
  const candidates = presented.length > 0 ? presented
    : splitDistinguishedName(cert.subject).filter(({ type }) => type === 'emailAddress').map(({ value }) => value);
  return candidates.some((candidate) => sameMailbox(candidate, address));
}

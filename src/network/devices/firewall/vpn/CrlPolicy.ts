import { fetchPublishedCrl, type CrlWireDeps } from '../../../http/crl/CrlHttpClient';
import type { CertificateRevocationList } from '../../../pki/CertificateRevocationList';
import { pemToCrl } from '../../../pki/pem';
import type { X509Certificate } from '../../../pki/X509Certificate';

export type CrlVerificationAction = 'ignore' | 'revoke';

export interface CrlSource {
  readonly name: string;
  readonly pem: string;
  readonly httpUrl: string;
  readonly updateIntervalSeconds: number;
}

export interface CrlVerification {
  readonly expiry: CrlVerificationAction;
  readonly leafAbsence: CrlVerificationAction;
  readonly chainAbsence: CrlVerificationAction;
}

export interface CrlPolicyDeps extends CrlWireDeps {
  now(): number;
}

export interface CrlVerdict {
  readonly checked: boolean;
  readonly refusal: string | null;
}

interface HeldCrl {
  readonly source: CrlSource;
  crl: CertificateRevocationList | null;
  readAtMs: number;
}

const TOLERANT: CrlVerification = { expiry: 'ignore', leafAbsence: 'ignore', chainAbsence: 'ignore' };

export class CrlPolicyStore {
  private readonly held = new Map<string, HeldCrl>();
  private verification: CrlVerification = TOLERANT;

  setSource(source: CrlSource): void {
    const before = this.held.get(source.name);
    const keeps = before !== undefined && before.source.httpUrl === source.httpUrl && before.source.pem === source.pem;
    this.held.set(source.name, {
      source, crl: keeps ? before.crl : pemToCrl(source.pem), readAtMs: keeps ? before.readAtMs : Number.NEGATIVE_INFINITY,
    });
  }

  removeSource(name: string): void { this.held.delete(name); }
  setVerification(verification: CrlVerification): void { this.verification = verification; }
  source(name: string): CrlSource | undefined { return this.held.get(name)?.source; }

  update(name: string, deps: CrlPolicyDeps): boolean {
    const entry = this.held.get(name);
    return entry !== undefined && this.download(entry, deps);
  }

  verdictFor(certificate: X509Certificate, issuer: X509Certificate | undefined, deps: CrlPolicyDeps): CrlVerdict {
    if (issuer === undefined) return { checked: false, refusal: null };
    for (const entry of this.held.values()) if (this.isDue(entry, deps.now())) this.download(entry, deps);
    const issued = this.listOf(issuer);
    if (issued === null) return { checked: false, refusal: this.verification.leafAbsence === 'revoke' ? 'CRL absent' : null };
    if (this.verification.expiry === 'revoke' && !issued.isFresh(deps.now())) return { checked: true, refusal: 'CRL stale' };
    if (issued.contains(certificate.serialNumber)) return { checked: true, refusal: 'Certificate revoked' };
    const authorityIsRoot = issuer.subject === issuer.issuer;
    const chainIsCovered = authorityIsRoot || [...this.held.values()].some((entry) => entry.crl?.issuer === issuer.issuer);
    return { checked: true, refusal: !chainIsCovered && this.verification.chainAbsence === 'revoke' ? 'CRL absent' : null };
  }

  private listOf(issuer: X509Certificate): CertificateRevocationList | null {
    for (const { crl } of this.held.values()) {
      if (crl !== null && crl.issuer === issuer.subject && crl.isValidSignature(issuer.publicKey)) return crl;
    }
    return null;
  }

  private isDue(entry: HeldCrl, now: number): boolean {
    if (entry.source.httpUrl === '') return false;
    if (entry.crl === null || !entry.crl.isFresh(now)) return true;
    const interval = entry.source.updateIntervalSeconds * 1000;
    return interval > 0 && now - entry.readAtMs >= interval;
  }

  private download(entry: HeldCrl, deps: CrlPolicyDeps): boolean {
    if (entry.source.httpUrl === '') return false;
    const crl = fetchPublishedCrl(deps, entry.source.httpUrl);
    if (crl === null) return false;
    entry.crl = crl;
    entry.readAtMs = deps.now();
    return true;
  }
}

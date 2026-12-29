import { PkiKeyPair, signatureAlgorithmOf, type PkiKeyAlgorithm, type PkiPrivateKey, type PkiPublicKey, type PkiSignatureAlgorithm } from './PkiKeyPair';
import type { CertificateRequest } from './pem';
import { verifyCertificateRequest } from './CertificateSigningRequest';
import { type X509Certificate, type X509CertificateFields, signCertificate } from './X509Certificate';
import { CertificateRevocationList, type RevokedEntry } from './CertificateRevocationList';

export interface IssueOptions {
  readonly subject: string;
  readonly notBefore: number;
  readonly notAfter: number;
  readonly subjectAltNames?: readonly string[];
  readonly signatureAlgorithm?: PkiSignatureAlgorithm;
  readonly crlDistributionPoints?: readonly string[];
  readonly serialNumber?: string;
  /** RFC 5280 §4.2.1.12 Extended Key Usage — e.g. `['serverAuth']` from an AD CS certificate template. */
  readonly extKeyUsage?: readonly string[];
  readonly keyBits?: number;
}

export interface SubordinateOptions {
  readonly subject: string;
  readonly notBefore: number;
  readonly notAfter: number;
  readonly pathLenConstraint?: number;
  readonly keyBits?: number;
}

export interface IssuedCertificate {
  readonly cert: X509Certificate;
  readonly privateKey: PkiPrivateKey;
}

export interface CertificateAuthorityOptions {
  readonly now: number;
  readonly validityMs?: number;
  readonly algorithm?: PkiKeyAlgorithm;
  readonly keyBits?: number;
  readonly keys?: PkiKeyPair;
}

let serialCounter = 0x1000;
export function reserveCaSerial(serial: string): void {
  const value = Number.parseInt(serial, 16);
  if (Number.isSafeInteger(value) && value > serialCounter) serialCounter = value;
}

function nextSerial(): string {
  serialCounter += 1;
  const hex = serialCounter.toString(16);
  return hex.padStart(16, '0');
}

export class CertificateAuthority {
  readonly rootCertificate: X509Certificate;
  private readonly rootKey: PkiPrivateKey;

  get signingKey(): PkiPrivateKey { return this.rootKey; }
  private readonly revoked = new Map<string, RevokedEntry>();
  private crlNumber = 0;

  private constructor(root: X509Certificate, rootKey: PkiPrivateKey) {
    this.rootCertificate = root;
    this.rootKey = rootKey;
  }

  static generate(subject: string, opts: CertificateAuthorityOptions): CertificateAuthority {
    const keys = opts.keys ?? PkiKeyPair.generate(opts.algorithm ?? 'rsa', opts.keyBits);
    const fields: X509CertificateFields = {
      version: 3,
      serialNumber: nextSerial(),
      subject,
      issuer: subject,
      notBefore: opts.now,
      notAfter: opts.now + (opts.validityMs ?? 10 * 365 * 24 * 3600 * 1000),
      publicKey: keys.publicKey,
      signatureAlgorithm: signatureAlgorithmOf(keys.privateKey.algorithm),
      extensions: Object.freeze({
        basicConstraints: Object.freeze({ cA: true }),
        keyUsage: Object.freeze(['keyCertSign', 'cRLSign'] as const),
      }),
    };
    const root = signCertificate(fields, keys.privateKey);
    return new CertificateAuthority(root, keys.privateKey);
  }

  /**
   * Adopte une AC deja emise — son certificat et sa cle privee — pour
   * qu'elle SIGNE par le meme chemin que celle qu'on vient de generer.
   * Sans cela une AC rangee dans un magasin ne pourrait signer qu'en
   * recopiant `issueCertificate`, c'est-a-dire une seconde emission.
   */
  static fromKeyPair(cert: X509Certificate, privateKey: PkiPrivateKey): CertificateAuthority {
    return new CertificateAuthority(cert, privateKey);
  }

  issueCertificate(opts: IssueOptions): IssuedCertificate {
    if (opts.notAfter <= opts.notBefore) {
      throw new Error(`notAfter (${opts.notAfter}) must be > notBefore (${opts.notBefore})`);
    }
    const keys = PkiKeyPair.generate(this.rootCertificate.publicKey.algorithm, opts.keyBits);
    return { cert: this.signEndEntity(opts, keys.publicKey), privateKey: keys.privateKey };
  }

  signRequest(request: CertificateRequest, opts: Omit<IssueOptions, 'subject'>): X509Certificate | null {
    if (opts.notAfter <= opts.notBefore) {
      throw new Error(`notAfter (${opts.notAfter}) must be > notBefore (${opts.notBefore})`);
    }
    if (!verifyCertificateRequest(request)) return null;
    const requestedNames = request.extensions?.subjectAltName;
    return this.signEndEntity(
      { ...opts, subject: request.subject, subjectAltNames: opts.subjectAltNames ?? requestedNames },
      request.publicKey,
    );
  }

  private signEndEntity(opts: IssueOptions, publicKey: PkiPublicKey): X509Certificate {
    const fields: X509CertificateFields = {
      version: 3,
      serialNumber: opts.serialNumber ?? nextSerial(),
      subject: opts.subject,
      issuer: this.rootCertificate.subject,
      notBefore: opts.notBefore,
      notAfter: opts.notAfter,
      publicKey,
      signatureAlgorithm: this.rootCertificate.signatureAlgorithm,
      extensions: Object.freeze({
        basicConstraints: Object.freeze({ cA: false }),
        keyUsage: Object.freeze(['digitalSignature', 'keyEncipherment'] as const),
        extKeyUsage: opts.extKeyUsage ? Object.freeze([...opts.extKeyUsage]) : undefined,
        subjectAltName: opts.subjectAltNames ? Object.freeze([...opts.subjectAltNames]) : undefined,
        crlDistributionPoints: opts.crlDistributionPoints ? Object.freeze([...opts.crlDistributionPoints]) : undefined,
      }),
    };
    return signCertificate(fields, this.rootKey);
  }

  issueSubordinateCA(opts: SubordinateOptions): CertificateAuthority {
    if (opts.notAfter <= opts.notBefore) {
      throw new Error(`notAfter (${opts.notAfter}) must be > notBefore (${opts.notBefore})`);
    }
    const keys = PkiKeyPair.generate(this.rootCertificate.publicKey.algorithm, opts.keyBits);
    const fields: X509CertificateFields = {
      version: 3,
      serialNumber: nextSerial(),
      subject: opts.subject,
      issuer: this.rootCertificate.subject,
      notBefore: opts.notBefore,
      notAfter: opts.notAfter,
      publicKey: keys.publicKey,
      signatureAlgorithm: this.rootCertificate.signatureAlgorithm,
      extensions: Object.freeze({
        basicConstraints: Object.freeze({
          cA: true,
          ...(opts.pathLenConstraint !== undefined ? { pathLenConstraint: opts.pathLenConstraint } : {}),
        }),
        keyUsage: Object.freeze(['keyCertSign', 'cRLSign'] as const),
      }),
    };
    return new CertificateAuthority(signCertificate(fields, this.rootKey), keys.privateKey);
  }

  revoke(serialNumber: string, revocationDate: number, reasonCode?: RevokedEntry['reasonCode']): void {
    this.revoked.set(serialNumber, { serialNumber, revocationDate, reasonCode });
  }

  unrevoke(serialNumber: string): boolean {
    return this.revoked.delete(serialNumber);
  }

  publishCRL(now: number, validityMs: number = 24 * 3600 * 1000): CertificateRevocationList {
    this.crlNumber += 1;
    return CertificateRevocationList.sign({
      version: 2,
      issuer: this.rootCertificate.subject,
      thisUpdate: now,
      nextUpdate: now + validityMs,
      signatureAlgorithm: this.rootCertificate.signatureAlgorithm,
      revoked: Object.freeze([...this.revoked.values()]),
      crlNumber: this.crlNumber,
      ...(this.rootCertificate.extensions?.subjectKeyIdentifier ? { authorityKeyIdentifier: this.rootCertificate.extensions.subjectKeyIdentifier } : {}),
    }, this.rootKey);
  }
}

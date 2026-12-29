/**
 * WindowsAdcsRole — the "Active Directory Certificate Services" (AD-Certificate)
 * role, `CertSvc` service (PRD-Windows-Server-Advanced.md §5 P13, §2.1.13,
 * MS-WCCE). No new cryptographic primitive: this façade instantiates a
 * `CertificateAuthority` (`src/network/pki/`, already mature) as an
 * enterprise root CA and delegates issuance/signing entirely to it — the
 * only things this role adds are the service, the cmdlets/CLI, and a
 * minimal certificate-template store gating requests by purpose (EKU) and
 * validity period.
 */

import { CertificateAuthority, type IssuedCertificate } from '@/network/pki/CertificateAuthority';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { DEFAULT_CERT_TEMPLATES, type CertTemplateDef } from './CertificateTemplate';
import { systemRandom } from '@/crypto/random';
import { windowsKeyPair } from '../../pki/windowsKeyPair';
import { buildCertificateRequest } from '@/network/pki/CertificateSigningRequest';
import { csrToPem, type CertificateRequest } from '@/network/pki/pem';
import { privateKeyPairsWith } from '@/network/pki/keyPairing';
import { type IEventBus } from '@/events/EventBus';
import { detachedBus } from '@/events/BusHolder';

export interface IssuedRecord {
  readonly cert: X509Certificate;
  readonly privateKey?: PkiPrivateKey;
  readonly requestId?: number;
}

export interface AdcsOpResult { ok: boolean; message: string }

export interface CaTemplateView {
  readonly name: string;
  readonly displayName: string;
  readonly eku: readonly string[];
  readonly validityDays: number;
}

export interface CertificateRequestOptions {
  readonly subjectAltNames?: readonly string[];
  /** The purpose the requester wants the certificate for (e.g. `serverAuth`) — rejected if the template doesn't allow it. */
  readonly requestedEku?: string;
}

export interface CertificateRequestResult extends AdcsOpResult {
  readonly certificate?: X509Certificate;
  /** The freshly generated private key — callers (e.g. `WindowsCertStore`) need it to actually use the certificate for TLS. */
  readonly privateKey?: PkiPrivateKey;
}

export type CaType = 'EnterpriseRootCa' | 'EnterpriseSubordinateCa' | 'StandaloneRootCa' | 'StandaloneSubordinateCa';

export interface CaInstallation {
  readonly caCommonName: string;
  readonly nameSuffix: string;
  readonly caType: CaType;
  readonly algorithm: 'rsa' | 'ecdsa';
  readonly keyLength: number;
}

export interface CaInstallationResult extends AdcsOpResult {
  readonly request?: string;
}

export interface PendingAuthority {
  readonly caCommonName: string;
  readonly privateKey: PkiPrivateKey;
  readonly standalone: boolean;
}

export interface HeldRequest {
  readonly requestId: number;
  readonly request: CertificateRequest;
}

export interface FileRequestResult {
  readonly message: string;
  readonly requestId?: number;
  readonly certificate?: X509Certificate;
}

export interface AdcsState {
  caCommonName: string;
  requestCount?: number;
  standalone?: boolean;
  held?: HeldRequest[];
  caCertificate: X509Certificate;
  caPrivateKey: PkiPrivateKey;
  issued: IssuedRecord[];
}

const YEAR_DAYS = 365;
const isStandalone = (caType: CaType): boolean => caType.startsWith('Standalone');

const authorityName = (commonName: string, suffix: string): string => [`CN=${commonName}`, suffix].filter((part) => part !== '').join(',');

const hex = (bytes: Uint8Array): string => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

function issuedSerial(requestId: number): string {
  const request = requestId.toString(16).padStart(8, '0');
  const [lead] = systemRandom(1);
  return `${(0x10 + (lead % 0x70)).toString(16)}${request}${hex(systemRandom(8))}0000${request}`;
}

export class WindowsAdcsRole {
  private ca: CertificateAuthority | null = null;
  private caCommonName: string | null = null;
  private pending: PendingAuthority | null = null;
  private requestCount = 0;
  private standalone = false;
  private readonly held = new Map<number, CertificateRequest>();
  private readonly answers = new Map<number, X509Certificate>();
  private readonly templates: readonly CertTemplateDef[] = DEFAULT_CERT_TEMPLATES;
  /** Issued certs kept by serial number so `Get-Certificate` can re-fetch a prior `certreq -submit` result. */
  private readonly issued = new Map<string, IssuedRecord>();

  constructor(
    private readonly now: () => number,
    private readonly bus: IEventBus = detachedBus(),
    private readonly deviceId: string = '',
  ) {}

  isInstalled(): boolean { return this.ca !== null; }

  /** `Install-AdcsCertificationAuthority -CACommonName <name>` — creates this forest's enterprise root CA. Idempotent errors mirror real certutil's "already configured" refusal. */
  installCA({ caCommonName, nameSuffix, caType, algorithm, keyLength }: CaInstallation): CaInstallationResult {
    if (this.ca) {
      return { ok: false, message: 'Install-AdcsCertificationAuthority : The Certification Authority is already installed on this computer.' };
    }
    this.caCommonName = caCommonName;
    this.standalone = isStandalone(caType);
    this.ca = CertificateAuthority.generate(authorityName(caCommonName, nameSuffix), { now: this.now(), keys: windowsKeyPair({ algorithm, keyLength }) });
    return { ok: true, message: `Active Directory Certificate Services\n\nThe installation of Active Directory Certificate Services completed successfully.\nCA name: ${caCommonName}` };
  }

  requestSubordinate({ caCommonName, nameSuffix, caType, algorithm, keyLength }: CaInstallation): CaInstallationResult {
    if (this.ca) {
      return { ok: false, message: 'Install-AdcsCertificationAuthority : The Certification Authority is already installed on this computer.' };
    }
    const keys = windowsKeyPair({ algorithm, keyLength });
    this.pending = { caCommonName, privateKey: keys.privateKey, standalone: isStandalone(caType) };
    return {
      ok: true, message: '',
      request: csrToPem(buildCertificateRequest(authorityName(caCommonName, nameSuffix), keys, undefined, {
        basicConstraints: { cA: true }, keyUsage: ['digitalSignature', 'keyCertSign', 'cRLSign'],
      })),
    };
  }

  completeInstallation(certificate: X509Certificate): boolean {
    if (this.pending === null || certificate.extensions?.basicConstraints?.cA !== true || !privateKeyPairsWith(certificate.publicKey, this.pending.privateKey)) return false;
    this.caCommonName = this.pending.caCommonName;
    this.standalone = this.pending.standalone;
    this.ca = CertificateAuthority.fromKeyPair(certificate, this.pending.privateKey);
    this.pending = null;
    return true;
  }

  pendingAuthority(): PendingAuthority | null { return this.pending; }
  restorePendingAuthority(pending: PendingAuthority): void { this.pending = pending; }

  submitCertificateRequest(request: CertificateRequest, templateName: string): FileRequestResult {
    if (!this.ca) return { message: 'The RPC server is unavailable. 0x800706ba (WIN32: 1722 RPC_S_SERVER_UNAVAILABLE)' };
    const requestId = ++this.requestCount;
    if (this.standalone) {
      this.held.set(requestId, request);
      return { requestId, message: 'Certificate request is pending: Taken Under Submission (0)' };
    }
    const template = this.templates.find(t => t.name.toLowerCase() === templateName.toLowerCase());
    if (!template) {
      const reason = templateName === ''
        ? '0x80094801, The request contains no certificate template information. 0x80094801 (-2146875391 CERTSRV_E_NO_CERT_TYPE)'
        : `0x80094800, The request was for a certificate template that is not supported by the Active Directory Certificate Services policy: ${templateName}.`;
      return { requestId, message: `Certificate not issued (Denied) Denied by Policy Module  ${reason}` };
    }
    return this.issue(this.ca, requestId, request, template);
  }

  approve(requestId: number): FileRequestResult | null {
    const request = this.held.get(requestId);
    if (!this.ca || request === undefined) return null;
    this.held.delete(requestId);
    return this.issue(this.ca, requestId, request, { name: '', validityDays: YEAR_DAYS, eku: request.extensions?.extKeyUsage ?? [] });
  }

  isHeld(requestId: number): boolean { return this.held.has(requestId); }
  issuedFor(requestId: number): X509Certificate | null { return this.answers.get(requestId) ?? null; }

  private issue(ca: CertificateAuthority, requestId: number, request: CertificateRequest, template: Pick<CertTemplateDef, 'name' | 'validityDays' | 'eku'>): FileRequestResult {
    const now = this.now();
    const wanted = now + template.validityDays * 24 * 3600 * 1000;
    const limit = ca.rootCertificate.notAfter;
    const certificate = ca.signRequest(request, { serialNumber: issuedSerial(requestId), notBefore: now, notAfter: Math.min(wanted, limit), extKeyUsage: template.eku.length > 0 ? template.eku : undefined });
    if (certificate === null) {
      return { requestId, message: 'Certificate not issued (Denied) Error Verifying Request Signature or Signing Certificate  The cryptographic operation failed due to a local consistency problem. 0x8009000b' };
    }
    this.issued.set(certificate.serialNumber, { cert: certificate, requestId });
    this.answers.set(requestId, certificate);
    this.bus.publish({
      topic: 'adcs.certificate.issued',
      payload: { deviceId: this.deviceId, subject: request.subject, templateName: template.name, serialNumber: certificate.serialNumber },
    });
    return {
      requestId, certificate,
      message: wanted <= limit ? 'Issued' : `Issued  The certificate validity period will be shorter than the ${template.name} Certificate Template specifies, because the template validity period is longer than the maximum certificate validity period allowed by the CA.  Consider renewing the CA certificate, reducing the template validity period, or increasing the registry validity period.`,
    };
  }

  exportState(): AdcsState | null {
    if (!this.ca || this.caCommonName === null) return null;
    return {
      caCommonName: this.caCommonName, requestCount: this.requestCount, standalone: this.standalone,
      held: [...this.held].map(([requestId, request]) => ({ requestId, request })), caCertificate: this.ca.rootCertificate, caPrivateKey: this.ca.signingKey,
      issued: [...this.issued.values()],
    };
  }

  restoreState(state: AdcsState): void {
    this.caCommonName = state.caCommonName;
    this.requestCount = state.requestCount ?? state.issued.length;
    this.ca = CertificateAuthority.fromKeyPair(state.caCertificate, state.caPrivateKey);
    this.standalone = state.standalone ?? false;
    this.issued.clear();
    this.held.clear();
    this.answers.clear();
    for (const { requestId, request } of state.held ?? []) this.held.set(requestId, request);
    for (const entry of state.issued) {
      this.issued.set(entry.cert.serialNumber, entry);
      if (entry.requestId !== undefined) this.answers.set(entry.requestId, entry.cert);
    }
  }

  getCaCommonName(): string | null { return this.caCommonName; }
  getCaCertificate(): X509Certificate | null { return this.ca?.rootCertificate ?? null; }

  listTemplates(): CaTemplateView[] {
    if (this.standalone) return [];
    return this.templates.map(t => ({ name: t.name, displayName: t.displayName, eku: t.eku, validityDays: t.validityDays }));
  }

  getTemplate(name: string): CaTemplateView | null {
    const t = this.templates.find(t => t.name.toLowerCase() === name.toLowerCase());
    return t ? { name: t.name, displayName: t.displayName, eku: t.eku, validityDays: t.validityDays } : null;
  }

  /**
   * `Add-CATemplate -TemplateName <name>` — publishes a template to this
   * CA so it starts issuing against it. Every template in this simulator's
   * fixed catalog is already unconditionally issuable (`submitRequest`
   * matches by name against the whole catalog, no separate "published"
   * set — PRD §2.2: no template versioning/ACLs), so this only needs to
   * validate the name is real, matching real AD CS's rejection of an
   * unknown template.
   */
  addTemplate(name: string): AdcsOpResult {
    if (!this.ca) {
      return { ok: false, message: 'Add-CATemplate : The Certification Authority is not installed on this computer.' };
    }
    const t = this.templates.find(t => t.name.toLowerCase() === name.toLowerCase());
    if (!t) {
      return { ok: false, message: `Add-CATemplate : Cannot find a certificate template with name '${name}'.` };
    }
    return { ok: true, message: `Add-CATemplate : Template '${t.name}' added to the CA.` };
  }

  /**
   * `certreq -submit`/`certutil -submit` — issues a certificate against
   * `templateName`, delegating the actual signing to the underlying
   * `CertificateAuthority`. A `requestedEku` outside the template's allowed
   * purposes is denied before any certificate is generated, mirroring real
   * AD CS's policy-module enrollment check. `subject` is the full subject
   * DN (e.g. `CN=www.lab.local`), taken as-is — callers build it from
   * whatever they were given (a bare DNS name, an existing DN, ...).
   */
  submitRequest(subject: string, templateName: string, opts: CertificateRequestOptions = {}): CertificateRequestResult {
    if (!this.ca) {
      return { ok: false, message: 'certreq : The RPC server is unavailable. 0x800706ba (Certification Authority not installed)' };
    }
    const template = this.templates.find(t => t.name.toLowerCase() === templateName.toLowerCase());
    if (!template) {
      return { ok: false, message: `certreq : The requested certificate template is not supported by this CA. 0x80094800 (-2146875392 CERTSRV_E_UNSUPPORTED_CERT_TYPE)\nCertReq: The requested certificate template is not supported by this CA.` };
    }
    if (opts.requestedEku && !template.eku.includes(opts.requestedEku)) {
      return { ok: false, message: `certreq : Denied by Policy Module  0x80094800, The permissions on this certificate template do not allow the current user to enroll for this type of certificate. 0x80094800 (-2146875392 CERTSRV_E_UNSUPPORTED_CERT_TYPE)\nCertReq: Denied by Policy Module` };
    }
    const now = this.now();
    const issued: IssuedCertificate = this.ca.issueCertificate({
      subject,
      notBefore: now,
      notAfter: now + template.validityDays * 24 * 3600 * 1000,
      subjectAltNames: opts.subjectAltNames,
      extKeyUsage: template.eku,
    });
    this.issued.set(issued.cert.serialNumber, issued);
    this.bus.publish({
      topic: 'adcs.certificate.issued',
      payload: { deviceId: this.deviceId, subject, templateName: template.name, serialNumber: issued.cert.serialNumber },
    });
    return { ok: true, message: 'Certificate issued.', certificate: issued.cert, privateKey: issued.privateKey };
  }

  /** `Get-Certificate` — re-fetches a previously issued certificate by its serial number (this simulator's synchronous `certreq -submit` never leaves a request "Pending", so there's nothing else to poll). */
  getIssuedCertificate(serialNumber: string): X509Certificate | null {
    return this.issued.get(serialNumber)?.cert ?? null;
  }

  listIssuedCertificates(): X509Certificate[] {
    return [...this.issued.values()].map(i => i.cert);
  }
}

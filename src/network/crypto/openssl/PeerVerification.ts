import { factsOf } from '@/network/pki/validation/CertificateFacts';
import { CertificateVerifier, type CertificatePurpose, type VerificationResult } from '@/network/pki/CertificateVerifier';
import type { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import { printedName, type NamePrintingStyle } from '@/network/pki/der/NamePrinting';
import { PathValidation, type PathEvent, type PathParameters } from '@/network/pki/validation/PathValidation';
import type { DaneMatch } from '@/network/pki/validation/dane';
import { VERIFY_ERROR, verifyErrorText, type VerifyErrorCode } from '@/network/pki/validation/verificationErrors';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { reasonForError } from '@/network/pki/x509VerifyErrors';
import { opensslDate } from './OpenSslText';
import type { TrustStore } from './OpenSslTrust';
import { policiesText } from './OpenSslVerificationOptions';

export interface VerificationReporting {
  readonly quiet: boolean;
  readonly depth: number | null;
  readonly stopsOnError: boolean;
  readonly style: NamePrintingStyle;
  readonly say: (...lines: readonly string[]) => void;
}

const {
  OK, UNABLE_TO_GET_ISSUER_CERT, CERT_NOT_YET_VALID, ERROR_IN_CERT_NOT_BEFORE_FIELD, CERT_HAS_EXPIRED, ERROR_IN_CERT_NOT_AFTER_FIELD, NO_EXPLICIT_POLICY,
} = VERIFY_ERROR;

const PEER_ROLES = {
  serverAuth: { purpose: 'sslserver', trust: 'sslServer' }, clientAuth: { purpose: 'sslclient', trust: 'sslClient' },
} as const;

export class ReportingVerifier extends CertificateVerifier {
  error: VerifyErrorCode = OK;
  peerName: string | null = null;
  daneMatch: DaneMatch | null = null;

  constructor(
    private readonly store: TrustStore, private readonly listsFor: (certificate: X509Certificate) => readonly CertificateRevocationList[],
    private readonly parameters: PathParameters, private readonly reporting: VerificationReporting,
  ) { super({ trustAnchors: store.certificates }); }

  override verify(
    certificate: X509Certificate, _host?: string, untrusted: readonly X509Certificate[] = [], purpose: CertificatePurpose = 'serverAuth', securityLevel = 0,
  ): VerificationResult {
    const { say } = this.reporting;
    const result = new PathValidation(
      certificate, { store: this.store.certificates, untrusted, lists: this.store.lists, storedLists: this.listsFor },
      { ...PEER_ROLES[purpose], securityLevel, ...this.parameters }, (event) => this.reported(event, say),
    ).validate();
    this.error = result.error;
    this.peerName = result.peerName;
    this.daneMatch = result.daneMatch;
    return result.accepted ? { ok: true } : { ok: false, reason: reasonForError(result.error) };
  }

  private reported({ kind, error, depth, certificate, policy }: PathEvent, say: VerificationReporting['say']): boolean {
    const { quiet, depth: limit, stopsOnError, style } = this.reporting;
    const failed = kind === 'failure';
    const name = certificate === null ? '<no cert>' : printedName(factsOf(certificate).subjectNode, style);
    if (!quiet || failed) say(`depth=${depth} ${name}`);
    let answer = failed ? 0 : kind === 'policy' ? 2 : 1;
    if (failed) {
      say(`verify error:num=${error}:${verifyErrorText(error)}`);
      if ((limit === null || limit >= depth) && !stopsOnError) answer = 1;
    }
    if (certificate !== null) say(...this.complement(error, certificate, style));
    if ((error === NO_EXPLICIT_POLICY || (error === OK && answer === 2)) && !quiet) say(...policiesText(policy));
    if (answer !== 0 && !quiet) say(`verify return:${answer}`);
    return answer !== 0;
  }

  private complement(error: VerifyErrorCode, certificate: X509Certificate, style: NamePrintingStyle): readonly string[] {
    if (error === UNABLE_TO_GET_ISSUER_CERT) return [`issuer= ${printedName(factsOf(certificate).issuerNode, style)}`];
    if (error === CERT_NOT_YET_VALID || error === ERROR_IN_CERT_NOT_BEFORE_FIELD) return [`notBefore=${opensslDate(certificate.notBefore)}`];
    if (error === CERT_HAS_EXPIRED || error === ERROR_IN_CERT_NOT_AFTER_FIELD) return [`notAfter=${opensslDate(certificate.notAfter)}`];
    return [];
  }
}

import type { X509Certificate } from '../pki/X509Certificate';
import type { PkiPrivateKey } from '../pki/PkiKeyPair';
import type { CertificateRevocationList } from '../pki/CertificateRevocationList';
import type { CertificateVerifier, RevocationCheckMode, VerificationResult, VerificationFailure } from '../pki/CertificateVerifier';

export type PeerAuthorization =
  | { readonly granted: false }
  | { readonly granted: true; readonly extendedUntilMs?: number };

export interface IkePeerVerifier {
  readonly trustAnchors: readonly X509Certificate[];
  readonly crls?: readonly CertificateRevocationList[];
  readonly revocationCheck?: RevocationCheckMode;
  readonly clock?: () => number;
  readonly verifier: CertificateVerifier;
  readonly peerAcceptable?: (peerIp: string, cert: X509Certificate) => string | null;
  readonly verifyPeer?: (cert: X509Certificate, authorization?: PeerAuthorization, chain?: readonly X509Certificate[]) => VerificationResult;
  readonly needsAuthorization?: (cert: X509Certificate) => boolean;
  readonly authorizePeer?: (cert: X509Certificate) => Promise<PeerAuthorization>;
}

export interface IkeCertAuthConfig extends IkePeerVerifier {
  readonly localCert: X509Certificate;
  readonly localKey: PkiPrivateKey;
  readonly localChain?: readonly X509Certificate[];
}

export function verificationToIkeReason(res: VerificationResult): string {
  if (res.ok) return '';
  switch ((res as VerificationFailure).reason) {
    case 'unknown': return 'Certificate unknown';
    case 'expired': return 'Certificate expired';
    case 'revoked': return 'Certificate revoked';
    case 'not-yet-valid': return 'Certificate not yet valid';
    case 'bad-signature': return 'Certificate signature invalid';
    case 'crl-stale': return 'CRL stale';
    case 'crl-untrusted': return 'CRL signature invalid';
  }
}

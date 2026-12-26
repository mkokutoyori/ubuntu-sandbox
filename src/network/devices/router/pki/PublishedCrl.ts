import type { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { fetchPublishedCrl } from '@/network/http/crl/CrlHttpClient';
import type { TcpStack } from '@/network/tcp/TcpStack';
import type { PkiTrustpoint } from '../security/CiscoSecurityConfig';

interface CrlRequester {
  getTcpStack(): TcpStack;
  getSystemClockMs(): number;
  readonly hostsTable: { resolve(name: string): string | null };
}

export function publishedCrlFor(router: CrlRequester, trustpoint: PkiTrustpoint, cert: X509Certificate): CertificateRevocationList | null {
  const held = trustpoint.crl;
  if (held !== undefined && held.issuer === cert.issuer && held.isFresh(router.getSystemClockMs())) return held;
  const authority = trustpoint.caCert;
  if (authority === undefined || authority.subject !== cert.issuer) return null;
  for (const url of cert.extensions?.crlDistributionPoints ?? []) {
    const crl = fetchPublishedCrl({ tcpStack: () => router.getTcpStack(), resolve: (name) => router.hostsTable.resolve(name) }, url);
    if (crl === null || !crl.isValidSignature(authority.publicKey)) continue;
    trustpoint.crl = crl;
    trustpoint.crlOrigin = url;
    return crl;
  }
  return null;
}

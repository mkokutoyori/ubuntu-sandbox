import type { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { fetchPublishedCrl } from '@/network/http/crl/CrlHttpClient';
import type { IPAddress } from '@/network/core/types';
import type { TcpStack } from '@/network/tcp/TcpStack';
import type { PkiTrustpoint } from '../security/CiscoSecurityConfig';
import { parseDocumentUrl } from './PkiEnrollmentClient';

export interface CrlRequester {
  getTcpStack(): TcpStack;
  getSystemClockMs(): number;
  resolveHostname(name: string): Promise<IPAddress | null>;
  readonly hostsTable: { resolve(name: string): string | null };
}

const retrievals = new WeakMap<PkiTrustpoint, Promise<boolean>>();

const heldList = (router: CrlRequester, trustpoint: PkiTrustpoint, issuer: string): CertificateRevocationList | null => {
  const held = trustpoint.crl;
  return held !== undefined && held.issuer === issuer && held.isFresh(router.getSystemClockMs()) ? held : null;
};

const distributionPoints = (trustpoint: PkiTrustpoint, cert: X509Certificate): readonly string[] =>
  trustpoint.caCert?.subject === cert.issuer ? cert.extensions?.crlDistributionPoints ?? [] : [];

export function retrievePublishedCrl(router: CrlRequester, trustpoint: PkiTrustpoint, url: string, resolve: (name: string) => string | null): CertificateRevocationList | null {
  const crl = fetchPublishedCrl({ tcpStack: () => router.getTcpStack(), resolve }, url);
  if (crl === null || trustpoint.caCert === undefined || !crl.isValidSignature(trustpoint.caCert.publicKey)) return null;
  trustpoint.crl = crl;
  trustpoint.crlOrigin = url;
  return crl;
}

export function publishedCrlFor(router: CrlRequester, trustpoint: PkiTrustpoint, cert: X509Certificate): CertificateRevocationList | null {
  const held = heldList(router, trustpoint, cert.issuer);
  if (held !== null) return held;
  for (const url of distributionPoints(trustpoint, cert)) {
    const crl = retrievePublishedCrl(router, trustpoint, url, (name) => router.hostsTable.resolve(name));
    if (crl !== null) return crl;
  }
  void downloadPublishedCrl(router, trustpoint, cert);
  return null;
}

export function anticipatePublishedCrl(router: CrlRequester, trustpoint: PkiTrustpoint, cert: X509Certificate): void {
  if (heldList(router, trustpoint, cert.issuer) === null) void downloadPublishedCrl(router, trustpoint, cert);
}

export function downloadPublishedCrl(router: CrlRequester, trustpoint: PkiTrustpoint, cert: X509Certificate): Promise<boolean> {
  const running = retrievals.get(trustpoint);
  if (running !== undefined) return running;
  const started = downloadPublishedCrlFrom(router, trustpoint, distributionPoints(trustpoint, cert)).finally(() => { retrievals.delete(trustpoint); });
  retrievals.set(trustpoint, started);
  return started;
}

export async function downloadPublishedCrlFrom(router: CrlRequester, trustpoint: PkiTrustpoint, urls: readonly string[]): Promise<boolean> {
  for (const url of urls) {
    const host = parseDocumentUrl(url)?.host;
    const address = host === undefined ? null : await router.resolveHostname(host);
    if (address !== null && retrievePublishedCrl(router, trustpoint, url, () => address.toString()) !== null) return true;
  }
  return false;
}

import type { IPAddress } from '@/network/core/types';
import type { TcpStack } from '@/network/tcp/TcpStack';
import { DEFAULT_OCSP_POLICY, OcspClient, ocspUrlOf } from '@/network/http/ocsp/OcspHttpClient';
import type { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import type { VerificationReason } from '@/network/pki/CertificateVerifier';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { downloadPublishedCrlFrom, retrievePublishedCrl, type CrlRequester } from '@/network/devices/router/pki/PublishedCrl';
import type { PkiTrustpoint } from '@/network/devices/router/security/CiscoSecurityConfig';

export type RevocationMethod = 'crl' | 'ocsp' | 'none';
export type CrlSourcePolicy = 'cdp' | 'static' | 'both';

export interface AsaCrlSettings { policy: CrlSourcePolicy; cacheMinutes: number; enforcesNextUpdate: boolean; http: boolean }

export interface AsaRevocationOverride {
  readonly map: string;
  readonly kind: 'ocsp' | 'cdp';
  readonly trustpoint?: string;
  readonly sequence: number;
  readonly url: string;
}

export interface AsaTrustpoint extends PkiTrustpoint {
  methods: readonly RevocationMethod[];
  acceptsSubordinates: boolean;
  ocspUrl?: string;
  ocspNonceDisabled: boolean;
  overrides: AsaRevocationOverride[];
  crlSettings: AsaCrlSettings;
}

export const defaultCrlSettings = (): AsaCrlSettings => ({ policy: 'cdp', cacheMinutes: 60, enforcesNextUpdate: true, http: true });

export interface AsaRevocationHost {
  tcp(): TcpStack;
  now(): number;
  addressOf(name: string): string | null;
  resolve(name: string): Promise<IPAddress | null>;
  trustpoint(name: string): AsaTrustpoint | undefined;
  permits(map: string, certificate: X509Certificate): boolean;
  refresh(trustpoint: AsaTrustpoint): void;
}

type Answer = 'good' | 'revoked' | 'no answer';

const withScheme = (url: string): string => (/^[a-z]+:\/\//i.test(url) ? url : `http://${url}`);

export class AsaRevocation {
  private readonly cachedSince = new WeakMap<CertificateRevocationList, number>();

  constructor(private readonly host: AsaRevocationHost) {}

  refusal(trustpoint: AsaTrustpoint, certificate: X509Certificate, issuer: X509Certificate | undefined): VerificationReason | null {
    let unanswered: VerificationReason | null = null;
    for (const method of trustpoint.methods) {
      if (method === 'none') return null;
      const answer = method === 'crl' ? this.listed(trustpoint, certificate) : this.responded(trustpoint, certificate, issuer);
      if (answer === 'good') return null;
      if (answer === 'revoked') return 'revoked';
      unanswered ??= method === 'crl' ? 'crl-stale' : 'unknown';
    }
    return unanswered;
  }

  noteCached({ crl }: PkiTrustpoint): void { if (crl !== undefined && !this.cachedSince.has(crl)) this.cachedSince.set(crl, this.host.now()); }

  private requester(): CrlRequester {
    const { host } = this;
    return { getTcpStack: () => host.tcp(), getSystemClockMs: () => host.now(), resolveHostname: (name) => host.resolve(name), hostsTable: { resolve: (name) => host.addressOf(name) } };
  }

  sourcesFor(trustpoint: AsaTrustpoint, certificate: X509Certificate): readonly string[] {
    const { policy, http } = trustpoint.crlSettings;
    if (!http) return [];
    const published = policy === 'static' ? [] : certificate.extensions?.crlDistributionPoints ?? [];
    const fixed = policy === 'cdp' ? [] : this.overridesFor(trustpoint, 'cdp', certificate).map(({ url }) => withScheme(url));
    return [...published, ...fixed];
  }

  private overridesFor(trustpoint: AsaTrustpoint, kind: AsaRevocationOverride['kind'], certificate: X509Certificate): readonly AsaRevocationOverride[] {
    return trustpoint.overrides.filter((rule) => rule.kind === kind && this.host.permits(rule.map, certificate)).sort((left, right) => left.sequence - right.sequence);
  }

  private readable({ crlSettings }: AsaTrustpoint, list: CertificateRevocationList, issuer: string): boolean {
    return list.issuer === issuer && (!crlSettings.enforcesNextUpdate || list.isFresh(this.host.now()));
  }

  private stillCached(trustpoint: AsaTrustpoint, list: CertificateRevocationList): boolean {
    this.noteCached(trustpoint);
    return this.host.now() - this.cachedSince.get(list)! < trustpoint.crlSettings.cacheMinutes * 60_000;
  }

  private listFor(trustpoint: AsaTrustpoint, certificate: X509Certificate): CertificateRevocationList | null {
    const { crl } = trustpoint;
    if (crl !== undefined && this.readable(trustpoint, crl, certificate.issuer) && this.stillCached(trustpoint, crl)) return crl;
    const sources = this.sourcesFor(trustpoint, certificate);
    for (const url of sources) {
      const list = retrievePublishedCrl(this.requester(), trustpoint, url, (name) => this.host.addressOf(name));
      if (list === null || !this.readable(trustpoint, list, certificate.issuer)) continue;
      this.noteCached(trustpoint);
      return list;
    }
    if (sources.length > 0) void this.download(trustpoint, certificate);
    else this.host.refresh(trustpoint);
    return null;
  }

  download(trustpoint: AsaTrustpoint, certificate: X509Certificate): Promise<boolean> {
    return downloadPublishedCrlFrom(this.requester(), trustpoint, this.sourcesFor(trustpoint, certificate));
  }

  private listed(trustpoint: AsaTrustpoint, certificate: X509Certificate): Answer {
    const list = this.listFor(trustpoint, certificate);
    return list === null ? 'no answer' : list.contains(certificate.serialNumber) ? 'revoked' : 'good';
  }

  private responded(trustpoint: AsaTrustpoint, certificate: X509Certificate, issuer: X509Certificate | undefined): Answer {
    const [override] = this.overridesFor(trustpoint, 'ocsp', certificate);
    const url = override?.url ?? trustpoint.ocspUrl ?? ocspUrlOf(certificate);
    if (url === null || issuer === undefined) return 'no answer';
    const signer = override?.trustpoint === undefined ? undefined : this.host.trustpoint(override.trustpoint);
    const client = new OcspClient({ tcpStack: () => this.host.tcp(), resolve: (name) => this.host.addressOf(name), now: () => this.host.now() }, {
      ...DEFAULT_OCSP_POLICY, responderUrl: withScheme(url), overrideResponder: true, useNonce: !trustpoint.ocspNonceDisabled, cacheMs: 0,
      trusted: [issuer, ...[trustpoint.caCert, signer?.caCert].filter((each) => each !== undefined)],
    });
    const found = client.lookup(certificate, issuer);
    return found.ok === false || found.single.status === 'unknown' ? 'no answer' : found.single.status;
  }
}

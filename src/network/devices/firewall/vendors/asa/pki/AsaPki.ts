import type { IPAddress } from '@/network/core/types';
import type { IkeCertAuthConfig } from '@/network/ipsec/IkeCertAuthConfig';
import { CertificateVerifier, type RevocationCheckMode } from '@/network/pki/CertificateVerifier';
import { PkiKeyPair } from '@/network/pki/PkiKeyPair';
import { withEcKey, generateEcKey, type CryptoEcKey, type EcKeySize } from '@/network/devices/router/pki/EcKeyPairs';
import { PkiEnrollmentClient } from '@/network/devices/router/pki/PkiEnrollmentClient';
import { downloadPublishedCrl, publishedCrlFor, type CrlRequester } from '@/network/devices/router/pki/PublishedCrl';
import type { PkiStore, TrustpointEnrollmentHost } from '@/network/devices/router/pki/TrustpointEnrollment';
import type { CryptoRsaKey, PkiTrustpoint } from '@/network/devices/router/security/CiscoSecurityConfig';
import type { AsaFirewall } from '../AsaFirewall';

export const DEFAULT_RSA_KEY = '<Default-RSA-Key>';
export const DEFAULT_EC_KEY = '<Default-ECDSA-Key>';
export const DEFAULT_MODULUS = 2048;

type KeptIdentity = Pick<PkiTrustpoint, 'caCert' | 'localCert' | 'localKey' | 'keyExportable' | 'crl' | 'crlOrigin'>;

const revocationMode = (mode: PkiTrustpoint['revocationCheck']): RevocationCheckMode => (mode === undefined || mode === 'none' ? 'none' : mode === 'ocsp' ? 'ocsp' : 'crl-strict');

export class AsaPki implements PkiStore {
  readonly pkiTrustpoints = new Map<string, PkiTrustpoint>();
  cryptoKeys: CryptoRsaKey[] = [];
  ecKeys: CryptoEcKey[] = [];
  private readonly kept = new Map<string, KeptIdentity>();

  constructor(private readonly fw: AsaFirewall) {}

  rsaKeyFor(_purpose: 'signature' | 'encryption', label = DEFAULT_RSA_KEY): CryptoRsaKey | undefined { return this.cryptoKeys.find((key) => key.label === label); }

  generateRsa(label: string, modulus: number): void {
    const { material } = PkiKeyPair.generate('rsa', modulus).privateKey;
    this.cryptoKeys = [...this.cryptoKeys.filter((key) => key.label !== label), { label, modulus, usage: 'general', generatedAtMs: this.fw.getSystemClockMs(), material }];
  }

  generateEc(label: string, size: EcKeySize): void { this.ecKeys = withEcKey(this.ecKeys, generateEcKey(label, size, false, this.fw.getSystemClockMs())); }

  ensurePkiTrustpoint(name: string): PkiTrustpoint {
    const held = this.pkiTrustpoints.get(name);
    if (held !== undefined) return held;
    const fresh: PkiTrustpoint = { name, serialNumber: 'none', ipAddress: 'none', revocationCheck: 'none', ...(this.fw.isReplaying() ? this.kept.get(name) : {}) };
    this.pkiTrustpoints.set(name, fresh);
    return fresh;
  }

  setAside(): void {
    for (const [name, { caCert, localCert, localKey, keyExportable, crl, crlOrigin }] of this.pkiTrustpoints) this.kept.set(name, { caCert, localCert, localKey, keyExportable, crl, crlOrigin });
    this.pkiTrustpoints.clear();
  }

  restored(): void { this.fw.siteToSite().apply(); }

  private requester(): CrlRequester {
    const { fw } = this;
    return { getTcpStack: () => fw.getTcpStack(), getSystemClockMs: () => fw.getSystemClockMs(), resolveHostname: (name) => fw.addressBehind(name), hostsTable: { resolve: (name) => fw.runningState().names.get(name) ?? null } };
  }

  host(): TrustpointEnrollmentHost {
    const { fw } = this;
    const address = (nameif: string): IPAddress | null => fw.getPort(fw.portNamed(nameif) ?? '')?.getIPAddress() ?? null;
    return {
      security: () => this, client: () => new PkiEnrollmentClient({ tcp: () => fw.getTcpStack(), resolve: (name) => fw.addressBehind(name) }),
      downloadCrl: (trustpoint) => (trustpoint.localCert === undefined ? Promise.resolve(false) : downloadPublishedCrl(this.requester(), trustpoint, trustpoint.localCert)),
      hostname: () => fw.getName(), fqdn: () => fw.announcedName(), serialNumber: () => fw.serialNumber(), interfaceAddress: address,
      install: () => { fw.siteToSite().apply(); }, now: () => fw.getSystemClockMs(),
      after: (ms, run) => fw.scheduler().setTimeout(run, ms), cancel: (timer) => { fw.scheduler().clear(timer as never); },
    };
  }

  authenticationWith(name: string | undefined): IkeCertAuthConfig | undefined {
    const trustpoint = this.pkiTrustpoints.get(name ?? '');
    if (trustpoint?.localCert === undefined || trustpoint.localKey === undefined) return undefined;
    const clock = (): number => this.fw.getSystemClockMs();
    const authorities = [...this.pkiTrustpoints.values()].filter(({ caCert }) => caCert !== undefined);
    const verifiers = authorities.map((each) => ({
      subject: each.caCert!.subject,
      verifier: new CertificateVerifier({
        trustAnchors: [each.caCert!], crls: each.crl === undefined ? [] : [each.crl], crlSource: (certificate) => publishedCrlFor(this.requester(), each, certificate),
        revocationCheck: revocationMode(each.revocationCheck), revocationScope: 'leaf', clock,
      }),
    }));
    const trustAnchors = authorities.map(({ caCert }) => caCert!);
    const nobody = new CertificateVerifier({ trustAnchors, revocationCheck: 'none', clock });
    return {
      localCert: trustpoint.localCert, localKey: trustpoint.localKey, trustAnchors, clock, verifier: nobody,
      verifyPeer: (certificate) => (verifiers.find(({ subject }) => subject === certificate.issuer)?.verifier ?? nobody).verify(certificate),
    };
  }
}

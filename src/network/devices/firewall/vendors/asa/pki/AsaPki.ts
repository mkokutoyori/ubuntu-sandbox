import type { IPAddress } from '@/network/core/types';
import type { IkeCertAuthConfig, IkePeerVerifier } from '@/network/ipsec/IkeCertAuthConfig';
import { CertificateVerifier, type CertificatePurpose, type VerificationResult } from '@/network/pki/CertificateVerifier';
import { PkiKeyPair, publicKeyOf, type PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { isSelfSigned, type X509Certificate } from '@/network/pki/X509Certificate';
import { privateKeyToMaterial } from '@/crypto/rsa';
import { certificateMapPermits, type CertificateMap } from '@/network/devices/router/pki/CertificateMap';
import { ecKeySizeOf, withEcKey, generateEcKey, generateEdKey, type CryptoEcKey, type CryptoEdKey, type EcKeySize } from '@/network/devices/router/pki/EcKeyPairs';
import { rsaKeyOf, rsaRecordOf, withRsaKeys } from '@/network/devices/router/pki/KeyFamilies';
import { PkiEnrollmentClient } from '@/network/devices/router/pki/PkiEnrollmentClient';
import type { PemImport } from '@/network/devices/router/pki/TrustpointPem';
import { requestCrl, type PkiStore, type TrustpointEnrollmentHost } from '@/network/devices/router/pki/TrustpointEnrollment';
import type { CryptoRsaKey, PkiTrustpool } from '@/network/devices/router/security/CiscoSecurityConfig';
import type { SshHostKey } from '@/network/protocols/ssh/SshHostKey';
import type { AsaFirewall } from '../AsaFirewall';
import { AsaRevocation, defaultCrlSettings, type AsaTrustpoint } from './AsaRevocation';
import { AsaSshHostKeys } from './AsaSshHostKeys';

export type AsaKeyAlgorithm = 'rsa' | 'ecdsa' | 'eddsa';
export const DEFAULT_KEYS: Readonly<Record<AsaKeyAlgorithm, string>> = { rsa: '<Default-RSA-Key>', ecdsa: '<Default-ECDSA-Key>', eddsa: '<Default-EdDSA-Key>' };
export const DEFAULT_MODULUS = 2048;
const SSH_KEY_ORDER: readonly AsaKeyAlgorithm[] = ['eddsa', 'ecdsa', 'rsa'];

type KeptIdentity = Pick<AsaTrustpoint, 'caCert' | 'localCert' | 'localKey' | 'crl' | 'crlOrigin'>;

export interface AsaKeyPair { readonly label: string; readonly generatedAtMs: number; readonly privateKey: PkiPrivateKey }

export class AsaPki implements PkiStore {
  readonly pkiTrustpoints = new Map<string, AsaTrustpoint>();
  cryptoKeys: CryptoRsaKey[] = [];
  ecKeys: CryptoEcKey[] = [];
  edKeys: CryptoEdKey[] = [];
  certificateMaps: CertificateMap[] = [];
  readonly trustpool: PkiTrustpool = { certificates: [], chainValidation: false };
  readonly defaultRsaLabel = DEFAULT_KEYS.rsa;
  private readonly kept = new Map<string, KeptIdentity>();
  private readonly hostKeys = new AsaSshHostKeys();
  readonly revocation: AsaRevocation;

  constructor(private readonly fw: AsaFirewall) {
    this.revocation = new AsaRevocation({
      tcp: () => fw.getTcpStack(), now: () => fw.getSystemClockMs(), addressOf: (name) => fw.runningState().names.get(name) ?? null, resolve: (name) => fw.addressBehind(name),
      trustpoint: (name) => this.pkiTrustpoints.get(name), permits: (map, certificate) => certificateMapPermits(this.certificateMaps, map, certificate),
      refresh: (trustpoint) => { if (trustpoint.enrollmentUrl !== undefined) void requestCrl(this.host(), trustpoint.name); },
    });
  }

  rsaKeyFor(_purpose: 'signature' | 'encryption', label: string = DEFAULT_KEYS.rsa): CryptoRsaKey | undefined { return this.cryptoKeys.find((key) => key.label === label); }

  generate(algorithm: AsaKeyAlgorithm, label: string, size: number): void {
    const now = this.fw.getSystemClockMs();
    if (algorithm === 'rsa') this.keep(label, PkiKeyPair.generate('rsa', size).privateKey);
    else if (algorithm === 'ecdsa') this.ecKeys = withEcKey(this.ecKeys, generateEcKey(label, size as EcKeySize, true, now));
    else this.edKeys = withEcKey(this.edKeys, generateEdKey(label, now));
  }

  keep(label: string, privateKey: PkiPrivateKey): void {
    const imported = { label, exportable: true, generatedAtMs: this.fw.getSystemClockMs(), privateKey };
    const rsa = rsaRecordOf(imported);
    const size = rsa === null ? ecKeySizeOf(privateKey) : null;
    if (rsa !== null) this.cryptoKeys = withRsaKeys(this.cryptoKeys, [rsa]);
    else if (size !== null) this.ecKeys = withEcKey(this.ecKeys, { ...imported, size });
    else this.edKeys = withEcKey(this.edKeys, imported);
  }

  keyReplicas(): readonly AsaKeyPair[] { return SSH_KEY_ORDER.flatMap((algorithm) => this.pairs(algorithm)); }

  adoptKeys(pairs: readonly AsaKeyPair[]): void {
    for (const { label, privateKey } of pairs) this.keep(label, privateKey);
    for (const trustpoint of this.pkiTrustpoints.values()) if (trustpoint.localCert !== undefined) trustpoint.localKey ??= this.keyOf(trustpoint.localCert);
  }

  forgetKeys(algorithm: AsaKeyAlgorithm, label: string | undefined): void {
    const stays = (key: { readonly label: string }): boolean => label !== undefined && key.label !== label;
    if (algorithm === 'rsa') this.cryptoKeys = this.cryptoKeys.filter(stays);
    else if (algorithm === 'ecdsa') this.ecKeys = this.ecKeys.filter(stays);
    else this.edKeys = this.edKeys.filter(stays);
  }

  pairs(algorithm: AsaKeyAlgorithm): readonly AsaKeyPair[] {
    if (algorithm !== 'rsa') return algorithm === 'ecdsa' ? this.ecKeys : this.edKeys;
    return this.cryptoKeys.flatMap((key) => {
      const pair = rsaKeyOf(this.fw.getName(), key);
      return pair === null ? [] : [{ label: key.label, generatedAtMs: key.generatedAtMs, privateKey: { algorithm: 'rsa' as const, material: privateKeyToMaterial(pair.privateKey) } }];
    });
  }

  private keyOf(certificate: X509Certificate): PkiPrivateKey | undefined {
    return SSH_KEY_ORDER.flatMap((algorithm) => this.pairs(algorithm)).find(({ privateKey }) => publicKeyOf(privateKey).material === certificate.publicKey.material)?.privateKey;
  }

  sshHostKeys(only: AsaKeyAlgorithm | null): readonly SshHostKey[] {
    return SSH_KEY_ORDER.filter((algorithm) => only === null || algorithm === only).flatMap((algorithm) => {
      const pair = this.pairs(algorithm).find(({ label }) => label === DEFAULT_KEYS[algorithm]);
      return (pair === undefined ? null : this.hostKeys.of(pair.privateKey, this.fw.getName())) ?? [];
    });
  }

  ensurePkiTrustpoint(name: string): AsaTrustpoint {
    const held = this.pkiTrustpoints.get(name);
    if (held !== undefined) return held;
    const fresh: AsaTrustpoint = {
      name, serialNumber: 'none', ipAddress: 'none', revocationCheck: 'none', methods: ['none'], acceptsSubordinates: true, ocspNonceDisabled: false, overrides: [], crlSettings: defaultCrlSettings(),
      ...(this.fw.isReplaying() ? this.kept.get(name) : {}),
    };
    this.pkiTrustpoints.set(name, fresh);
    return fresh;
  }

  setAside(): void {
    for (const [name, { caCert, localCert, localKey, crl, crlOrigin }] of this.pkiTrustpoints) this.kept.set(name, { caCert, localCert, localKey, crl, crlOrigin });
    this.pkiTrustpoints.clear();
    this.certificateMaps = [];
  }

  restored(): void {
    this.fw.applySshAlgorithms();
    this.fw.siteToSite().apply();
  }

  hold(trustpoint: AsaTrustpoint, { caCert, localCert, localKey }: PemImport): void {
    trustpoint.caCert = caCert ?? trustpoint.caCert;
    if (localCert !== undefined) {
      trustpoint.localCert = localCert;
      trustpoint.localKey = localKey ?? this.keyOf(localCert);
    }
    this.restored();
  }

  host(): TrustpointEnrollmentHost {
    const { fw } = this;
    const address = (nameif: string): IPAddress | null => fw.getPort(fw.portNamed(nameif) ?? '')?.getIPAddress() ?? null;
    const store: PkiStore = { pkiTrustpoints: this.pkiTrustpoints, ecKeys: [...this.ecKeys, ...this.edKeys], defaultRsaLabel: DEFAULT_KEYS.rsa, rsaKeyFor: (purpose, label) => this.rsaKeyFor(purpose, label) };
    return {
      security: () => store, client: () => new PkiEnrollmentClient({ tcp: () => fw.getTcpStack(), resolve: (name) => fw.addressBehind(name) }),
      downloadCrl: ({ name, localCert }) => (localCert === undefined ? Promise.resolve(false) : this.revocation.download(this.pkiTrustpoints.get(name)!, localCert)),
      hostname: () => fw.getName(), fqdn: () => fw.announcedName(), serialNumber: () => fw.serialNumber(), interfaceAddress: address,
      install: (trustpoint) => { this.revocation.noteCached(trustpoint); fw.siteToSite().apply(); }, now: () => fw.getSystemClockMs(),
      after: (ms, run) => fw.scheduler().setTimeout(run, ms), cancel: (timer) => { fw.scheduler().clear(timer as never); },
    };
  }

  private authorities(): readonly (AsaTrustpoint & { readonly caCert: X509Certificate })[] {
    return [...this.pkiTrustpoints.values()].filter((each): each is AsaTrustpoint & { caCert: X509Certificate } => each.caCert !== undefined);
  }

  private verified(certificate: X509Certificate, sent: readonly X509Certificate[], purpose?: CertificatePurpose): VerificationResult {
    const authorities = this.authorities();
    const members = [certificate, ...sent];
    const anchoring = members.map(({ issuer }) => authorities.find(({ caCert }) => caCert.subject === issuer)).find((each) => each !== undefined);
    const chain = anchoring?.acceptsSubordinates === true ? sent : [];
    const verdict = new CertificateVerifier({ trustAnchors: authorities.map(({ caCert }) => caCert), revocationCheck: 'none', clock: () => this.fw.getSystemClockMs() }).verify(certificate, undefined, chain, purpose);
    if (!verdict.ok || anchoring === undefined) return verdict;
    const issuer = [...authorities.map(({ caCert }) => caCert), ...chain].find(({ subject }) => subject === certificate.issuer);
    const reason = this.revocation.refusal(anchoring, certificate, issuer);
    return reason === null ? verdict : { ok: false, reason };
  }

  peerVerifier(): IkePeerVerifier {
    const clock = (): number => this.fw.getSystemClockMs();
    const trustAnchors = this.authorities().map(({ caCert }) => caCert);
    return { trustAnchors, clock, verifier: new CertificateVerifier({ trustAnchors, revocationCheck: 'none', clock }), verifyPeer: (certificate, _authorization, chain = []) => this.verified(certificate, chain) };
  }

  sslClientVerifier(): CertificateVerifier {
    const verified = (certificate: X509Certificate, chain: readonly X509Certificate[]): VerificationResult => this.verified(certificate, chain, 'clientAuth');
    return new class extends CertificateVerifier {
      override verify(certificate: X509Certificate, _hostname?: string, chain: readonly X509Certificate[] = []): VerificationResult { return verified(certificate, chain); }
    }({ trustAnchors: this.authorities().map(({ caCert }) => caCert), clock: () => this.fw.getSystemClockMs() });
  }

  private hierarchyOf(certificate: X509Certificate): readonly X509Certificate[] {
    const known = this.authorities().map(({ caCert }) => caCert);
    const found: X509Certificate[] = [];
    for (let member: X509Certificate | undefined = certificate; member !== undefined && !isSelfSigned(member);) {
      const { issuer } = member;
      member = known.find((each) => each.subject === issuer && !found.includes(each));
      if (member !== undefined) found.push(member);
    }
    return found;
  }

  authenticationWith(name: string | undefined, withChain: boolean): IkeCertAuthConfig | undefined {
    const { localCert, localKey } = this.pkiTrustpoints.get(name ?? '') ?? {};
    if (localCert === undefined || localKey === undefined) return undefined;
    return { ...this.peerVerifier(), localCert, localKey, ...(withChain ? { localChain: this.hierarchyOf(localCert) } : {}) };
  }
}

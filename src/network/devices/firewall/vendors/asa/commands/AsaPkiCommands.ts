import type { AsaPkiHost, AsaTrustpointSetting } from '@/cli/vendors/asa/asaPkiFamily';
import type { CommandInteractionPlan, InteractionRuntime, InteractionStep } from '@/shell/interaction/CommandInteraction';
import { bytesToHex } from '@/crypto/encoding';
import { sha1 } from '@/crypto/hash';
import { IPAddress } from '@/network/core/types';
import { encodePublicKeySpki } from '@/network/pki/der/KeyDer';
import { splitDistinguishedName } from '@/network/pki/der/DistinguishedName';
import { publicKeyOf } from '@/network/pki/PkiKeyPair';
import { certToPem } from '@/network/pki/pem';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { certificateFingerprints, displayedSerial, iosDate } from '@/network/devices/router/pki/CertificateDisplay';
import { EC_KEY_SIZES } from '@/network/devices/router/pki/EcKeyPairs';
import { parseEnrollmentUrl } from '@/network/devices/router/pki/PkiEnrollmentClient';
import { requestedFqdn } from '@/network/devices/router/pki/EnrollmentRequest';
import { rsaKeyOf } from '@/network/devices/router/pki/KeyFamilies';
import {
  acceptCaCertificate, clearCrls, exchangeEnrollment, fetchCaCertificate, installSignedCertificate, issueSelfSigned, pastedCaCertificate, requestCrl, requestText, type OfferedCaCertificate, type TrustpointEnrollmentHost,
} from '@/network/devices/router/pki/TrustpointEnrollment';
import type { PkiTrustpoint } from '@/network/devices/router/security/CiscoSecurityConfig';
import { privateKeyToMaterial } from '@/crypto/rsa';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { DEFAULT_EC_KEY, DEFAULT_MODULUS, DEFAULT_RSA_KEY } from '../pki/AsaPki';

export interface PkiShell { enter(mode: string): void; later(run: Promise<string>): string }

const MODULI = [2048, 3072, 4096];
const DEFAULT_CURVE = 384;
const NAME_CEILING = 128;
const NOT_RECEIVED = 'ERROR: receiving Certificate Authority certificate: status = FAIL, cert length = 0';
const ACCEPT = 'Do you accept this certificate? [yes/no]: ';
const REVOCATION: Readonly<Record<string, PkiTrustpoint['revocationCheck']>> = { none: 'none', crl: 'crl', ocsp: 'ocsp', 'crl ocsp': 'crl-then-ocsp', 'ocsp crl': 'crl-or-ocsp' };

const asaDate = (milliseconds: number): string => iosDate(milliseconds).replace('GMT', 'UTC');
const rowsOf = (hex: string): string[] => (hex.match(/.{1,56}/g) ?? []).map((row) => `  ${(row.match(/.{1,8}/g) ?? []).join(' ')}`);
const agreed = (rt: InteractionRuntime, name: string): boolean => /^\s*y/i.test(rt.values.get(name) ?? '');

function attributesOf(certificate: X509Certificate): string {
  return `INFO: Certificate has the following attributes:\nFingerprint:     ${certificateFingerprints(certificate).md5.toLowerCase()}`;
}

export class AsaPkiCommands implements AsaPkiHost {
  private selected?: PkiTrustpoint;

  constructor(private readonly fw: AsaFirewall, private readonly shell: PkiShell) {}

  private get store() { return this.fw.pki(); }

  private get host(): TrustpointEnrollmentHost { return this.store.host(); }

  private named(name: string): PkiTrustpoint | undefined { return this.store.pkiTrustpoints.get(name); }

  generateKey(algorithm: 'rsa' | 'ecdsa', text: string | undefined): string {
    const words = WordCursor.of(text);
    let label = algorithm === 'rsa' ? DEFAULT_RSA_KEY : DEFAULT_EC_KEY;
    let size = algorithm === 'rsa' ? DEFAULT_MODULUS : DEFAULT_CURVE;
    while (!words.done()) {
      if (words.accept('label')) label = words.require((word) => (word.length <= NAME_CEILING ? word : undefined));
      else if (algorithm === 'rsa' && words.accept('modulus')) size = words.require((word) => (MODULI.includes(Number(word)) ? Number(word) : undefined));
      else if (algorithm === 'ecdsa' && words.accept('elliptic-curve')) size = words.require((word) => EC_KEY_SIZES.find((each) => String(each) === word));
      else if (algorithm === 'rsa' && words.accept('general-keys')) continue;
      else words.expect('noconfirm');
    }
    if (algorithm === 'rsa') this.store.generateRsa(label, size);
    else this.store.generateEc(label, EC_KEY_SIZES.find((each) => each === size)!);
    return `INFO: The name for the keys will be: ${label}\nKeypair generation process begin. Please wait...`;
  }

  zeroizeKey(algorithm: 'rsa' | 'ecdsa', text: string | undefined): string {
    const words = WordCursor.of(text);
    let label: string | undefined;
    while (!words.done()) {
      if (words.accept('label')) label = words.take();
      else if (words.accept('default')) label = algorithm === 'rsa' ? DEFAULT_RSA_KEY : DEFAULT_EC_KEY;
      else words.expect('noconfirm');
    }
    const held: readonly { readonly label: string }[] = algorithm === 'rsa' ? this.store.cryptoKeys : this.store.ecKeys;
    if (label !== undefined && !held.some((key) => key.label === label)) return ASA_INVALID_INPUT;
    const keeps = (key: { readonly label: string }): boolean => label !== undefined && key.label !== label;
    if (algorithm === 'rsa') this.store.cryptoKeys = this.store.cryptoKeys.filter(keeps);
    else this.store.ecKeys = this.store.ecKeys.filter(keeps);
    return '';
  }

  showKeys(algorithm: 'rsa' | 'ecdsa'): string {
    const described = (label: string, generatedAtMs: number, size: string, spki: string): string => [
      `Key pair was generated at: ${asaDate(generatedAtMs)}`, `Key name: ${label}`, ' Usage: General Purpose Key', ` ${size}`, ' Storage: config', ' Key Data:', '', ...rowsOf(spki),
    ].join('\n');
    if (algorithm === 'ecdsa') return this.store.ecKeys.map((key) => described(key.label, key.generatedAtMs, `EC Size (bits): ${key.size}`, bytesToHex(encodePublicKeySpki(publicKeyOf(key.privateKey))))).join('\n');
    return this.store.cryptoKeys.flatMap((key) => {
      const pair = rsaKeyOf(this.fw.getName(), key);
      return pair === null ? [] : [described(key.label, key.generatedAtMs, `Modulus Size (bits): ${key.modulus}`, bytesToHex(encodePublicKeySpki(publicKeyOf({ algorithm: 'rsa', material: privateKeyToMaterial(pair.privateKey) }))))];
    }).join('\n');
  }

  trustpoint(name: string, present: boolean): string {
    if (name.length > NAME_CEILING) return ASA_INVALID_INPUT;
    if (!present) {
      if (!this.store.pkiTrustpoints.delete(name)) return ASA_INVALID_INPUT;
      this.fw.siteToSite().apply();
      return '';
    }
    this.selected = this.store.ensurePkiTrustpoint(name);
    this.shell.enter('config-ca-trustpoint');
    return '';
  }

  serialNumber(on: boolean): string { this.selected!.serialNumber = on ? 'included' : 'none'; return ''; }

  setting(which: AsaTrustpointSetting, text: string | undefined): string {
    const trustpoint = this.selected!;
    if (which === 'subject') trustpoint.subjectName = text;
    else if (which === 'fqdn') trustpoint.fqdn = text;
    else if (which === 'password') trustpoint.password = text;
    else if (which === 'keypair') { trustpoint.rsaKeypair = text; trustpoint.ecKeypair = this.store.ecKeys.some(({ label }) => label === text) ? text : undefined; }
    else if (which === 'ipAddress') {
      const address = text === undefined || text === 'none' ? 'none' : IPAddress.tryParse(text);
      if (address === null) return ASA_INVALID_INPUT;
      trustpoint.ipAddress = address;
    } else if (which === 'revocation') {
      const mode = text === undefined ? 'none' : REVOCATION[text];
      if (mode === undefined) return ASA_INVALID_INPUT;
      trustpoint.revocationCheck = mode;
    } else return this.enrollment(trustpoint, text);
    this.fw.siteToSite().apply();
    return '';
  }

  private enrollment(trustpoint: PkiTrustpoint, text: string | undefined): string {
    const url = text?.startsWith('url ') ? text.slice(4) : undefined;
    if (url !== undefined && parseEnrollmentUrl(url) === null) return ASA_INVALID_INPUT;
    trustpoint.source = text === 'terminal' ? 'terminal' : text === 'self' ? 'selfsigned' : undefined;
    trustpoint.enrollmentUrl = url;
    return '';
  }

  lines(): string[] {
    return [...this.store.pkiTrustpoints.values()].flatMap((each) => [
      `crypto ca trustpoint ${each.name}`,
      ...(each.revocationCheck === undefined || each.revocationCheck === 'none' ? [] : [` revocation-check ${Object.entries(REVOCATION).find(([, mode]) => mode === each.revocationCheck)![0]}`]),
      ...(each.source === 'terminal' ? [' enrollment terminal'] : each.source === 'selfsigned' ? [' enrollment self'] : each.enrollmentUrl === undefined ? [] : [` enrollment url ${each.enrollmentUrl}`]),
      ...(each.fqdn === undefined ? [] : [` fqdn ${each.fqdn}`]), ...(each.serialNumber === 'included' ? [' serial-number'] : []),
      ...(each.ipAddress === undefined || each.ipAddress === 'none' ? [] : [` ip-address ${each.ipAddress}`]),
      ...(each.password === undefined ? [] : [` password ${each.password}`]), ...(each.subjectName === undefined ? [] : [` subject-name ${each.subjectName}`]),
      ...(each.rsaKeypair === undefined ? [] : [` keypair ${each.rsaKeypair}`]),
    ]);
  }

  clear(): void { this.store.setAside(); this.fw.siteToSite().apply(); }

  private async offered(trustpoint: PkiTrustpoint): Promise<OfferedCaCertificate> {
    const offer = await fetchCaCertificate(this.host, trustpoint.name);
    return 'refusal' in offer ? { refusal: NOT_RECEIVED } : offer;
  }

  private judged(certificate: X509Certificate, fingerprint: string | undefined): 'matched' | 'mismatch' | 'unknown' {
    if (fingerprint === undefined) return 'unknown';
    const { md5, sha1: long } = certificateFingerprints(certificate);
    return [md5, long].some((each) => each.replace(/\s/g, '').toLowerCase() === fingerprint.toLowerCase()) ? 'matched' : 'mismatch';
  }

  private expected(text: string | undefined): string | undefined {
    const words = WordCursor.of(text);
    const fingerprint = words.accept('fingerprint') ? words.require((word) => (/^[\da-f]+$/i.test(word) ? word : undefined)) : undefined;
    words.accept('nointeractive');
    words.finish();
    return fingerprint;
  }

  authenticate(name: string, text: string | undefined): string {
    const trustpoint = this.named(name);
    const fingerprint = this.expected(text);
    if (trustpoint === undefined || trustpoint.source !== undefined || trustpoint.enrollmentUrl === undefined) return ASA_INVALID_INPUT;
    return this.shell.later(this.offered(trustpoint).then((offer) => {
      if ('refusal' in offer) return offer.refusal;
      const attributes = attributesOf(offer.certificate);
      if (this.judged(offer.certificate, fingerprint) === 'mismatch') return attributes;
      return `${attributes}\n\n${acceptCaCertificate(this.host, trustpoint, offer.certificate)}`;
    }));
  }

  private announcements(trustpoint: PkiTrustpoint): string[] {
    const fqdn = requestedFqdn(this.host, trustpoint);
    return ['% Start certificate enrollment ..', ...(trustpoint.subjectName === undefined ? [] : [`% The subject name in the certificate will be: ${trustpoint.subjectName}`]),
      ...(fqdn === null ? [] : [`% The fully-qualified domain name in the certificate will be: ${fqdn}`]), ...(trustpoint.serialNumber === 'included' ? [`% The serial number in the certificate will be: ${this.host.serialNumber()}`] : [])];
  }

  private ready(name: string): PkiTrustpoint | undefined {
    const trustpoint = this.named(name);
    if (trustpoint === undefined) return undefined;
    if (trustpoint.rsaKeypair !== undefined && trustpoint.ecKeypair === undefined && this.store.rsaKeyFor('signature', trustpoint.rsaKeypair) === undefined) return undefined;
    if (trustpoint.source === 'selfsigned') return trustpoint;
    return trustpoint.caCert !== undefined && (trustpoint.source === 'terminal' || trustpoint.enrollmentUrl !== undefined) ? trustpoint : undefined;
  }

  private async submitted(trustpoint: PkiTrustpoint): Promise<string> {
    const outcome = await exchangeEnrollment(this.host, trustpoint, {});
    if (outcome.kind === 'unreachable') return NOT_RECEIVED.replace(' Certificate Authority', '');
    const sent = '% Certificate request sent to Certificate Authority';
    return outcome.kind === 'granted' ? `${sent}\nThe certificate has been granted by CA!` : outcome.kind === 'pending' ? sent : `${sent}\nThe certificate enrollment request was denied by CA!`;
  }

  enroll(name: string): string {
    const trustpoint = this.ready(name);
    if (trustpoint === undefined) return ASA_INVALID_INPUT;
    const announced = this.announcements(trustpoint).join('\n');
    if (trustpoint.source === 'selfsigned') { issueSelfSigned(this.host, trustpoint, {}); return announced.split('\n').slice(1).join('\n'); }
    if (trustpoint.source === 'terminal') return `${announced}\n${requestText(this.host, trustpoint, {})}`;
    return this.shell.later(this.submitted(trustpoint).then((said) => `${announced}\n${said}`));
  }

  requestCrl(name: string): string {
    if (this.named(name)?.caCert === undefined) return ASA_INVALID_INPUT;
    return this.shell.later(requestCrl(this.host, name));
  }

  exportIdentity(name: string): string {
    const certificate = this.named(name)?.localCert;
    return certificate === undefined ? ASA_INVALID_INPUT : `Exported ${name} follows:\n${certToPem(certificate).trimEnd()}`;
  }

  dialogue(line: string): CommandInteractionPlan | null {
    const [crypto, ca, verb, name = '', kind, ...rest] = line.trim().split(/\s+/);
    if (crypto !== 'crypto' || ca !== 'ca') return null;
    const trustpoint = this.named(name);
    if (trustpoint === undefined || rest.length > 0) return null;
    if (verb === 'import' && kind === 'certificate') {
      return { steps: [...this.pasted('certificate'), { kind: 'run', run: async (rt) => { rt.output(installSignedCertificate(this.host, name, rt.values.get('pasted') ?? '') === null ? 'INFO: Certificate successfully imported' : ASA_INVALID_INPUT); } }] };
    }
    if (kind !== undefined) return null;
    if (verb === 'authenticate') {
      if (trustpoint.source === 'terminal') return { steps: [...this.pasted('CA certificate'), ...this.acceptance(trustpoint, async (pasted) => pastedCaCertificate(pasted), ['% Certificate successfully imported'])] };
      return trustpoint.enrollmentUrl === undefined ? null : { steps: this.acceptance(trustpoint, () => this.offered(trustpoint), []) };
    }
    if (verb !== 'enroll' || trustpoint.source === 'terminal' || this.ready(name) === undefined) return null;
    const self = trustpoint.source === 'selfsigned';
    return {
      steps: [
        { kind: 'output', lines: self ? this.announcements(trustpoint).slice(1) : ['%', ...this.announcements(trustpoint)] },
        this.question(self ? 'Generate Self-Signed Certificate? [yes/no]: ' : 'Request certificate from CA? [yes/no]: ', 'wanted'),
        { kind: 'run', run: async (rt) => { if (agreed(rt, 'wanted')) { if (self) issueSelfSigned(this.host, trustpoint, {}); else rt.output(await this.submitted(trustpoint)); } } },
      ],
    };
  }

  private question(prompt: string, storeAs: string): InteractionStep {
    return { kind: 'text', prompt, storeAs, allowEmpty: true, validate: (answer) => (/^\s*(?:y|yes|n|no)\s*$/i.test(answer) ? { valid: true } : { valid: false, errorMessage: "% Please answer 'yes' or 'no'." }) };
  }

  private pasted(what: string): InteractionStep[] {
    return [
      { kind: 'output', lines: [`Enter the base 64 encoded ${what}.`, 'End with a blank line or the word "quit" on a line by itself'] },
      { kind: 'collect', prompt: '', storeAs: 'pasted', accept: (line, accumulated) => (line.trim() === 'quit' || line.trim() === '' ? { done: true, body: accumulated.join('\n') } : { done: false }) },
    ];
  }

  private acceptance(trustpoint: PkiTrustpoint, obtain: (pasted: string) => Promise<OfferedCaCertificate>, closing: readonly string[]): InteractionStep[] {
    let offered: X509Certificate | undefined;
    return [
      { kind: 'run', run: async (rt) => {
        const offer = await obtain(rt.values.get('pasted') ?? '');
        if ('refusal' in offer) { rt.output(offer.refusal.startsWith('ERROR') ? offer.refusal : ASA_INVALID_INPUT); return; }
        offered = offer.certificate;
        rt.output(attributesOf(offered));
      } },
      { kind: 'branch', to: () => (offered === undefined ? 'over' : null) },
      this.question(ACCEPT, 'accepted'),
      { kind: 'run', run: async (rt) => { if (agreed(rt, 'accepted')) rt.output(['', acceptCaCertificate(this.host, trustpoint, offered!), ...closing].join('\n')); } },
      { kind: 'label', name: 'over' },
    ];
  }

  private chosen(name: string | undefined): readonly PkiTrustpoint[] | undefined {
    if (name === undefined) return [...this.store.pkiTrustpoints.values()];
    const one = this.named(name);
    return one === undefined ? undefined : [one];
  }

  showCertificates(name: string | undefined): string {
    const chosen = this.chosen(name);
    if (chosen === undefined) return ASA_INVALID_INPUT;
    return chosen.flatMap((trustpoint) => [
      ...(trustpoint.localCert === undefined ? [] : [this.described(trustpoint.localCert, 'Certificate', trustpoint.name)]), ...(trustpoint.caCert === undefined ? [] : [this.described(trustpoint.caCert, 'CA Certificate', trustpoint.name)]),
    ]).join('\n\n');
  }

  private described(certificate: X509Certificate, title: string, associated: string): string {
    const named = (distinguished: string): string[] => splitDistinguishedName(distinguished).map(({ type, value }) => `    ${type.toLowerCase()}=${value}`);
    const spki = encodePublicKeySpki(certificate.publicKey);
    return [title, '  Status: Available', `  Certificate Serial Number: ${displayedSerial(certificate.serialNumber)}`, `  Certificate Usage: ${title === 'Certificate' ? 'General Purpose' : 'Signature'}`,
      `  Public Key Type: ${certificate.publicKey.algorithm === 'rsa' ? 'RSA' : 'ECDSA'}`, `  Signature Algorithm: ${certificate.signatureAlgorithm}`, '  Issuer Name:', ...named(certificate.issuer), '  Subject Name:', ...named(certificate.subject),
      ...(certificate.extensions?.crlDistributionPoints?.length ? ['  CRL Distribution Points:', ...certificate.extensions.crlDistributionPoints.map((point, at) => `    [${at + 1}]  ${point}`)] : []),
      '  Validity Date:', `    start date: ${asaDate(certificate.notBefore)}`, `    end   date: ${asaDate(certificate.notAfter)}`, '  Storage: config', `  Associated Trustpoints: ${associated}`,
      '  Public Key Hashes:', `    SHA1 PublicKeyInfo hash: ${bytesToHex(sha1(spki))}`].join('\n');
  }

  showTrustpoints(name: string | undefined): string {
    const chosen = this.chosen(name);
    if (chosen === undefined) return ASA_INVALID_INPUT;
    return chosen.map(({ name: title, caCert }) => [`Trustpoint ${title}:`, ...(caCert === undefined ? ['    Not authenticated.'] : ['    Subject Name:', ...splitDistinguishedName(caCert.subject).map(({ type, value }) => `        ${type}=${value}`), `    Serial Number: ${displayedSerial(caCert.serialNumber)}`, '    CA Certificate configured.'])].join('\n')).join('\n');
  }

  showCrls(name: string | undefined): string {
    const chosen = this.chosen(name);
    if (chosen === undefined) return ASA_INVALID_INPUT;
    return chosen.flatMap(({ name: associated, crl, crlOrigin }) => (crl === undefined ? [] : ['CRL Issuer Name:', `    ${crl.issuer}`, `    LastUpdate: ${asaDate(crl.thisUpdate)}`, `    NextUpdate: ${asaDate(crl.nextUpdate)}`,
      ...(crlOrigin === undefined ? [] : ['    Retrieved from CRL Distribution Point:', `      ${crlOrigin}`]), `    Associated Trustpoints: ${associated}`])).join('\n');
  }

  clearCrls(name: string | undefined): string {
    const chosen = this.chosen(name);
    if (chosen === undefined) return ASA_INVALID_INPUT;
    if (name === undefined) clearCrls(this.host);
    for (const trustpoint of chosen) trustpoint.crl = trustpoint.crlOrigin = undefined;
    this.fw.siteToSite().apply();
    return '';
  }
}

import type { AsaPkiHost, AsaTrustpointSetting } from '@/cli/vendors/asa/asaPkiFamily';
import type { CommandInteractionPlan, InteractionRuntime, InteractionStep } from '@/shell/interaction/CommandInteraction';
import { base64ToBytes, bytesToBase64, bytesToHex } from '@/crypto/encoding';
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
import {
  acceptCaCertificate, clearCrls, exchangeEnrollment, fetchCaCertificate, installSignedCertificate, issueSelfSigned, pastedCaCertificate, requestCrl, requestText, type OfferedCaCertificate, type TrustpointEnrollmentHost,
} from '@/network/devices/router/pki/TrustpointEnrollment';
import { identityPkcs12, parseTrustpointPkcs12 } from '@/network/devices/router/pki/TrustpointPem';
import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { ecKeySizeOf } from '@/network/devices/router/pki/EcKeyPairs';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { certificateChainLines, CertificateReading, hasSerial } from '../pki/AsaCertificateChain';
import { DEFAULT_KEYS, DEFAULT_MODULUS, type AsaKeyAlgorithm } from '../pki/AsaPki';
import type { AsaTrustpoint, RevocationMethod } from '../pki/AsaRevocation';
import { AsaRevocationCommands, revocationLines } from './AsaRevocationCommands';
import { AsaTrustpoolCommands } from './AsaTrustpoolCommands';

export interface PkiShell { enter(mode: string): void; later(run: Promise<string>): string }

const MODULI = [2048, 3072, 4096];
const DEFAULT_CURVE = 384;
const NAME_CEILING = 128;
const NOT_RECEIVED = 'ERROR: receiving Certificate Authority certificate: status = FAIL, cert length = 0';
const ACCEPT = 'Do you accept this certificate? [yes/no]: ';
const METHODS: readonly RevocationMethod[] = ['crl', 'ocsp', 'none'];
const EDWARDS_BITS = 256;
const PKCS12_READ = 'INFO: Import PKCS12 operation completed successfully';
const PKCS12_REFUSED = 'ERROR: Import PKCS12 operation failed';
const BASE64_ROW = /.{1,64}/g;
const PASTE_ENDS = 'End with a blank line or the word "quit" on a line by itself';
const BANNER = /-----[^-]*-----/g;

const sizeWords = (key: PkiPrivateKey, modulus: number | undefined): string => (key.algorithm === 'rsa' ? `Modulus Size (bits): ${modulus}` : key.algorithm === 'ecdsa' ? `EC Size (bits): ${ecKeySizeOf(key)}` : `EdDSA Size (bits): ${EDWARDS_BITS}`);

const asaDate = (milliseconds: number): string => iosDate(milliseconds).replace('GMT', 'UTC');
const rowsOf = (hex: string): string[] => (hex.match(/.{1,56}/g) ?? []).map((row) => `  ${(row.match(/.{1,8}/g) ?? []).join(' ')}`);
const agreed = (rt: InteractionRuntime, name: string): boolean => /^\s*y/i.test(rt.values.get(name) ?? '');

function attributesOf(certificate: X509Certificate): string {
  return `INFO: Certificate has the following attributes:\nFingerprint:     ${certificateFingerprints(certificate).md5.toLowerCase()}`;
}

export class AsaPkiCommands implements AsaPkiHost {
  private selected?: AsaTrustpoint;
  private reading?: (line: string) => string | null;
  readonly revocation: AsaRevocationCommands;
  readonly trustpool: AsaTrustpoolCommands;

  constructor(private readonly fw: AsaFirewall, private readonly shell: PkiShell) {
    this.revocation = new AsaRevocationCommands(fw, () => this.selected!, (mode) => { shell.enter(mode); });
    this.trustpool = new AsaTrustpoolCommands(fw, (run) => shell.later(run), (certificate) => this.described(certificate, 'CA Certificate', undefined));
  }

  read(line: string): string | undefined {
    if (this.reading === undefined) return undefined;
    const outcome = this.reading(line);
    if (outcome === null) return '';
    this.reading = undefined;
    return outcome;
  }

  private get store() { return this.fw.pki(); }

  private get host(): TrustpointEnrollmentHost { return this.store.host(); }

  private named(name: string): AsaTrustpoint | undefined { return this.store.pkiTrustpoints.get(name); }

  generateKey(algorithm: AsaKeyAlgorithm, text: string | undefined): string {
    const words = WordCursor.of(text);
    let label = DEFAULT_KEYS[algorithm];
    let size = algorithm === 'rsa' ? DEFAULT_MODULUS : DEFAULT_CURVE;
    while (!words.done()) {
      if (words.accept('label')) label = words.require((word) => (word.length <= NAME_CEILING ? word : undefined));
      else if (algorithm === 'rsa' && words.accept('modulus')) size = words.require((word) => (MODULI.includes(Number(word)) ? Number(word) : undefined));
      else if (algorithm === 'ecdsa' && words.accept('elliptic-curve')) size = words.require((word) => EC_KEY_SIZES.find((each) => String(each) === word));
      else if (algorithm === 'rsa' && words.accept('general-keys')) continue;
      else if (algorithm === 'eddsa' && words.accept('edwards-curve')) words.require((word) => (word.toLowerCase() === 'ed25519' ? word : undefined));
      else words.expect('noconfirm');
    }
    this.store.generate(algorithm, label, size);
    this.fw.applySshAlgorithms();
    return `INFO: The name for the keys will be: ${label}\nKeypair generation process begin. Please wait...`;
  }

  zeroizeKey(algorithm: AsaKeyAlgorithm, text: string | undefined): string {
    const words = WordCursor.of(text);
    let label: string | undefined;
    while (!words.done()) {
      if (words.accept('label')) label = words.take();
      else if (words.accept('default')) label = DEFAULT_KEYS[algorithm];
      else words.expect('noconfirm');
    }
    if (label !== undefined && !this.store.pairs(algorithm).some((key) => key.label === label)) return ASA_INVALID_INPUT;
    this.store.forgetKeys(algorithm, label);
    this.fw.applySshAlgorithms();
    return '';
  }

  showKeys(algorithm: AsaKeyAlgorithm): string {
    return this.store.pairs(algorithm).map(({ label, generatedAtMs, privateKey }) => [
      `Key pair was generated at: ${asaDate(generatedAtMs)}`, `Key name: ${label}`, ' Usage: General Purpose Key', ` ${sizeWords(privateKey, this.store.rsaKeyFor('signature', label)?.modulus)}`,
      ' Storage: config', ' Key Data:', '', ...rowsOf(bytesToHex(encodePublicKeySpki(publicKeyOf(privateKey)))),
    ].join('\n')).join('\n');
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
    else if (which === 'keypair') { trustpoint.rsaKeypair = text; trustpoint.ecKeypair = [...this.store.ecKeys, ...this.store.edKeys].some(({ label }) => label === text) ? text : undefined; }
    else if (which === 'ipAddress') {
      const address = text === undefined || text === 'none' ? 'none' : IPAddress.tryParse(text);
      if (address === null) return ASA_INVALID_INPUT;
      trustpoint.ipAddress = address;
    } else if (which === 'revocation') {
      const typed = (text ?? 'none').split(/\s+/);
      const methods = METHODS.filter((method) => typed.includes(method));
      if (methods.length !== typed.length || (typed.includes('none') && typed[typed.length - 1] !== 'none')) return ASA_INVALID_INPUT;
      trustpoint.methods = typed as RevocationMethod[];
      trustpoint.revocationCheck = methods.includes('crl') ? 'crl' : 'none';
    } else return this.enrollment(trustpoint, text);
    this.fw.siteToSite().apply();
    return '';
  }

  private enrollment(trustpoint: AsaTrustpoint, text: string | undefined): string {
    const url = text?.startsWith('url ') ? text.slice(4) : undefined;
    if (url !== undefined && parseEnrollmentUrl(url) === null) return ASA_INVALID_INPUT;
    trustpoint.source = text === 'terminal' ? 'terminal' : text === 'self' ? 'selfsigned' : undefined;
    trustpoint.enrollmentUrl = url;
    return '';
  }

  lines(): string[] {
    const trustpoints = [...this.store.pkiTrustpoints.values()];
    return [...trustpoints.flatMap((each) => [
      `crypto ca trustpoint ${each.name}`,
      ...(each.methods[0] === 'none' ? [] : [` revocation-check ${each.methods.join(' ')}`]),
      ...(each.source === 'terminal' ? [' enrollment terminal'] : each.source === 'selfsigned' ? [' enrollment self'] : each.enrollmentUrl === undefined ? [] : [` enrollment url ${each.enrollmentUrl}`]),
      ...(each.fqdn === undefined ? [] : [` fqdn ${each.fqdn}`]), ...(each.serialNumber === 'included' ? [' serial-number'] : []),
      ...(each.ipAddress === undefined || each.ipAddress === 'none' ? [] : [` ip-address ${each.ipAddress}`]),
      ...(each.password === undefined ? [] : [` password ${each.password}`]), ...(each.subjectName === undefined ? [] : [` subject-name ${each.subjectName}`]),
      ...(each.rsaKeypair === undefined ? [] : [` keypair ${each.rsaKeypair}`]), ...revocationLines(each),
    ]), ...this.revocation.mapLines(), ...trustpoints.flatMap(certificateChainLines)];
  }

  clear(): void { this.store.setAside(); this.fw.siteToSite().apply(); }

  private async offered(trustpoint: AsaTrustpoint): Promise<OfferedCaCertificate> {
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

  private announcements(trustpoint: AsaTrustpoint): string[] {
    const fqdn = requestedFqdn(this.host, trustpoint);
    return ['% Start certificate enrollment ..', ...(trustpoint.subjectName === undefined ? [] : [`% The subject name in the certificate will be: ${trustpoint.subjectName}`]),
      ...(fqdn === null ? [] : [`% The fully-qualified domain name in the certificate will be: ${fqdn}`]), ...(trustpoint.serialNumber === 'included' ? [`% The serial number in the certificate will be: ${this.host.serialNumber()}`] : [])];
  }

  private ready(name: string): AsaTrustpoint | undefined {
    const trustpoint = this.named(name);
    if (trustpoint === undefined) return undefined;
    if (trustpoint.rsaKeypair !== undefined && trustpoint.ecKeypair === undefined && this.store.rsaKeyFor('signature', trustpoint.rsaKeypair) === undefined) return undefined;
    if (trustpoint.source === 'selfsigned') return trustpoint;
    return trustpoint.caCert !== undefined && (trustpoint.source === 'terminal' || trustpoint.enrollmentUrl !== undefined) ? trustpoint : undefined;
  }

  private async submitted(trustpoint: AsaTrustpoint): Promise<string> {
    const outcome = await exchangeEnrollment(this.host, trustpoint, {});
    if (outcome.kind === 'unreachable') return NOT_RECEIVED.replace(' Certificate Authority', '');
    const sent = '% Certificate request sent to Certificate Authority';
    return outcome.kind === 'granted' ? `${sent}\nThe certificate has been granted by CA!` : outcome.kind === 'pending' ? sent : `${sent}\nThe certificate enrollment request was denied by CA!`;
  }

  enroll(name: string): string {
    const trustpoint = this.ready(name);
    if (trustpoint === undefined) return ASA_INVALID_INPUT;
    const announced = this.announcements(trustpoint).join('\n');
    this.ensureKey(trustpoint);
    if (trustpoint.source === 'selfsigned') { issueSelfSigned(this.host, trustpoint, {}); return announced.split('\n').slice(1).join('\n'); }
    if (trustpoint.source === 'terminal') return `${announced}\n${requestText(this.host, trustpoint, {})}`;
    return this.shell.later(this.submitted(trustpoint).then((said) => `${announced}\n${said}`));
  }

  private ensureKey({ rsaKeypair }: AsaTrustpoint): void {
    if (rsaKeypair !== undefined || this.store.rsaKeyFor('signature') !== undefined) return;
    this.store.generate('rsa', DEFAULT_KEYS.rsa, DEFAULT_MODULUS);
    this.fw.applySshAlgorithms();
  }

  requestCrl(name: string): string {
    if (this.named(name)?.caCert === undefined) return ASA_INVALID_INPUT;
    return this.shell.later(requestCrl(this.host, name));
  }

  exportIdentity(name: string): string {
    const certificate = this.named(name)?.localCert;
    return certificate === undefined ? ASA_INVALID_INPUT : `Exported ${name} follows:\n${certToPem(certificate).trimEnd()}`;
  }

  exportPkcs12(name: string, phrase: string): string {
    const { localCert, localKey, caCert } = this.named(name) ?? {};
    if (localCert === undefined || localKey === undefined) return ASA_INVALID_INPUT;
    return ['Exported pkcs12 follows:', '-----BEGIN PKCS12-----', ...bytesToBase64(identityPkcs12(name, localCert, localKey, caCert, phrase)).match(BASE64_ROW)!, '-----END PKCS12-----'].join('\n');
  }

  private importPkcs12(name: string, phrase: string, pasted: string): string {
    const trustpoint = this.named(name)!;
    let bytes: Uint8Array;
    try { bytes = base64ToBytes(pasted.replace(BANNER, '').replace(/\s+/g, '')); } catch { return PKCS12_REFUSED; }
    const imported = parseTrustpointPkcs12(bytes, phrase);
    if (imported.error !== undefined || imported.localKey === undefined) return PKCS12_REFUSED;
    this.store.keep(name, imported.localKey);
    trustpoint.rsaKeypair = name;
    trustpoint.ecKeypair = imported.localKey.algorithm === 'rsa' ? undefined : name;
    this.store.hold(trustpoint, imported);
    return PKCS12_READ;
  }

  importPasted(name: string, kind: 'certificate' | 'pkcs12', phrase: string | undefined): string {
    if (this.named(name) === undefined) return ASA_INVALID_INPUT;
    const lines: string[] = [];
    this.reading = (line) => {
      if (line.trim() !== 'quit' && line.trim() !== '') { lines.push(line); return null; }
      return this.received(name, kind, phrase, lines.join('\n'));
    };
    return `Enter the base 64 encoded ${kind}.\n${PASTE_ENDS}`;
  }

  private received(name: string, kind: 'certificate' | 'pkcs12', phrase: string | undefined, pasted: string): string {
    if (kind === 'pkcs12') return this.importPkcs12(name, phrase!, pasted);
    return installSignedCertificate(this.host, name, pasted) === null ? 'INFO: Certificate successfully imported' : ASA_INVALID_INPUT;
  }

  openChain(name: string): string {
    const trustpoint = this.named(name);
    if (trustpoint === undefined) return ASA_INVALID_INPUT;
    this.selected = trustpoint;
    this.shell.enter('config-cert-chain');
    return '';
  }

  chainCertificate(serial: string, authority: boolean): string {
    if (!/^[\da-f]+$/i.test(serial)) return ASA_INVALID_INPUT;
    const trustpoint = this.selected!;
    const reading = new CertificateReading(serial, authority);
    this.reading = (line) => {
      const read = reading.take(line);
      if (read === 'more') return null;
      if (read === 'unreadable') return ASA_INVALID_INPUT;
      this.store.hold(trustpoint, authority ? { caCert: read } : { localCert: read });
      return '';
    };
    return '';
  }

  forgetCertificate(serial: string): string {
    const trustpoint = this.selected!;
    if (hasSerial(trustpoint.localCert, serial)) trustpoint.localCert = trustpoint.localKey = undefined;
    else if (hasSerial(trustpoint.caCert, serial)) trustpoint.caCert = trustpoint.crl = trustpoint.crlOrigin = undefined;
    else return ASA_INVALID_INPUT;
    this.fw.siteToSite().apply();
    return '';
  }

  clearSection(section: string): boolean {
    if (section === 'certificate map') this.store.certificateMaps = [];
    else if (section === '' || section === 'trustpoint') this.clear();
    else return false;
    this.fw.siteToSite().apply();
    return true;
  }

  sshHostKey(type: AsaKeyAlgorithm | undefined): string {
    this.fw.runningState().sshHostKeyType = type ?? null;
    this.fw.applySshAlgorithms();
    return '';
  }

  dialogue(line: string): CommandInteractionPlan | null {
    const [crypto, ca, verb, name = '', kind, ...rest] = line.trim().split(/\s+/);
    if (crypto !== 'crypto' || ca !== 'ca') return null;
    const trustpoint = this.named(name);
    if (rest[rest.length - 1] === 'nointeractive') rest.pop();
    if (trustpoint === undefined) return null;
    if (verb === 'import' && (kind === 'certificate' || kind === 'pkcs12') && rest.length === (kind === 'pkcs12' ? 1 : 0)) {
      return { steps: [...this.pasted(kind), { kind: 'run', run: async (rt) => { rt.output(this.received(name, kind, rest[0], rt.values.get('pasted') ?? '')); } }] };
    }
    if (rest.length > 0) return null;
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
        { kind: 'run', run: async (rt) => { if (agreed(rt, 'wanted')) { this.ensureKey(trustpoint); if (self) issueSelfSigned(this.host, trustpoint, {}); else rt.output(await this.submitted(trustpoint)); } } },
      ],
    };
  }

  private question(prompt: string, storeAs: string): InteractionStep {
    return { kind: 'text', prompt, storeAs, allowEmpty: true, validate: (answer) => (/^\s*(?:y|yes|n|no)\s*$/i.test(answer) ? { valid: true } : { valid: false, errorMessage: "% Please answer 'yes' or 'no'." }) };
  }

  private pasted(what: string): InteractionStep[] {
    return [
      { kind: 'output', lines: [`Enter the base 64 encoded ${what}.`, PASTE_ENDS] },
      { kind: 'collect', prompt: '', storeAs: 'pasted', accept: (line, accumulated) => (line.trim() === 'quit' || line.trim() === '' ? { done: true, body: accumulated.join('\n') } : { done: false }) },
    ];
  }

  private acceptance(trustpoint: AsaTrustpoint, obtain: (pasted: string) => Promise<OfferedCaCertificate>, closing: readonly string[]): InteractionStep[] {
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

  private chosen(name: string | undefined): readonly AsaTrustpoint[] | undefined {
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

  private described(certificate: X509Certificate, title: string, associated: string | undefined): string {
    const named = (distinguished: string): string[] => splitDistinguishedName(distinguished).map(({ type, value }) => `    ${type.toLowerCase()}=${value}`);
    const spki = encodePublicKeySpki(certificate.publicKey);
    return [title, '  Status: Available', `  Certificate Serial Number: ${displayedSerial(certificate.serialNumber)}`, `  Certificate Usage: ${title === 'Certificate' ? 'General Purpose' : 'Signature'}`,
      `  Public Key Type: ${certificate.publicKey.algorithm === 'rsa' ? 'RSA' : certificate.publicKey.algorithm === 'ecdsa' ? 'ECDSA' : 'EdDSA'}`, `  Signature Algorithm: ${certificate.signatureAlgorithm}`, '  Issuer Name:', ...named(certificate.issuer), '  Subject Name:', ...named(certificate.subject),
      ...(certificate.extensions?.crlDistributionPoints?.length ? ['  CRL Distribution Points:', ...certificate.extensions.crlDistributionPoints.map((point, at) => `    [${at + 1}]  ${point}`)] : []),
      '  Validity Date:', `    start date: ${asaDate(certificate.notBefore)}`, `    end   date: ${asaDate(certificate.notAfter)}`, ...(associated === undefined ? [] : ['  Storage: config', `  Associated Trustpoints: ${associated}`]),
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

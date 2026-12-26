import { serialDigits, writtenSerial } from './SerialFile';
import { bytesToFileText, bytesToHex, bytesToUtf8 } from '@/crypto/encoding';
import { strerror } from '@/network/core/Errno';
import { CertificateRevocationList, type RevokedEntry } from '@/network/pki/CertificateRevocationList';
import { verifyCertificateRequest } from '@/network/pki/CertificateSigningRequest';
import { children, der, oidValue, parseDer, TAG, type DerNode } from '@/network/pki/der/Asn1';
import { reasonFromCode } from '@/network/pki/der/CrlDer';
import { requestExtensionNodes, requestSubjectNode } from '@/network/pki/der/CsrDer';
import { attributeTypeNamed, decodeName, encodeName, renderDistinguishedName, type NameAttribute } from '@/network/pki/der/DistinguishedName';
import { compatibleName, embeddedName, nameStyleFrom, type NamePrintingStyle } from '@/network/pki/der/NamePrinting';
import { objectByText, objectLongName } from '@/network/pki/der/objectIdentifiers';
import { canonicalSerial, encodeCertificate, subjectNameDerOf, tbsBytesOf, type ExtensionNode } from '@/network/pki/der/X509Der';
import { privateKeyPairsWith } from '@/network/pki/keyPairing';
import { certToPem, crlToPem, pemToCsr } from '@/network/pki/pem';
import { PkiKeyPair, type PkiPrivateKey, type PkiPublicKey } from '@/network/pki/PkiKeyPair';
import { signatureScheme } from '@/network/pki/signatureAlgorithms';
import { signCertificate, type AdditionalExtension, type X509Certificate } from '@/network/pki/X509Certificate';
import { CertificateIndex, isYes, rotatedWrite, timeFromText, utcTimeText, type IndexEntry } from './CertificateIndex';
import { CommandRefusal, CommandSession, resultOf } from './CommandSession';
import { chosenSignatureAlgorithm, verificationParameterRefusal } from './OpenSslCertificateSigning';
import { certificateText, textViewFrom, type TextView } from './OpenSslCertificateText';
import { createConfiguredObjects } from './ConfiguredObjects';
import { configString, parseOpensslConfig, readConfiguration, type ConfigFile } from './OpenSslConfig';
import { OPENSSL_DEFAULT_CONFIG } from './OpenSslConfigFile';
import { keyMismatchErrors, noStartLine, openFailed, printErrors, withErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost, OpenSslResult } from './OpenSslHost';
import { finishWith, outputRefusal, readInputText } from './OpenSslIo';
import { inputPem, loadCertificate, loadPrivateKey, passPhraseFailure, passPhraseSource } from './OpenSslKeys';
import { header, HELP_OPTION, option, parameters, parseCommandLine, parseLong, PROVIDER_OPTIONS, RANDOM_OPTIONS, section, type CommandLine, type OptionTable } from './OpenSslOptions';
import { compatibleCertificateText } from './OpenSslPkcs7';
import { UNKNOWN_OBJECT_NAME } from './ExtensionSyntax';
import { nameFromOption } from './OpenSslSubject';
import { dateStyleFrom } from './OpenSslText';
import {
  certificateRequestText, copiedExtensions, isExtensionCopying, sectionExtensions, serialFrom, UNKNOWN_SIGNATURE_ALGORITHM, type ExtensionCopying,
} from './OpenSslX509';
import { decodeSpkac, spkacIsValid, type SignedPublicKey } from './Spkac';
import { buildExtensions, typedExtensions, withKeyIdentifiers, type ExtensionContext } from './X509v3Config';

export const CA_OPTIONS: OptionTable = {
  prog: 'ca',
  entries: [
    header('Usage: %s [options] [certreq...]\n'),
    section('General'), HELP_OPTION, option('verbose', '-', 'Verbose output during processing'), option('outdir', '/', 'Where to put output cert'),
    option('in', '<', 'The input cert request(s)'), option('inform', 'F', 'CSR input format (DER or PEM); default PEM'),
    option('infiles', '-', 'The last argument, requests to process'), option('out', '>', 'Where to put the output file(s)'),
    option('dateopt', 's', 'Datetime format used for printing. (rfc_822/iso_8601). Default is rfc_822.'),
    option('notext', '-', 'Do not print the generated certificate'), option('batch', '-', "Don't ask questions"),
    option('msie_hack', '-', 'msie modifications to handle all Universal Strings'),
    option('ss_cert', '<', 'File contains a self signed cert to sign'), option('spkac', '<', 'File contains DN and signed public key and challenge'),
    option('engine', 's', 'Use engine, possibly a hardware device'),
    section('Configuration'), option('config', 's', 'A config file'), option('name', 's', 'The particular CA definition to use'),
    option('section', 's', 'An alias for -name'), option('policy', 's', "The CA 'policy' to support"),
    section('Certificate'), option('subj', 's', "Use arg instead of request's subject"),
    option('utf8', '-', 'Input characters are UTF8; default ASCII'),
    option('create_serial', '-', 'If reading serial fails, create a new random serial'),
    option('rand_serial', '-', 'Always create a random serial; do not store it'),
    option('multivalue-rdn', '-', 'Deprecated; multi-valued RDNs support is always on.'), option('startdate', 's', 'Cert notBefore, YYMMDDHHMMSSZ'),
    option('enddate', 's', 'YYMMDDHHMMSSZ cert notAfter (overrides -days)'), option('days', 'p', 'Number of days to certify the cert for'),
    option('extensions', 's', 'Extension section (override value in config file)'),
    option('extfile', '<', 'Configuration file with X509v3 extensions to add'), option('preserveDN', '-', "Don't re-order the DN"),
    option('noemailDN', '-', "Don't add the EMAIL field to the DN"),
    section('Signing'), option('md', 's', 'Digest to use, such as sha256'), option('keyfile', 's', 'The CA private key'),
    option('keyform', 'f', 'Private key file format (ENGINE, other values ignored)'),
    option('passin', 's', 'Key and cert input file pass phrase source'),
    option('key', 's', 'Key to decrypt the private key or cert files if encrypted. Better use -passin'), option('cert', '<', 'The CA cert'),
    option('certform', 'F', 'Certificate input format (DER/PEM/P12); has no effect'),
    option('selfsign', '-', 'Sign a cert with the key associated with it'), option('sigopt', 's', 'Signature parameter in n:v form'),
    option('vfyopt', 's', 'Verification parameter in n:v form'),
    section('Revocation'), option('gencrl', '-', 'Generate a new CRL'),
    option('valid', 's', 'Add a Valid(not-revoked) DB entry about a cert (given in file)'),
    option('status', 's', 'Shows cert status given the serial number'), option('updatedb', '-', 'Updates db for expired cert'),
    option('crlexts', 's', 'CRL extension section (override value in config file)'), option('crl_reason', 's', 'revocation reason'),
    option('crl_hold', 's', 'the hold instruction, an OID. Sets revocation reason to certificateHold'),
    option('crl_compromise', 's', 'sets compromise time to val and the revocation reason to keyCompromise'),
    option('crl_CA_compromise', 's', 'sets compromise time to val and the revocation reason to CACompromise'),
    option('crl_lastupdate', 's', 'Sets the CRL lastUpdate time to val (YYMMDDHHMMSSZ or YYYYMMDDHHMMSSZ)'),
    option('crl_nextupdate', 's', 'Sets the CRL nextUpdate time to val (YYMMDDHHMMSSZ or YYYYMMDDHHMMSSZ)'),
    option('crldays', 'p', 'Days until the next CRL is due'), option('crlhours', 'p', 'Hours until the next CRL is due'),
    option('crlsec', 'p', 'Seconds until the next CRL is due'), option('revoke', '<', 'Revoke a cert (given in file)'), ...RANDOM_OPTIONS,
    ...PROVIDER_OPTIONS, parameters, option('certreq', '', 'Certificate requests to be signed (optional)'),
  ],
};

const DAY_MS = 86_400_000;
const REASONS: readonly string[] = [
  'unspecified', 'keyCompromise', 'CACompromise', 'affiliationChanged', 'superseded', 'cessationOfOperation', 'certificateHold', 'removeFromCRL',
];
const PSEUDO_REASONS: readonly string[] = ['holdInstruction', 'keyTime', 'CAkeyTime'];
const REASON_KINDS = ['crl_reason', 'crl_hold', 'crl_compromise', 'crl_CA_compromise'];
const TYPE_NAMES: Readonly<Record<string, string>> = { V: 'Valid', R: 'Revoked', E: 'Expired', S: 'Suspended' };
const INVALIDITY_DATE = '2.5.29.24';
const HOLD_INSTRUCTION = '2.5.29.23';
const EMAIL_ADDRESS = '1.2.840.113549.1.9.1';
const FULL_YEAR_TIME = /^\d{14}(\.\d+)?Z$/;

const VALUE_KINDS: Readonly<Record<number, string>> = { 0x13: 'PRINTABLE', 0x14: 'T61STRING', 0x16: 'IA5STRING', 0x1c: 'UNIVERSALSTRING' };

interface NameEntry { readonly oid: string; readonly value: DerNode }

const entriesOf = (name: DerNode): NameEntry[] => children(name).flatMap((set) => children(set).map((pair) => {
  const [oid, value] = children(pair);
  return { oid: oidValue(oid), value };
}));

const nameOf = (entries: readonly NameEntry[]): DerNode =>
  parseDer(der.sequence(...entries.map(({ oid, value }) => der.set(der.sequence(der.oid(oid), value.raw)))));

const sameString = (left: DerNode, right: DerNode): boolean => bytesToHex(left.raw) === bytesToHex(right.raw);

function printableValue({ content }: DerNode): string {
  return Array.from(content, (byte) => {
    if (byte >= 0x20 && byte <= 0x7e) return String.fromCharCode(byte);
    return (byte & 0x80) !== 0 ? `\\0x${`FFFFFF${byte.toString(16).toUpperCase()}`}` : `^${String.fromCharCode(byte + 0x40)}`;
  }).join('');
}

function subjectLine({ oid, value }: NameEntry): string {
  const kind = VALUE_KINDS[value.tag] ?? `ASN.1 ${String(value.tag).padStart(2)}`;
  return `${objectLongName(oid).padEnd(22)}:${kind}:'${printableValue(value)}'`;
}

interface Request { readonly name: DerNode; readonly publicKey: PkiPublicKey; readonly extensions: readonly ExtensionNode[] }
interface Validity { readonly notBefore: number; readonly notAfter: number; readonly days: number }
interface Issuance {
  readonly policy: readonly (readonly [string, string])[];
  readonly validity: Validity;
  readonly extensionConfig: ConfigFile;
  readonly extensionSection: string | undefined;
  readonly fromExtensionFile: boolean;
}

class AuthoritySession extends CommandSession {
  private readonly config: ConfigFile;
  private readonly section: string;
  private readonly answers: string[];
  private key!: PkiPrivateKey;
  private authority: X509Certificate | null = null;
  private index!: CertificateIndex;
  private digest: string | null = null;
  private serial = 0n;
  private readonly queue: QueuedError[] = [];

  constructor(private readonly host: OpenSslHost, private readonly line: CommandLine, private readonly requests: readonly string[] | null) {
    super();
    const path = line.value('config') ?? host.environmentVariable?.('OPENSSL_CONF') ?? OPENSSL_DEFAULT_CONFIG;
    this.say(`Using configuration from ${path}`);
    this.config = this.obtained(readConfiguration(host, 'ca', path));
    this.section = line.value(line.lastOf(['name', 'section']) ?? 'name') ?? this.required('default_ca', 'ca');
    const objects = createConfiguredObjects(host, this.config);
    if (objects !== null) this.refuse(objects.message, printErrors(host, objects.errors));
    this.answers = (host.stdin() ?? '').split(/(?<=\n)/).filter((answer) => answer !== '');
  }

  private setting(name: string, section = this.section): string | undefined {
    return configString(this.config, section, name);
  }

  private optional(name: string): string | undefined {
    const value = this.setting(name);
    if (value === undefined) this.queue.push(missingValue(this.section, name));
    return value;
  }

  private required(name: string, section = this.section): string {
    const value = this.setting(name, section);
    return value ?? this.refuse(withErrors(this.host, `variable lookup failed for ${section}::${name}`, [...this.queue, missingValue(section, name)]));
  }

  private failed(...texts: readonly string[]): never {
    return this.refuse(...texts, withErrors(this.host, '', this.queue));
  }

  private get verbose(): boolean {
    return this.line.has('verbose');
  }

  private trace(...texts: readonly string[]): void {
    if (this.verbose) this.say(...texts);
  }

  private loadedIndex(): CertificateIndex {
    return this.obtained(CertificateIndex.read(this.host, this.required('database'), isYes(this.setting('unique_subject'), true)));
  }

  run(): OpenSslResult {
    const { host, line } = this;
    if (line.value('status') !== undefined) return this.status(line.value('status')!);
    const issues = this.requests !== null;
    this.loadAuthority();
    const nameOptions = this.setting('name_opt');
    const textOptions = this.setting('cert_opt');
    const style = nameStyleFrom(nameOptions === undefined ? [] : [nameOptions]);
    if (style === null) this.refuse(`Invalid name options: "${nameOptions}"`);
    const view = textViewFrom(textOptions === undefined ? [] : [textOptions]);
    if (view === null) this.refuse(`Invalid certificate options: "${textOptions}"`);
    const copying = this.setting('copy_extensions');
    if (copying !== undefined && !isExtensionCopying(copying)) this.refuse(`Invalid extension copy option: "${copying}"`);
    let directory = line.value('outdir');
    if (directory === undefined && issues) {
      directory = this.optional('new_certs_dir');
      if (directory === undefined) this.failed('there needs to be defined a directory for new certificate to be placed in');
      const errno = host.readErrno(directory!);
      if (errno !== 'EISDIR') this.failed(`ca: ${directory} is not a directory`, `${directory}: ${strerror(errno ?? 'ENOTDIR')}`);
    }
    this.index = this.loadedIndex();
    this.checkIndex();
    const listing = this.index.text();
    if (line.has('updatedb')) this.markExpired();
    const separate = line.value('extfile') === undefined ? null : this.obtained(readConfiguration(host, 'ca', line.value('extfile')!));
    if (separate !== null) this.trace(`Successfully loaded extensions file ${line.value('extfile')}`);
    let output = this.verbose ? listing : '';
    if (issues || line.has('gencrl')) this.chooseDigest();
    if (issues) output += this.issue(directory!, separate, { style: style!, view: view!, detailed: nameOptions !== undefined || textOptions !== undefined });
    if (line.has('gencrl')) output += this.publishList();
    const revoked = line.lastOf(['revoke', 'valid']);
    if (revoked !== undefined) this.revoke(line.value(revoked)!, revoked === 'valid');
    return { output, stderr: this.messages.join('\n'), exitCode: 0 };
  }

  private status(given: string): OpenSslResult {
    const index = this.loadedIndex();
    const serial = (given.length % 2 === 1 ? `0${given}` : given).toUpperCase();
    const entry = index.entries.find((candidate) => candidate.serial === serial);
    if (entry === undefined) return this.refuse(`Serial ${serial} not present in db.`, `Error verifying serial ${given}!`);
    const known = TYPE_NAMES[entry.type];
    return known === undefined
      ? this.refuse(`${serial}=Unknown (${entry.type}).`, `Error verifying serial ${given}!`) : this.refuse(`${serial}=${known} (${entry.type})`);
  }

  private loadAuthority(): void {
    const { host, line } = this;
    const keyPath = line.value('keyfile') ?? this.required('private_key');
    let passPhrase = line.value('key') ?? null;
    if (passPhrase === null) {
      const source = passPhraseSource(host, line.value('passin'));
      if (source.ok === false) this.refuse(passPhraseFailure(host, line.value('passin')!, 'Error getting password', source.error));
      else passPhrase = source.value;
    }
    this.key = this.obtained(loadPrivateKey(host, keyPath, passPhrase, 'CA private key'));
    if (line.has('selfsign') && line.lastOf(['spkac', 'ss_cert', 'gencrl']) === undefined) return;
    const certificatePath = line.value('cert') ?? this.required('certificate');
    this.authority = this.obtained(loadCertificate(host, certificatePath, 'CA certificate'));
    if (!privateKeyPairsWith(this.authority.publicKey, this.key)) {
      this.refuse(withErrors(host, 'CA certificate and CA private key do not match', keyMismatchErrors(this.authority.publicKey, this.key)));
    }
  }

  private checkIndex(): void {
    this.index.entries.forEach(({ type, revocation, expiry, serial }, position) => {
      const entry = `entry ${position + 1}`;
      if (type !== 'R' && revocation !== '') this.refuse(`${entry}: not revoked yet, but has a revocation date`);
      if (type === 'R' && 'problem' in unpackedRevocation(revocation)) this.refuse((unpackedRevocation(revocation) as { problem: string }).problem, ` in ${entry}`);
      if (timeFromText(expiry) === null) this.refuse(`${entry}: invalid expiry date`);
      const digits = serial.replace(/^-/, '');
      if (digits.length % 2 === 1 || digits.length < 2) this.refuse(`${entry}: bad serial number length (${digits.length})`);
      const wrong = /[^0-9a-fA-F]/.exec(digits)?.[0];
      if (wrong !== undefined) this.refuse(`${entry}: bad char 0${wrong.charCodeAt(0).toString(8)} '${wrong}' in serial number`);
    });
    this.trace(`${this.index.entries.length} entries loaded from the database`, 'generating index');
  }

  private markExpired(): void {
    this.trace(`Updating ${this.index.path} ...`);
    const now = Math.floor(this.host.now() / 1000) * 1000;
    const expired = this.index.entries.filter((entry) => entry.type === 'V' && timeFromText(entry.expiry)! <= now);
    for (const entry of expired) {
      this.index.replace(entry, { type: 'E' });
      this.say(`${entry.serial}=Expired`);
    }
    if (expired.length === 0) { this.trace('No entries found to mark expired'); return; }
    this.saveIndex();
    this.trace(`Done. ${expired.length} entries marked as expired`);
  }

  private saveIndex(): void {
    const refusal = this.index.save();
    if (refusal !== null) this.refuse(refusal);
  }

  private chooseDigest(): void {
    if (this.key.algorithm === 'ed25519') return;
    const digest = this.line.value('md') ?? this.required('default_md');
    this.digest = digest === 'default' ? 'SHA256' : digest;
  }

  private signatureAlgorithm(): string {
    return this.obtained(chosenSignatureAlgorithm(this.host, { key: this.key, digest: this.digest, options: this.line.values('sigopt') }));
  }

  private issue(directory: string, separate: ConfigFile | null, display: { style: NamePrintingStyle; view: TextView; detailed: boolean }): string {
    const { host, line } = this;
    this.trace(`message digest is ${this.digest ?? '(null)'}`);
    const policyName = line.value('policy') ?? this.required('policy');
    this.trace(`policy is ${policyName}`);
    const random = line.has('rand_serial') || this.setting('rand_serial') !== undefined;
    const serialFile = random ? null : this.required('serial');
    const issuance = this.issuance(policyName, separate);
    this.serial = random ? BigInt(`0x${serialFrom(undefined, host)}`) : this.currentNumber(serialFile!, line.has('create_serial'), 'error while loading serial number');
    if (!random) this.trace(`next serial number is ${serialDigits(this.serial)}`);
    const policy = this.config.sections.get(policyName);
    if (policy === undefined) this.failed(`unable to find 'section' for ${policyName}`);
    const complete: Issuance = { ...issuance, policy: policy! };

    const certificates: X509Certificate[] = [];
    const sources: (() => { readonly request: Request; readonly unattended?: boolean } | null)[] = [
      ...(line.value('spkac') === undefined ? [] : [() => ({ request: this.signedKeyRequest(line.value('spkac')!), unattended: true })]),
      ...(line.value('ss_cert') === undefined ? [] : [() => this.templateRequest(line.value('ss_cert')!)]),
      ...this.requests!.map((path) => () => this.certificateRequest(path)),
    ];
    for (const source of sources) {
      const read = source();
      const made = read === null ? null : this.certified(read.request, complete, display, line.has('batch') || read.unattended === true);
      if (made === null) continue;
      certificates.push(made);
      this.say('');
      this.serial += 1n;
    }
    if (certificates.length === 0) return '';
    if (!line.has('batch') && !(line.value('spkac') !== undefined && line.value('out') !== undefined)) {
      const refusal = this.declined(`\n${certificates.length} out of ${sources.length} certificate requests certified, commit? [y/n]`, 'CERTIFICATION CANCELED');
      if (refusal) throw new CommandRefusal({ output: '', stderr: this.messages.join('\n'), exitCode: 0 });
    }
    this.say(`Write out database with ${certificates.length} new entries`);
    const output = this.written(directory, certificates);
    if (serialFile !== null) rotatedWrite(host, serialFile, `${serialDigits(this.serial)}\n`);
    this.saveIndex();
    this.say('Database updated');
    return output;
  }

  private issuance(policyName: string, separate: ConfigFile | null): Omit<Issuance, 'policy'> {
    const { host, line } = this;
    const requested = line.value('extensions');
    const section = separate === null ? requested ?? this.setting('x509_extensions') : requested ?? configString(separate, 'default', 'extensions') ?? 'default';
    const config = separate ?? this.config;
    if (section !== undefined) {
      const summary = separate === null ? `Error checking certificate extension config section ${section}` : `Error checking certificate extensions from extfile section ${section}`;
      const entries = config.sections.get(section);
      const checked = entries === undefined ? null : buildExtensions(entries, config, { checkOnly: true, readFile: (path) => host.readFile(path) }, section);
      if (checked === null) this.failed(summary);
      else if (checked.ok === false) this.refuse(withErrors(host, summary, [...this.queue, ...checked.queue]));
    }
    const start = line.value('startdate') ?? this.setting('default_startdate');
    const now = Math.floor(host.now() / 1000) * 1000;
    const notBefore = start === undefined ? now : timeFromText(start);
    if (notBefore === null) this.failed('start date is invalid, it should be YYMMDDHHMMSSZ or YYYYMMDDHHMMSSZ');
    const end = line.value('enddate') ?? this.setting('default_enddate');
    const last = end === undefined ? null : timeFromText(end);
    if (end !== undefined && last === null) this.failed('end date is invalid, it should be YYMMDDHHMMSSZ or YYYYMMDDHHMMSSZ');
    const days = parseLong(line.value('days') ?? '') || parseLong(this.setting('default_days') ?? '') || 0;
    if (last === null && days === 0) this.failed('cannot lookup how many days to certify for');
    return {
      validity: { notBefore: notBefore!, notAfter: last ?? now + days * DAY_MS, days: last === null ? days : Math.trunc((last - now) / DAY_MS) },
      extensionConfig: config, extensionSection: section, fromExtensionFile: separate !== null,
    };
  }

  private currentNumber(path: string, create: boolean, summary: string): bigint {
    const { host } = this;
    const errno = host.readErrno(path);
    if (errno !== null) {
      if (create) return BigInt(`0x${serialFrom(undefined, host)}`);
      return this.refuse(`${path}: ${strerror(errno)}`, printErrors(host, [...this.queue, ...openFailed(path, 'r', errno)]), summary);
    }
    const read = writtenSerial(host.readFile(path) ?? '');
    return 'error' in read ? this.refuse(`Unable to load number from ${path}`, printErrors(host, [...this.queue, read.error]), summary) : read.value;
  }

  private certificateRequest(path: string): { readonly request: Request } | null {
    const { host, line } = this;
    const description = 'certificate request';
    const text = this.obtained(readInputText(host, path), `Unable to load ${description}`);
    const csr = pemToCsr(inputPem(text, 'CERTIFICATE REQUEST'));
    if (csr === null) return this.refuse(withErrors(host, `Unable to load ${description}`, [noStartLine('CERTIFICATE REQUEST')]));
    this.trace(...certificateRequestText(csr));
    this.say('Check that the request matches the signature');
    if (line.has('selfsign') && !privateKeyPairsWith(csr.publicKey, this.key)) {
      this.say(withErrors(host, 'Certificate request and CA private key do not match', keyMismatchErrors(csr.publicKey, this.key)));
      return null;
    }
    const parameter = verificationParameterRefusal(line.values('vfyopt'));
    if (parameter !== null) { this.say(parameter, 'Signature verification problems...'); return null; }
    if (signatureScheme(csr.signatureAlgorithm)?.signOnly === true) {
      this.say(withErrors(host, 'Signature verification problems...', [UNKNOWN_SIGNATURE_ALGORITHM]));
      return null;
    }
    if (!verifyCertificateRequest(csr)) { this.say('Signature did not match the certificate request'); return null; }
    this.say('Signature ok');
    return { request: { name: requestSubjectNode(csr), publicKey: csr.publicKey, extensions: requestExtensionNodes(csr) } };
  }

  private templateRequest(path: string): { readonly request: Request } | null {
    const template = this.obtained(loadCertificate(this.host, path, 'template certificate'));
    this.trace(...certificateText(template));
    this.say('Check that the request matches the signature');
    if (!PkiKeyPair.verify(template.publicKey, tbsBytesOf(template), template.signature, template.signatureAlgorithm)) {
      this.say('Signature did not match the certificate');
      return null;
    }
    this.say('Signature ok');
    return { request: { name: parseDer(subjectNameDerOf(template)), publicKey: template.publicKey, extensions: [] } };
  }

  private signedKeyRequest(path: string): Request {
    const { host } = this;
    const errno = host.readErrno(path);
    if (errno !== null) return this.refuse(withErrors(host, `error on line -1 of ${path}`, openFailed(path, 'rb', errno)));
    let entries: readonly (readonly [string, string])[];
    try { entries = parseOpensslConfig(host.readFile(path) ?? '').sections.get('default') ?? []; } catch { return this.refuse(`error on line 1 of ${path}`); }
    if (entries.length === 0) return this.refuse(`no name/value pairs found in ${path}`);
    let signedKey: SignedPublicKey | null = null;
    const attributes: NameAttribute[] = [];
    for (const [name, value] of entries) {
      const field = name.replace(/^[^.:,]*[.:,](?=.)/, '');
      const type = attributeTypeNamed(field);
      if (type !== undefined) attributes.push({ type, value });
      else if (field === 'SPKAC') signedKey = decodeSpkac(value) ?? this.refuse('unable to load Netscape SPKAC structure');
    }
    if (signedKey === null) return this.refuse(`Netscape SPKAC structure not found in ${path}`);
    this.say('Check that the SPKAC request matches the signature');
    if (!spkacIsValid(signedKey)) return this.refuse('signature verification failed on SPKAC public key');
    this.say('Signature ok');
    return { name: parseDer(encodeName(renderDistinguishedName(attributes))), publicKey: signedKey.publicKey, extensions: [] };
  }

  private subjectUnderPolicy(entries: readonly NameEntry[], policy: Issuance['policy']): NameEntry[] {
    const own = this.line.has('selfsign') ? entries : entriesOf(parseDer(subjectNameDerOf(this.authority!)));
    const kept: NameEntry[] = [];
    for (const [attribute, demand] of policy) {
      const oid = objectByText(attribute)?.oid;
      if (oid === undefined) return this.refuse(`${attribute}:unknown object type in 'policy' configuration`);
      if (!['optional', 'supplied', 'match'].includes(demand)) return this.refuse(`${demand}:invalid type in 'policy' configuration`);
      const given = entries.filter((entry) => entry.oid === oid);
      if (given.length === 0 && demand === 'supplied') return this.refuse(`The ${attribute} field needed to be supplied and was missing`);
      if (given.length === 0 && demand === 'match') return this.refuse(`The mandatory ${attribute} field was missing`);
      if (demand !== 'match') { kept.push(...given); continue; }
      const expected = own.filter((entry) => entry.oid === oid);
      if (expected.length === 0) return this.refuse(`The ${attribute} field does not exist in the CA certificate,\nthe 'policy' is misconfigured`);
      for (const entry of given) {
        const twin = expected.find((candidate) => sameString(candidate.value, entry.value));
        if (twin === undefined) {
          return this.refuse(`The ${attribute} field is different between\nCA certificate (${bytesToUtf8(expected[expected.length - 1].value.content)}) and the request (${bytesToUtf8(entry.value.content)})`);
        }
        kept.push(twin);
      }
    }
    return this.line.has('preserveDN') || /^[yY]/.test(this.setting('preserve', 'ca') ?? '') ? [...entries] : kept;
  }

  private certified(
    request: Request, issuance: Issuance, display: { style: NamePrintingStyle; view: TextView; detailed: boolean }, unattended: boolean,
  ): X509Certificate | null {
    const { host, line } = this;
    const selfSigned = line.has('selfsign');
    const keepsEmail = !line.has('noemailDN') && this.setting('email_in_dn') !== 'no';
    let name = request.name;
    if (line.value('subj') !== undefined) {
      const given = nameFromOption('ca', line.value('subj')!);
      if ('refusal' in given) return this.refuse(given.refusal);
      this.say(...given.warnings);
      name = parseDer(encodeName(given.subject));
    }
    const entries = entriesOf(name);
    if (!display.detailed) this.say("The Subject's Distinguished Name is as follows");
    for (const entry of entries) {
      if (entry.oid === EMAIL_ADDRESS && !keepsEmail) continue;
      if (entry.oid === EMAIL_ADDRESS && entry.value.tag !== TAG.IA5_STRING) return this.refuse('\nemailAddress type needs to be of type IA5STRING');
      if (!display.detailed) this.say(subjectLine(entry));
    }
    const subjectEntries = this.subjectUnderPolicy(entries, issuance.policy);
    this.trace('Everything appears to be ok, creating and signing the certificate');
    const signedSubject = nameOf(subjectEntries);
    const subject = nameOf(keepsEmail ? subjectEntries : subjectEntries.filter(({ oid }) => oid !== EMAIL_ADDRESS));
    const serial = serialDigits(this.serial);
    const issuerName = selfSigned ? decodeName(signedSubject) : this.authority!.subject;
    const context: ExtensionContext = {
      subject: { name: decodeName(signedSubject), publicKey: request.publicKey }, selfSigned: selfSigned || privateKeyPairsWith(request.publicKey, this.key),
      ...(selfSigned ? { ownIssuer: { name: issuerName, serialNumber: serial } } : { issuer: this.authority! }),
    };
    let nodes: readonly ExtensionNode[] = [];
    if (issuance.extensionSection !== undefined) {
      const source = { config: issuance.extensionConfig, section: issuance.extensionSection };
      if (issuance.fromExtensionFile) this.trace('Extra configuration file found');
      nodes = this.obtained(sectionExtensions(host, source, context, [], issuance.fromExtensionFile ? 'certificate extensions from extfile' : 'certificate extensions from config'));
      this.trace(issuance.fromExtensionFile ? 'Successfully added extensions from file.' : 'Successfully added extensions from config');
    }
    nodes = copiedExtensions(nodes, request.extensions, this.setting('copy_extensions') as ExtensionCopying | undefined);
    this.trace('The subject name appears to be ok, checking database for clashes');
    const registered = compatibleName(subject) === '' ? serial : compatibleName(subject);
    this.refuseClash(registered, serial);

    const draft = {
      version: 3 as const, serialNumber: serial, subject: decodeName(subject), issuer: issuerName, notBefore: issuance.validity.notBefore,
      notAfter: issuance.validity.notAfter, publicKey: request.publicKey, signatureAlgorithm: 'sha256WithRSAEncryption',
    };
    if (display.detailed) {
      const extensions = typedExtensions(nodes);
      const omitted = new Set([...display.view.omitted, 'sigdump', 'signame'] as const);
      this.say('Certificate Details:', ...certificateText(
        { ...draft, ...(extensions === undefined ? {} : { extensions }), signature: '' }, (dn) => embeddedName(dn, display.style, 12), { ...display.view, omitted },
      ));
    }
    const date = dateStyleFrom(line.value('dateopt'))!;
    const { days } = issuance.validity;
    this.say(`Certificate is to be certified until ${date(draft.notAfter)}${days !== 0 ? ` (${days} days)` : ''}`);
    if (!unattended && this.declined('Sign the certificate? [y/n]:', 'CERTIFICATE WILL NOT BE CERTIFIED')) return null;
    const extensions = typedExtensions(withKeyIdentifiers(nodes, context));
    const certificate = signCertificate({ ...draft, signatureAlgorithm: this.signatureAlgorithm(), ...(extensions === undefined ? {} : { extensions }) }, this.key);
    this.index.entries.push({ type: 'V', expiry: utcTimeText(certificate.notAfter), revocation: '', serial, file: 'unknown', subject: registered });
    return certificate;
  }

  private refuseClash(subject: string, serial: string): void {
    const twin = this.index.uniqueSubject ? this.index.validNamed(subject) : undefined;
    const clash = twin ?? this.index.bySerial(serial);
    if (clash === undefined) return;
    this.refuse(
      ...(twin !== undefined ? [`ERROR:There is already a certificate for ${subject}`]
        : [`ERROR:Serial number ${serial} has already been issued,`, '      check the database/serial_file for corruption']),
      'The matching entry has the following details', `Type          :${{ E: 'Expired', R: 'Revoked', V: 'Valid' }[clash.type] ?? '\ninvalid type, Data base error\n'}`,
      ...(clash.type === 'R' ? [`Was revoked on:${clash.expiry}`] : []),
      `Expires on    :${clash.expiry}`, `Serial Number :${clash.serial}`, `File name     :${clash.file}`, `Subject Name  :${clash.subject}`,
    );
  }

  private declined(prompt: string, refusal: string): boolean {
    const answer = this.answers.shift();
    if (answer !== undefined && /^[yY]/.test(answer)) { this.prompt(prompt); return false; }
    this.say(`${prompt}${refusal}${answer === undefined ? ': I/O error' : ''}`);
    return true;
  }

  private written(directory: string, certificates: readonly X509Certificate[]): string {
    const { host, line } = this;
    this.trace('writing new certificates');
    const path = line.value('out');
    const asDer = line.value('spkac') !== undefined && path !== undefined;
    let output = '';
    for (const certificate of certificates) {
      const text = line.has('notext') ? '' : compatibleCertificateText(certificate);
      const copy = `${directory}/${serialDigits(BigInt(`0x${certificate.serialNumber}`))}.pem`;
      this.trace(`writing ${copy}`);
      const target = outputRefusal(host, { path, mode: asDer ? 'binary' : 'text' });
      if (target !== null) this.refuse(target);
      const errno = host.writeErrno(copy);
      if (errno !== null) this.refuse(withErrors(host, `${copy}: ${strerror(errno)}`, openFailed(copy, 'w', errno)));
      host.writeFile(copy, text + certToPem(certificate));
      const content = asDer ? bytesToFileText(encodeCertificate(certificate)) : text + certToPem(certificate);
      if (path === undefined) output += content;
      else host.writeFile(path, content);
    }
    return output;
  }

  private publishList(): string {
    const { host, line } = this;
    const authority = this.authority!;
    const section = line.value('crlexts') ?? this.setting('crl_extensions');
    const read = (path: string): string | null => host.readFile(path);
    if (section !== undefined) {
      const entries = this.config.sections.get(section);
      const checked = entries === undefined ? null : buildExtensions(entries, this.config, { checkOnly: true, readFile: read }, section);
      if (checked === null) this.failed(`Error checking CRL extension section ${section}`);
      else if (checked.ok === false) this.refuse(withErrors(host, `Error checking CRL extension section ${section}`, checked.queue));
    }
    const numberFile = this.optional('crlnumber');
    const number = numberFile === undefined ? null : this.currentNumber(numberFile, false, 'error while loading CRL number');
    const typed = ['crldays', 'crlhours', 'crlsec'].map((name) => parseLong(line.value(name) ?? '') ?? 0);
    const seconds = typed[2];
    let [days, hours] = typed;
    if (days === 0 && hours === 0 && seconds === 0) {
      days = parseLong(this.setting('default_crl_days') ?? '') ?? 0;
      hours = parseLong(this.setting('default_crl_hours') ?? '') ?? 0;
      this.queue.length = 0;
    }
    if (line.value('crl_nextupdate') === undefined && days === 0 && hours === 0 && seconds === 0) this.refuse('cannot lookup how long until the next CRL is issued');
    this.trace('making CRL');
    const now = Math.floor(host.now() / 1000) * 1000;
    const thisUpdate = line.value('crl_lastupdate') === undefined ? now : timeFromText(line.value('crl_lastupdate')!);
    if (thisUpdate === null) this.refuse('error setting CRL lastUpdate');
    const nextUpdate = line.value('crl_nextupdate') === undefined ? now + ((days * 24 + hours) * 3600 + seconds) * 1000 : timeFromText(line.value('crl_nextupdate')!);
    if (nextUpdate === null) this.refuse('error setting CRL nextUpdate');
    this.trace('signing CRL');
    let nodes: readonly ExtensionNode[] = [];
    if (section !== undefined) {
      const built = buildExtensions(this.config.sections.get(section)!, this.config, { issuer: authority, readFile: read }, section);
      if (built.ok === false) this.refuse(withErrors(host, `Error adding CRL extensions from section ${section}`, built.queue));
      else nodes = built.nodes;
    }
    const revoked = this.index.entries.filter(({ type }) => type === 'R').map((entry) => revokedEntry(entry))
      .sort((left, right) => (BigInt(`0x${left.serialNumber}`) < BigInt(`0x${right.serialNumber}`) ? -1 : 1));
    const list = CertificateRevocationList.sign({
      version: 2, issuer: authority.subject, thisUpdate: thisUpdate!, nextUpdate: nextUpdate!, signatureAlgorithm: this.signatureAlgorithm(), revoked,
      ...(number === null ? {} : { crlNumber: Number(number) }),
      ...(section === undefined ? {} : { additional: nodes.map(({ oid, critical, value }) => ({ oid, critical, value: bytesToHex(value) })) }),
    }, this.key);
    if (numberFile !== undefined) rotatedWrite(host, numberFile, `${serialDigits(number! + 1n)}\n`);
    const written = finishWith(host, { path: line.value('out'), mode: 'text' }, crlToPem(list));
    return written.exitCode === 0 ? written.output : this.refuse(written.stderr);
  }

  private revoke(path: string, valid: boolean): void {
    const certificate = this.obtained(loadCertificate(this.host, path, 'certificate to be revoked'));
    const serial = serialDigits(BigInt(`0x${certificate.serialNumber}`));
    const name = compatibleName(parseDer(subjectNameDerOf(certificate)));
    const subject = name === '' ? serial : name;
    let entry = this.index.bySerial(serial);
    if (entry === undefined) {
      this.say(`Adding Entry with serial number ${serial} to DB for ${subject}`);
      entry = { type: 'V', expiry: utcTimeText(certificate.notAfter), revocation: '', serial, file: 'unknown', subject };
      this.index.entries.push(entry);
      if (valid) { this.saveIndex(); this.say('Database updated'); return; }
    } else {
      if (entry.subject !== subject) this.refuse(`ERROR:name does not match ${subject}`);
      if (valid) this.refuse(`ERROR:Already present, serial number ${serial}`);
      if (entry.type === 'R') this.refuse(`ERROR:Already revoked, serial number ${serial}`);
    }
    this.say(`Revoking Certificate ${entry.serial}.`);
    this.index.replace(entry, { type: 'R', revocation: this.revocationText() });
    this.saveIndex();
    this.say('Database updated');
  }

  private revocationText(): string {
    const { line } = this;
    const kind = line.lastOf(REASON_KINDS);
    const moment = utcTimeText(this.host.now());
    if (kind === undefined) return moment;
    const value = line.value(kind)!;
    const wrong = (text: string): never => this.refuse(text, 'Error in revocation arguments');
    if (kind === 'crl_reason') {
      const reason = REASONS.find((name) => name.toLowerCase() === value.toLowerCase()) ?? wrong(`Unknown CRL reason ${value}`);
      return `${moment},${reason}`;
    }
    if (kind === 'crl_hold') {
      if (objectByText(value) === undefined) {
        this.refuse(`Invalid object identifier ${value}`, withErrors(this.host, 'Error in revocation arguments', [UNKNOWN_OBJECT_NAME]));
      }
      return `${moment},holdInstruction,${value}`;
    }
    if (!FULL_YEAR_TIME.test(value) || timeFromText(value) === null) wrong(`Invalid time format ${value}. Need YYYYMMDDHHMMSSZ`);
    return `${moment},${kind === 'crl_compromise' ? 'keyTime' : 'CAkeyTime'},${value}`;
  }
}

type Revocation = {
  readonly date: number; readonly reason: number | null; readonly additional: readonly AdditionalExtension[];
} | { readonly problem: string };

const extensionOf = (oid: string, value: Uint8Array): AdditionalExtension => ({ oid, critical: false, value: bytesToHex(value) });

export function unpackedRevocation(text: string): Revocation {
  const [moment, reasonText, argument] = text.split(',');
  const date = /^\d{12}Z$/.test(moment) ? timeFromText(moment) : null;
  if (date === null) return { problem: `invalid revocation date ${moment}` };
  if (reasonText === undefined) return { date, reason: null, additional: [] };
  const code = [...REASONS, ...PSEUDO_REASONS].findIndex((name) => name.toLowerCase() === reasonText.toLowerCase());
  if (code < 0) return { problem: `invalid reason code ${reasonText}` };
  if (code < 7) return { date, reason: code, additional: [] };
  if (code === 7) return { date, reason: 8, additional: [] };
  if (code === 8) {
    if (argument === undefined) return { problem: 'missing hold instruction' };
    const instruction = objectByText(argument);
    return instruction === undefined ? { problem: `invalid object identifier ${argument}` }
      : { date, reason: 6, additional: [extensionOf(HOLD_INSTRUCTION, der.oid(instruction.oid))] };
  }
  if (argument === undefined) return { problem: 'missing compromised time' };
  const compromised = FULL_YEAR_TIME.test(argument) ? timeFromText(argument) : null;
  return compromised === null ? { problem: `invalid compromised time ${argument}` }
    : { date, reason: code === 9 ? 1 : 2, additional: [extensionOf(INVALIDITY_DATE, der.generalizedTime(compromised))] };
}

function revokedEntry(entry: IndexEntry): RevokedEntry {
  const unpacked = unpackedRevocation(entry.revocation) as Exclude<Revocation, { problem: string }>;
  const reasonCode = unpacked.reason === null ? undefined : reasonFromCode(unpacked.reason);
  return {
    serialNumber: canonicalSerial(entry.serial), revocationDate: unpacked.date, ...(reasonCode === undefined ? {} : { reasonCode }),
    ...(unpacked.additional.length === 0 ? {} : { additional: unpacked.additional }),
  };
}

const missingValue = (section: string, name: string): QueuedError => ({
  code: 0x0700006c, library: 'configuration file routines', routine: 'NCONF_get_string', reason: 'no value',
  file: '../crypto/conf/conf_lib.c', line: 315, data: `group=${section} name=${name}`,
});

export function runCa(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const splitAt = argv.indexOf('-infiles');
  const parsed = parseCommandLine(CA_OPTIONS, splitAt < 0 ? argv : argv.slice(0, splitAt), (path) => host.readErrno(path) === 'EISDIR');
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (dateStyleFrom(line.value('dateopt')) === null) return line.usageError();
  const operands = splitAt < 0 ? line.rest : argv.slice(splitAt + 1);
  const issues = splitAt >= 0 || line.lastOf(['in', 'spkac', 'ss_cert']) !== undefined;
  const input = line.value(line.lastOf(['in', 'revoke', 'valid']) ?? 'in');
  const requests = issues ? [...(input === undefined ? [] : [input]), ...operands] : null;
  return resultOf(() => new AuthoritySession(host, line, requests).run());
}

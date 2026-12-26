import { bytesToFileText, bytesToHex, bytesToUtf8, hexToBytes } from '@/crypto/encoding';
import { sha1 } from '@/crypto/hash';
import { materialToPublicKey } from '@/crypto/rsa';
import { strerror } from '@/network/core/Errno';
import { trustOf, withTrust, type CertificateTrust } from '@/network/pki/CertificateTrust';
import { factsOf } from '@/network/pki/validation/CertificateFacts';
import { presentsAddress, presentsHost, presentsMailbox } from '@/network/pki/validation/presentedIdentity';
import { buildCertificateRequest, verifyCertificateRequest } from '@/network/pki/CertificateSigningRequest';
import { children, contextTag, oidValue, parseDer, type DerNode } from '@/network/pki/der/Asn1';
import { requestExtensionNodes, requestSubjectNode } from '@/network/pki/der/CsrDer';
import { opensslDistinguishedName, splitDistinguishedName } from '@/network/pki/der/DistinguishedName';
import { embeddedName, nameStyleFrom, titledName, type NamePrintingStyle } from '@/network/pki/der/NamePrinting';
import { objectByText, objectShortName } from '@/network/pki/der/objectIdentifiers';
import {
  canonicalSerial, certificateExtensionNodes, certificateVersion, encodeCertificate, issuerNameDerOf, OID, sameSerial, subjectNameDerOf, subjectPublicKeyBitsOf, type ExtensionNode,
} from '@/network/pki/der/X509Der';
import { privateKeyPairsWith } from '@/network/pki/keyPairing';
import { certToPem, csrToPem, derFromPem, pemToCsr, publicKeyToPem, trustedCertToPem, type CertificateRequest } from '@/network/pki/pem';
import { publicKeyOf, type PkiPrivateKey, type PkiPublicKey } from '@/network/pki/PkiKeyPair';
import { signatureScheme } from '@/network/pki/signatureAlgorithms';
import { signCertificate, type X509Certificate } from '@/network/pki/X509Certificate';
import { extensionTextLines } from './ExtensionText';
import { CommandSession, resultOf } from './CommandSession';
import { chosenSignatureAlgorithm, verificationParameterRefusal } from './OpenSslCertificateSigning';
import {
  certificateText, FULL_VIEW, nameHash, nameLine, oldNameHash, oneLineName, purposeLines, selectedExtensions, textViewFrom, type TextPart, type TextView,
} from './OpenSslCertificateText';
import { configString, readConfiguration, type ConfigFile } from './OpenSslConfig';
import { findDigest } from './OpenSslDigests';
import { fetchUnsupported, keyMismatchErrors, noStartLine, openFailed, withErrors, type QueuedError } from './OpenSslErrorQueue';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { finishWith, loaded, readInputText, refused, type Loaded } from './OpenSslIo';
import { inputPem, loadCertificate, loadPrivateKey, loadPublicKey, passPhraseFailure, passPhraseSource } from './OpenSslKeys';
import {
  HELP_OPTION, more, option, parseCommandLine, parseLong, PROVIDER_OPTIONS, RANDOM_OPTIONS, section, type CommandLine, type OptionTable,
} from './OpenSslOptions';
import { UNKNOWN_OBJECT_NAME, v3Error } from './ExtensionSyntax';
import { nameFromOption } from './OpenSslSubject';
import { dateStyleFrom, publicKeyTextLines, shownSerial, signatureTextLines, type DatePrinter } from './OpenSslText';
import { buildExtensions, mergedExtensions, typedExtensions, withKeyIdentifiers, type ExtensionContext } from './X509v3Config';

const X509_TABLE: OptionTable = {
  prog: 'x509',
  entries: [
    section('General'), HELP_OPTION,
    option('in', '<', 'Certificate input, or CSR input file with -req (default stdin)'),
    option('passin', 's', 'Private key and cert file pass-phrase source'),
    option('new', '-', 'Generate a certificate from scratch'),
    option('x509toreq', '-', 'Output a certification request (rather than a certificate)'),
    option('req', '-', 'Input is a CSR file (rather than a certificate)'),
    option('copy_extensions', 's', 'copy extensions when converting from CSR to x509 or vice versa'),
    option('inform', 'f', 'CSR input file format (DER or PEM) - default PEM'),
    option('vfyopt', 's', 'CSR verification parameter in n:v form'),
    option('key', 's', 'Key for signing, and to include unless using -force_pubkey'),
    option('signkey', 's', 'Same as -key'),
    option('keyform', 'E', 'Key input format (ENGINE, other values ignored)'),
    option('out', '>', 'Output file - default stdout'),
    option('outform', 'f', 'Output format (DER or PEM) - default PEM'),
    option('nocert', '-', 'No cert output (except for requested printing)'),
    option('noout', '-', 'No output (except for requested printing)'),
    section('Certificate printing'),
    option('text', '-', 'Print the certificate in text form'),
    option('dateopt', 's', 'Datetime format used for printing. (rfc_822/iso_8601). Default is rfc_822.'),
    option('certopt', 's', 'Various certificate text printing options'),
    option('fingerprint', '-', 'Print the certificate fingerprint'),
    option('alias', '-', 'Print certificate alias'),
    option('serial', '-', 'Print serial number value'),
    option('startdate', '-', 'Print the notBefore field'),
    option('enddate', '-', 'Print the notAfter field'),
    option('dates', '-', 'Print both notBefore and notAfter fields'),
    option('subject', '-', 'Print subject DN'),
    option('issuer', '-', 'Print issuer DN'),
    option('nameopt', 's', 'Certificate subject/issuer name printing options'),
    option('email', '-', 'Print email address(es)'),
    option('hash', '-', 'Synonym for -subject_hash (for backward compat)'),
    option('subject_hash', '-', 'Print subject hash value'),
    option('subject_hash_old', '-', 'Print old-style (MD5) subject hash value'),
    option('issuer_hash', '-', 'Print issuer hash value'),
    option('issuer_hash_old', '-', 'Print old-style (MD5) issuer hash value'),
    option('ext', 's', 'Restrict which X.509 extensions to print and/or copy'),
    option('ocspid', '-', 'Print OCSP hash values for the subject name and public key'),
    option('ocsp_uri', '-', 'Print OCSP Responder URL(s)'),
    option('purpose', '-', 'Print out certificate purposes'),
    option('pubkey', '-', 'Print the public key in PEM format'),
    option('modulus', '-', 'Print the RSA key modulus'),
    section('Certificate checking'),
    option('checkend', 'M', 'Check whether cert expires in the next arg seconds'),
    more('Exit 1 (failure) if so, 0 if not'),
    option('checkhost', 's', 'Check certificate matches host'),
    option('checkemail', 's', 'Check certificate matches email'),
    option('checkip', 's', 'Check certificate matches ipaddr'),
    section('Certificate output'),
    option('set_serial', 's', 'Serial number to use, overrides -CAserial'),
    option('next_serial', '-', 'Increment current certificate serial number'),
    option('days', 'n', 'Number of days until newly generated certificate expires - default 30'),
    option('preserve_dates', '-', 'Preserve existing validity dates'),
    option('subj', 's', 'Set or override certificate subject (and issuer)'),
    option('force_pubkey', '<', 'Place the given key in new certificate'),
    option('clrext', '-', 'Do not take over any extensions from the source certificate or request'),
    option('extfile', '<', 'Config file with X509V3 extensions to add'),
    option('extensions', 's', 'Section of extfile to use - default: unnamed section'),
    option('sigopt', 's', 'Signature parameter, in n:v form'),
    option('badsig', '-', 'Corrupt last byte of certificate signature (for test)'),
    option('', '-', 'Any supported digest, used for signing and printing'),
    section('Micro-CA'),
    option('CA', '<', 'Use the given CA certificate, conflicts with -key'),
    option('CAform', 'F', 'CA cert format (PEM/DER/P12); has no effect'),
    option('CAkey', 's', 'The corresponding CA key; default is -CA arg'),
    option('CAkeyform', 'E', 'CA key format (ENGINE, other values ignored)'),
    option('CAserial', 's', 'File that keeps track of CA-generated serial number'),
    option('CAcreateserial', '-', 'Create CA serial number file if it does not exist'),
    section('Certificate trust output'),
    option('trustout', '-', 'Mark certificate PEM output as trusted'),
    option('setalias', 's', 'Set certificate alias (nickname)'),
    option('clrtrust', '-', 'Clear all trusted purposes'),
    option('addtrust', 's', 'Trust certificate for a given purpose'),
    option('clrreject', '-', 'Clears all the prohibited or rejected uses of the certificate'),
    option('addreject', 's', 'Reject certificate for a given purpose'),
    ...RANDOM_OPTIONS, option('engine', 's', 'Use engine, possibly a hardware device'), ...PROVIDER_OPTIONS,
  ],
};

const DEFAULT_DAYS = 30;
const DAY_MS = 86_400_000;
const URI_NAME = contextTag(6, false);
const RANDOM_SERIAL_BYTES = 20;

export const SHORT_LINE: QueuedError = {
  code: 0x06800096, library: 'asn1 encoding routines', routine: 'a2i_ASN1_INTEGER', reason: 'short line', file: '../crypto/asn1/f_int.c', line: 140,
};

export const UNKNOWN_SIGNATURE_ALGORITHM: QueuedError = {
  code: 0x068000c7, library: 'asn1 encoding routines', routine: 'ASN1_item_verify_ctx', reason: 'unknown signature algorithm',
  file: '../crypto/asn1/a_verify.c', line: 136,
};

const extensionSectionOf = (config: ConfigFile, requested: string | undefined): string =>
  requested ?? configString(config, 'default', 'extensions') ?? 'default';

export type ExtensionCopying = 'none' | 'copy' | 'copyall';
export const isExtensionCopying = (text: string): text is ExtensionCopying => ['none', 'copy', 'copyall'].includes(text);

export function copiedExtensions(present: readonly ExtensionNode[], requested: readonly ExtensionNode[], copying: ExtensionCopying | undefined): readonly ExtensionNode[] {
  if (copying === undefined || copying === 'none') return present;
  return copying === 'copyall' ? mergedExtensions(present, requested) : [...present, ...requested.filter(({ oid }) => !present.some((node) => node.oid === oid))];
}

export function serialFrom(text: string | undefined, host: OpenSslHost): string | null {
  if (text === undefined) {
    const bytes = host.randomBytes(RANDOM_SERIAL_BYTES);
    bytes[0] &= 0x7f;
    return bytesToHex(bytes);
  }
  if (/^0[xX][0-9a-fA-F]+$/.test(text)) return text.slice(2);
  return /^\d+$/.test(text) ? BigInt(text).toString(16) : null;
}

function nextSerial(host: OpenSslHost, path: string, create: boolean): Loaded<string> {
  const errno = host.readErrno(path);
  if (errno !== null && !create) return refused(withErrors(host, `${path}: ${strerror(errno)}`, openFailed(path, 'r', errno)));
  let next: bigint;
  if (errno !== null) next = BigInt(`0x${serialFrom(undefined, host)}`) + 1n;
  else {
    const written = (host.readFile(path) ?? '').split('\n')[0].trim();
    if (!/^([0-9a-fA-F]{2})+$/.test(written)) return refused(withErrors(host, `Unable to load number from ${path}`, [SHORT_LINE]));
    next = BigInt(`0x${written}`) + 1n;
  }
  const digits = next.toString(16).toUpperCase();
  const padded = digits.length % 2 === 1 ? `0${digits}` : digits;
  const saved = finishWith(host, { path, mode: 'text' }, `${padded}\n`);
  return saved.exitCode === 0 ? loaded(padded.toLowerCase()) : refused(saved.stderr);
}

interface ExtensionFile { readonly config: ConfigFile; readonly section: string }

export function readExtensionFile(host: OpenSslHost, prog: string, file: string, requested: string | undefined): Loaded<ExtensionFile> {
  const read = readConfiguration(host, prog, file);
  if (read.ok === false) return read;
  const section = extensionSectionOf(read.value, requested);
  const entries = read.value.sections.get(section);
  if (entries === undefined) return refused(`Error checking extension section ${section}`);
  const checked = buildExtensions(entries, read.value, { checkOnly: true, readFile: (path) => host.readFile(path) }, section);
  return checked.ok === false ? refused(withErrors(host, `Error checking extension section ${section}`, checked.queue)) : loaded({ config: read.value, section });
}

export function sectionExtensions(
  host: OpenSslHost, { config, section }: ExtensionFile, context: ExtensionContext, present: readonly ExtensionNode[], what = 'extensions',
): Loaded<readonly ExtensionNode[]> {
  const built = buildExtensions(config.sections.get(section) ?? [], config, { readFile: (path) => host.readFile(path), ...context }, section, present);
  return built.ok === false ? refused(withErrors(host, `Error adding ${what} from section ${section}`, built.queue)) : loaded(built.nodes);
}

type CertificateDraft = Pick<X509Certificate, 'serialNumber' | 'subject' | 'issuer' | 'notBefore' | 'notAfter' | 'publicKey'> & {
  readonly nodes: readonly ExtensionNode[];
  readonly trust: CertificateTrust | undefined;
  readonly original: X509Certificate | null;
};

function draftOf(certificate: X509Certificate): CertificateDraft {
  const { serialNumber, subject, issuer, notBefore, notAfter, publicKey } = certificate;
  return { serialNumber, subject, issuer, notBefore, notAfter, publicKey, nodes: certificateExtensionNodes(certificate), trust: trustOf(certificate), original: certificate };
}

const sameNodes = (left: readonly ExtensionNode[], right: readonly ExtensionNode[]): boolean =>
  left.length === right.length && left.every((node, index) => node.oid === right[index].oid && node.critical === right[index].critical
    && bytesToHex(node.value) === bytesToHex(right[index].value));

function fieldsOf(draft: CertificateDraft): Omit<X509Certificate, 'signature' | 'signatureAlgorithm'> {
  const { serialNumber, subject, issuer, notBefore, notAfter, publicKey } = draft;
  const extensions = typedExtensions(draft.nodes) ?? (draft.original !== null && certificateVersion(draft.original) === 3 ? {} : undefined);
  return { version: 3, serialNumber, subject, issuer, notBefore, notAfter, publicKey, ...(extensions === undefined ? {} : { extensions }) };
}

function finished(draft: CertificateDraft): X509Certificate {
  const { original } = draft;
  const untouched = original !== null && sameSerial(original.serialNumber, draft.serialNumber) && original.subject === draft.subject
    && original.issuer === draft.issuer && original.notBefore === draft.notBefore && original.notAfter === draft.notAfter
    && original.publicKey.material === draft.publicKey.material && sameNodes(certificateExtensionNodes(original), draft.nodes);
  if (untouched) return original;
  return { ...fieldsOf(draft), signatureAlgorithm: original?.signatureAlgorithm ?? 'sha256WithRSAEncryption', signature: original?.signature ?? '' };
}

const INVALID_INTEGER = v3Error('bn dec2bn error', 's2i_ASN1_INTEGER', 'v3_utl', 231);

export function refusedUsage(host: OpenSslHost, line: CommandLine, message: string, ...queue: readonly QueuedError[]): OpenSslResult {
  return fail(withErrors(host, line.usageError(message).stderr, queue));
}

class X509Session extends CommandSession {
  readonly signKeyPath: string | undefined;
  readonly caPath: string | undefined;
  readonly caKeyPath: string | undefined;
  private readonly toRequest: boolean;
  private readonly copying: ExtensionCopying | undefined;
  private passPhrase: string | null = null;

  constructor(private readonly host: OpenSslHost, private readonly line: CommandLine) {
    super();
    this.signKeyPath = line.value(line.lastOf(['key', 'signkey']) ?? 'key');
    this.caPath = line.value('CA');
    this.caKeyPath = line.value('CAkey') ?? this.caPath;
    this.toRequest = line.has('x509toreq');
    this.copying = line.value('copy_extensions') as ExtensionCopying | undefined;
  }

  run(): OpenSslResult {
    const { host, line } = this;
    const style = nameStyleFrom(line.values('nameopt'));
    const view = textViewFrom(line.values('certopt'));
    const serial = line.value('set_serial') === undefined ? null : serialFrom(line.value('set_serial'), host);
    for (const kind of ['trust', 'reject']) {
      const unknown = line.values(`add${kind}`).find((use) => objectByText(use) === undefined);
      if (unknown !== undefined) return refusedUsage(host, line, `x509: Invalid ${kind} object value ${unknown}`, UNKNOWN_OBJECT_NAME);
    }
    if (style === null || view === null) return line.usageError();
    if (line.value('set_serial') !== undefined && serial === null) return refusedUsage(host, line, '', INVALID_INTEGER);
    if (line.values('set_serial').length > 1) return line.usageError('Serial number supplied twice');
    const date = dateStyleFrom(line.value('dateopt'));
    if (date === null) return fail(`Invalid date format: ${line.value('dateopt')}`);
    if (this.copying !== undefined && !isExtensionCopying(this.copying)) return fail(`Invalid extension copy option: ${this.copying as string}`);
    const days = line.value('days') === undefined ? undefined : parseLong(line.value('days')!) ?? DEFAULT_DAYS;
    if (days !== undefined && days < -1) return fail('x509: -days parameter arg must be >= -1');
    if (line.has('preserve_dates') && days !== undefined) return fail('Cannot use -preserve_dates with -days option');
    const passIn = passPhraseSource(host, line.value('passin'));
    if (passIn.ok === false) return fail(passPhraseFailure(host, line.value('passin')!, 'Error getting password', passIn.error));
    this.passPhrase = passIn.value;

    const { draft: started, signer, forced, extensionFile, request } = this.prepared(serial);
    const authority = this.caPath === undefined ? null : this.obtained(loadCertificate(host, this.caPath, 'CA certificate'));
    let draft = this.withTrustOptions(this.filtered(started));
    const created = request !== null || line.has('new');
    if (authority !== null && !created) {
      if (serial === null) draft = { ...draft, serialNumber: this.obtained(this.numbered()) };
      if (!this.toRequest) this.demandSelfSigned(started);
    }
    if (serial !== null) draft = { ...draft, serialNumber: canonicalSerial(serial) };
    if (created || signer !== null || authority !== null) {
      const now = Math.floor(host.now() / 1000) * 1000;
      const dates = line.has('preserve_dates') && !created ? {} : { notBefore: now, notAfter: now + (days ?? DEFAULT_DAYS) * DAY_MS };
      draft = { ...draft, ...dates, issuer: authority?.subject ?? draft.subject };
    }
    const context = (key: PkiPrivateKey | null): ExtensionContext => ({
      subject: { name: draft.subject, publicKey: draft.publicKey }, selfSigned: key === null ? authority === null : privateKeyPairsWith(draft.publicKey, key),
      ...(authority === null
        ? { ownIssuer: { name: draft.issuer, serialNumber: draft.serialNumber, ...(signer === null ? {} : { signingKey: publicKeyOf(signer) }) } } : { issuer: authority }),
    });
    if (extensionFile !== null && !this.toRequest) {
      draft = { ...draft, nodes: this.obtained(sectionExtensions(host, extensionFile, context(authority === null ? signer : null), draft.nodes)) };
    }

    if (this.toRequest) return this.convertedToRequest(draft, signer, extensionFile, context, style, date, view);
    let certificate = finished(draft);
    if (signer !== null) certificate = this.signed(draft, signer, context(signer));
    else if (authority !== null) {
      const key = this.obtained(loadPrivateKey(host, this.caKeyPath, this.passPhrase, 'CA private key'));
      if (!privateKeyPairsWith(authority.publicKey, key)) this.refuse(withErrors(host, 'CA certificate and CA private key do not match', keyMismatchErrors(authority.publicKey, key)));
      certificate = this.signed(draft, key, context(key));
    }
    if (line.has('badsig')) certificate = { ...certificate, signature: corrupted(certificate.signature) };
    if (draft.trust !== undefined) withTrust(certificate, draft.trust);
    if (forced !== null && signer === null && authority === null) certificate = finished(draft);
    return this.shown(certificate, style, date, view, '');
  }

  private prepared(serial: string | null): {
    readonly draft: CertificateDraft; readonly signer: PkiPrivateKey | null; readonly forced: PkiPublicKey | null;
    readonly extensionFile: ExtensionFile | null; readonly request: CertificateRequest | null;
  } {
    const { host, line } = this;
    const creates = line.has('new');
    if (creates && line.value('in') !== undefined) this.refuse('The -in option cannot be used with -new');
    if (creates && line.has('req')) this.refuse('The -req option cannot be used with -new');
    const signer = this.signKeyPath === undefined ? null : this.obtained(loadPrivateKey(host, this.signKeyPath, this.passPhrase));
    const forced = line.value('force_pubkey') === undefined ? null
      : this.obtained(loadPublicKey(host, line.value('force_pubkey'), 'explicitly set public key'));
    const subjectText = line.value('subj');
    if (creates && subjectText === undefined) this.refuse('The -new option requires a subject to be set using -subj');
    if (creates && signer === null && forced === null) this.refuse('The -new option requires using the -key or -force_pubkey option');
    let subject: string | null = null;
    if (subjectText !== undefined) {
      const given = nameFromOption('x509', subjectText);
      if ('refusal' in given) this.refuse(given.refusal);
      else { this.messages.push(...given.warnings); subject = given.subject; }
    }
    if (this.caPath !== undefined) {
      if (signer !== null) this.refuse('Cannot use both -key/-signkey and -CA option');
    } else if (this.caKeyPath !== undefined) this.messages.push('Warning: ignoring -CAkey option since no -CA option is given');
    const file = line.value('extfile');
    if (file === undefined && line.value('extensions') !== undefined) this.messages.push('Warning: ignoring -extensions option without -extfile');
    const extensionFile = file === undefined ? null : this.obtained(readExtensionFile(host, 'x509', file, line.value('extensions')));
    const request = line.has('req') ? this.request() : null;
    if (request === null && !this.toRequest && this.copying !== undefined) {
      this.messages.push('Warning: ignoring -copy_extensions since neither -x509toreq nor -req is given');
    }
    let draft: CertificateDraft;
    if (request !== null || creates) {
      if (line.has('preserve_dates')) this.messages.push('Warning: ignoring -preserve_dates option with -req or -new');
      if (signer === null && this.caKeyPath === undefined) this.refuse('We need a private key to sign with, use -key or -CAkey or -CA with private key');
      const usesFile = this.caPath !== undefined && serial === null && (line.value('CAserial') !== undefined || line.has('CAcreateserial'));
      if (request !== null && this.copying !== undefined && this.copying !== 'none' && line.has('clrext')) {
        this.refuse('Must not use -clrext together with -copy_extensions');
      }
      draft = {
        serialNumber: usesFile ? this.obtained(this.numbered()) : serialFrom(undefined, host)!, subject: subject ?? request!.subject, issuer: '',
        notBefore: 0, notAfter: 0, publicKey: forced ?? (signer === null ? request!.publicKey : publicKeyOf(signer)),
        nodes: request === null ? [] : copiedExtensions([], requestExtensionNodes(request), this.copying), trust: undefined, original: null,
      };
    } else {
      const read = this.obtained(loadCertificate(host, line.value('in')));
      draft = { ...draftOf(read), ...(subject === null ? {} : { subject }), publicKey: forced ?? (signer === null ? read.publicKey : publicKeyOf(signer)) };
    }
    return { draft, signer, forced, extensionFile, request };
  }

  private request(): CertificateRequest {
    const { host, line } = this;
    const description = 'certificate request input';
    const text = this.obtained(readInputText(host, line.value('in')), `Unable to load ${description}`);
    const csr = pemToCsr(inputPem(text, 'CERTIFICATE REQUEST'));
    if (csr === null) return this.refuse(withErrors(host, `Unable to load ${description}`, [noStartLine('CERTIFICATE REQUEST')]));
    const parameter = verificationParameterRefusal(line.values('vfyopt'));
    if (parameter !== null) return this.refuse(parameter, 'Error while verifying certificate request self-signature');
    if (signatureScheme(csr.signatureAlgorithm)?.signOnly === true) {
      return this.refuse(withErrors(host, 'Error while verifying certificate request self-signature', [UNKNOWN_SIGNATURE_ALGORITHM]));
    }
    if (!verifyCertificateRequest(csr)) return this.refuse('Certificate request self-signature did not match the contents');
    this.messages.push('Certificate request self-signature ok', `subject=${opensslDistinguishedName(csr.subject)}`);
    return csr;
  }

  private numbered(): Loaded<string> {
    const path = this.line.value('CAserial') ?? `${this.caPath!.replace(/\.[^.]*$/, '')}.srl`;
    return nextSerial(this.host, path, this.line.has('CAcreateserial'));
  }

  private demandSelfSigned(draft: CertificateDraft): void {
    const certificate = draft.original!;
    if (certificate.subject === certificate.issuer) return;
    const subject = `subject=${opensslDistinguishedName(certificate.subject)}`;
    this.refuse(
      subject, 'Error with certificate - error 20 at depth 0', 'unable to get local issuer certificate',
      subject, 'Error with certificate - error 21 at depth 0', 'unable to verify the first certificate',
      'Error with certificate to be certified - should be self-signed',
    );
  }

  private filtered(draft: CertificateDraft): CertificateDraft {
    const names = this.line.value('ext');
    const clears = this.line.has('clrext');
    if (clears && names !== undefined) this.messages.push('Warning: Ignoring -ext since -clrext is given');
    if (!clears && names === undefined) return draft;
    return { ...draft, nodes: clears ? [] : draft.nodes.filter(({ oid }) => names!.includes(objectShortName(oid))) };
  }

  private withTrustOptions(draft: CertificateDraft): CertificateDraft {
    const { line } = this;
    const uses = (name: string): string[] => line.values(name).map((use) => objectByText(use)!.oid);
    const present = draft.trust;
    const trusted = [...(line.has('clrtrust') ? [] : present?.trusted ?? []), ...uses('addtrust')];
    const rejected = [...(line.has('clrreject') ? [] : present?.rejected ?? []), ...uses('addreject')];
    const alias = line.value('setalias') ?? present?.alias;
    const touched = present !== undefined || line.lastOf(['setalias', 'addtrust', 'addreject']) !== undefined;
    return touched ? {
      ...draft, trust: {
        ...(trusted.length === 0 ? {} : { trusted }), ...(rejected.length === 0 ? {} : { rejected }), ...(alias === undefined ? {} : { alias }),
        ...(present?.keyIdentifier === undefined ? {} : { keyIdentifier: present.keyIdentifier }),
      },
    } : draft;
  }

  private signed(draft: CertificateDraft, key: PkiPrivateKey, context: ExtensionContext): X509Certificate {
    const nodes = withKeyIdentifiers(draft.nodes, context);
    const algorithm = this.obtained(chosenSignatureAlgorithm(this.host, { key, digest: this.line.unknown, options: this.line.values('sigopt') }));
    return signCertificate({ ...fieldsOf({ ...draft, nodes }), signatureAlgorithm: algorithm }, key);
  }

  private convertedToRequest(
    draft: CertificateDraft, signer: PkiPrivateKey | null, extensionFile: ExtensionFile | null, context: (key: PkiPrivateKey | null) => ExtensionContext,
    style: NamePrintingStyle, date: DatePrinter, view: TextView,
  ): OpenSslResult {
    const { host, line } = this;
    if (signer === null) return this.refuse('Must specify request signing key using -key');
    if (line.has('clrext') && this.copying !== 'none') return this.refuse('Must not use -clrext together with -copy_extensions');
    for (const oid of [OID.subjectKeyIdentifier, OID.authorityKeyIdentifier]) {
      if (line.value('ext')?.includes(objectShortName(oid))) this.messages.push(`Warning: -ext should not specify copying ${objectShortName(oid)} extension to CSR; ignoring this`);
    }
    const kept = draft.nodes.filter(({ oid }) => oid !== OID.subjectKeyIdentifier && oid !== OID.authorityKeyIdentifier);
    let nodes: readonly ExtensionNode[] = this.copying === undefined || this.copying === 'none' ? [] : kept;
    if (extensionFile !== null) nodes = this.obtained(sectionExtensions(host, extensionFile, context(signer), nodes, 'request extensions'));
    const algorithm = this.obtained(chosenSignatureAlgorithm(host, { key: signer, digest: line.unknown, options: line.values('sigopt') }));
    const request = buildCertificateRequest(draft.subject, { publicKey: draft.publicKey, privateKey: signer }, undefined, typedExtensions(nodes), undefined, algorithm);
    const certificate = finished(draft);
    if (draft.trust !== undefined) withTrust(certificate, draft.trust);
    const written = line.has('noout') ? ''
      : line.wantsDer() ? `${certificateRequestText(request).join('\n')}\n${bytesToFileText(encodeCertificate(certificate))}` : csrToPem(request);
    return this.shown(certificate, style, date, view, written, true);
  }

  private shown(cert: X509Certificate, style: NamePrintingStyle, date: DatePrinter, view: TextView, before: string, silent = false): OpenSslResult {
    const { host, line, messages } = this;
    const target = { path: line.value('out'), mode: silent && line.wantsDer() ? 'binary' as const : 'text' as const };
    let content = before;
    const positions = new Map<string, string>();
    for (const [name, value] of line.inOrder()) {
      for (const field of PRINTED_FIELDS[name] ?? []) { positions.delete(field); positions.set(field, value); }
    }
    for (const [field, value] of positions) {
      const printing = printed(cert, field, value, { digest: line.unknown, style, date, view });
      content += printing.text;
      if (printing.notice !== undefined) messages.push(printing.notice);
      if (printing.stops === true) {
        return finishWith(host, target, content, withErrors(host, messages.join('\n'), [fetchUnsupported(`${line.unknown} : 0`, '<null>')]), 1);
      }
    }
    const checkend = line.value('checkend');
    if (checkend !== undefined) {
      const expires = cert.notAfter < host.now() + Number(checkend) * 1000;
      return finishWith(host, target, `${content}Certificate will${expires ? '' : ' not'} expire\n`, messages.join('\n'), expires ? 1 : 0);
    }
    content += identityChecks(cert, line);
    if (silent || line.has('noout') || line.has('nocert')) return finishWith(host, target, content, messages.join('\n'));
    const trusted = line.lastOf(['trustout', 'setalias', 'addtrust', 'addreject']) !== undefined;
    return line.wantsDer()
      ? finishWith(host, { ...target, mode: 'binary' }, content + (derFromPem(certToPem(cert)) ?? ''), messages.join('\n'))
      : finishWith(host, target, content + (trusted ? trustedCertToPem(cert) : certToPem(cert)), messages.join('\n'));
  }
}

function corrupted(signature: string): string {
  const separator = signature.lastIndexOf(':') + 1;
  const bytes = hexToBytes(signature.slice(separator));
  bytes[bytes.length - 1] ^= 0x01;
  return signature.slice(0, separator) + bytesToHex(bytes);
}

export function identityChecks(cert: X509Certificate, line: CommandLine): string {
  const checks: readonly (readonly [string, string, (value: string) => boolean])[] = [
    ['checkhost', 'Hostname', (name) => presentsHost(factsOf(cert), name)], ['checkemail', 'Email', (address) => presentsMailbox(factsOf(cert), address)],
    ['checkip', 'IP', (address) => presentsAddress(factsOf(cert), address)],
  ];
  return checks.map(([name, title, matches]) => {
    const value = line.value(name);
    return value === undefined ? '' : `${title} ${value} does${matches(value) ? '' : ' NOT'} match certificate\n`;
  }).join('');
}

const SINGLE_FIELDS = [
  'subject', 'issuer', 'serial', 'next_serial', 'startdate', 'enddate', 'issuer_hash', 'subject_hash', 'subject_hash_old', 'issuer_hash_old', 'alias', 'email',
  'ocsp_uri', 'purpose', 'pubkey', 'modulus', 'text', 'fingerprint', 'ext', 'ocspid',
];

const PRINTED_FIELDS: Readonly<Record<string, readonly string[]>> = {
  ...Object.fromEntries(SINGLE_FIELDS.map((name) => [name, [name]])), hash: ['subject_hash'], dates: ['startdate', 'enddate'],
};

interface PrintingStyle { readonly digest: string | null; readonly style: NamePrintingStyle; readonly date: DatePrinter; readonly view: TextView }
interface Printing { readonly text: string; readonly notice?: string; readonly stops?: boolean }

function modulusText(cert: X509Certificate): string {
  const rsa = materialToPublicKey(cert.publicKey.material);
  return `Modulus=${rsa === null ? 'No modulus for this public key type' : rsa.n.toString(16).toUpperCase()}\n`;
}

const lines = (rows: readonly string[]): string => rows.map((row) => `${row}\n`).join('');
const upperHash = (bytes: Uint8Array): string => bytesToHex(sha1(bytes)).toUpperCase();

function mailboxes(cert: X509Certificate): string[] {
  const named = splitDistinguishedName(cert.subject).filter(({ type }) => type === 'emailAddress').map(({ value }) => value);
  const alternative = (cert.extensions?.subjectAltName ?? []).filter((entry) => entry.startsWith('email:')).map((entry) => entry.slice('email:'.length));
  return [...new Set([...named, ...alternative])];
}

function responderAddresses(cert: X509Certificate): string[] {
  const access = certificateExtensionNodes(cert).find(({ oid }) => oid === OID.authorityInfoAccess);
  return access === undefined ? [] : children(parseDer(access.value)).flatMap((description) => {
    const [method, location] = children(description);
    return oidValue(method) === OID.ocsp && location.tag === URI_NAME ? [bytesToUtf8(location.content)] : [];
  });
}

function printed(cert: X509Certificate, name: string, value: string, { digest: digestName, style, date, view }: PrintingStyle): Printing {
  const named = (label: string, encoded: Uint8Array): string => titledName(`${label}=`, parseDer(encoded), style);
  switch (name) {
    case 'subject': return { text: named('subject', subjectNameDerOf(cert)) };
    case 'issuer': return { text: named('issuer', issuerNameDerOf(cert)) };
    case 'serial': return { text: `serial=${shownSerial(cert.serialNumber)}\n` };
    case 'next_serial': return { text: `${shownSerial((BigInt(`0x${cert.serialNumber}`) + 1n).toString(16))}\n` };
    case 'startdate': return { text: `notBefore=${date(cert.notBefore)}\n` };
    case 'enddate': return { text: `notAfter=${date(cert.notAfter)}\n` };
    case 'subject_hash': return { text: `${nameHash(subjectNameDerOf(cert))}\n` };
    case 'issuer_hash': return { text: `${nameHash(issuerNameDerOf(cert))}\n` };
    case 'subject_hash_old': return { text: `${oldNameHash(subjectNameDerOf(cert))}\n` };
    case 'issuer_hash_old': return { text: `${oldNameHash(issuerNameDerOf(cert))}\n` };
    case 'alias': return { text: `${trustOf(cert)?.alias ?? '<No Alias>'}\n` };
    case 'email': return { text: lines(mailboxes(cert)) };
    case 'ocsp_uri': return { text: lines([...new Set(responderAddresses(cert))]) };
    case 'purpose': return { text: lines(purposeLines(cert)) };
    case 'pubkey': return { text: publicKeyToPem(cert.publicKey) };
    case 'modulus': return { text: modulusText(cert) };
    case 'ocspid': return {
      text: `        Subject OCSP hash: ${upperHash(subjectNameDerOf(cert))}\n        Public key OCSP hash: ${upperHash(subjectPublicKeyBitsOf(cert.publicKey))}\n`,
    };
    case 'text': return { text: lines(certificateText(cert, (dn) => embeddedName(dn, style, 12), view)) };
    case 'fingerprint': {
      const digest = findDigest(digestName ?? 'sha1');
      if (digest === null) return { text: '', notice: 'Unknown digest', stops: true };
      const hex = bytesToHex(digest.hash.digest(encodeCertificate(cert))).toUpperCase();
      return { text: `${digestName ?? 'SHA1'} Fingerprint=${hex.match(/../g)!.join(':')}\n` };
    }
    case 'ext': return certificateExtensionNodes(cert).length === 0
      ? { text: '', notice: 'No extensions in certificate' } : selectedText(cert, value);
    default: return { text: '' };
  }
}

function selectedText(cert: X509Certificate, value: string): Printing {
  const names = value.split(',').filter((name) => name !== '');
  if (names.length === 0) return { text: `Invalid extension names: ${value}\n` };
  const selected = selectedExtensions(cert, names);
  return { text: selected.length === 0 ? `No extensions matched with ${value}\n` : lines(extensionTextLines(selected, '')) };
}

export function runX509(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(X509_TABLE, argv);
  if (parsed.ok === false) return parsed.result;
  if (parsed.line.rest.length > 0) return parsed.line.usageError();
  return resultOf(() => new X509Session(host, parsed.line).run());
}

export function certificateRequestText(
  csr: CertificateRequest, nameText: (name: DerNode) => string = oneLineName, view: TextView = FULL_VIEW,
): string[] {
  const requested = extensionTextLines(requestExtensionNodes(csr), '                ', view.unknown);
  const typed = (csr.attributes ?? []).map(({ type, value }) => `            ${type.padEnd(25)}:${value}`);
  const part = (name: TextPart, rows: readonly string[]): readonly string[] => (view.omitted.has(name) ? [] : rows);
  return [
    ...part('header', ['Certificate Request:', '    Data:']),
    ...part('version', ['        Version: 1 (0x0)']),
    ...part('subject', [nameLine('Subject', nameText(requestSubjectNode(csr)))]),
    ...part('pubkey', publicKeyTextLines(csr.publicKey)),
    ...part('attributes', ['        Attributes:', ...(typed.length === 0 && requested.length === 0 ? ['            (none)'] : typed)]),
    ...part('extensions', ['            Requested Extensions:', ...requested]),
    ...part('sigdump', signatureTextLines(csr.signatureAlgorithm, csr.signature)),
  ];
}

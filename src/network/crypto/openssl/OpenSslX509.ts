import { bytesToHex } from '@/crypto/encoding';
import { materialToPublicKey } from '@/crypto/rsa';
import { certificateMatchesHostname } from '@/network/pki/CertificateVerifier';
import { verifyCertificateRequest } from '@/network/pki/CertificateSigningRequest';
import { parseDer } from '@/network/pki/der/Asn1';
import { embeddedName, nameStyleFrom, titledName, type NamePrintingStyle } from '@/network/pki/der/NamePrinting';
import { opensslDistinguishedName } from '@/network/pki/der/DistinguishedName';
import { requestExtensionNodes } from '@/network/pki/der/CsrDer';
import { encodeCertificate, issuerNameDerOf, subjectNameDerOf } from '@/network/pki/der/X509Der';
import { privateKeyPairsWith } from '@/network/pki/keyPairing';
import { certToPem, derFromPem, pemToCsr, publicKeyToPem, type CertificateRequest } from '@/network/pki/pem';
import { publicKeyOf, type PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { signCertificate, type X509Certificate } from '@/network/pki/X509Certificate';
import { chosenSignatureAlgorithm, verificationParameterRefusal } from './OpenSslCertificateSigning';
import { certificateText, extensionTextLines, nameHash, oldNameHash, purposeLines, selectedExtensions } from './OpenSslCertificateText';
import { findDigest } from './OpenSslDigests';
import { noStartLine, openFailed, withErrors, type QueuedError } from './OpenSslErrorQueue';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { strerror } from '@/network/core/Errno';
import { finishWith, loaded, readInputText, refused, type Loaded } from './OpenSslIo';
import { inputPem, loadCertificate, loadPrivateKey, passPhraseFailure, passPhraseSource } from './OpenSslKeys';
import {
  HELP_OPTION, more, option, parseCommandLine, parseLong, PROVIDER_OPTIONS, RANDOM_OPTIONS, section, type CommandLine, type OptionTable,
} from './OpenSslOptions';
import { dateStyleFrom, publicKeyTextLines, type DatePrinter, shownSerial, signatureTextLines } from './OpenSslText';
import { configString, readConfiguration, type ConfigFile } from './OpenSslConfig';
import { buildExtensions, withKeyIdentifiers, type CertificateExtensions, type ExtensionBuild } from './X509v3Config';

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

const UNIMPLEMENTED = [
  'new', 'x509toreq', 'certopt', 'ocspid', 'preserve_dates', 'subj', 'force_pubkey', 'badsig',
  'trustout', 'setalias', 'clrtrust', 'addtrust', 'clrreject', 'addreject', 'checkemail',
];

const DEFAULT_DAYS = 30;
const DAY_MS = 86_400_000;
const RANDOM_SERIAL_BYTES = 20;

const notImplemented = (name: string): OpenSslResult => fail(`openssl: '${name}' is not implemented in this simulator`);

const extensionSectionOf = (config: ConfigFile, requested: string | undefined): string =>
  requested ?? configString(config, 'default', 'extensions') ?? 'default';

export interface ExtensionSource {
  readonly file: string | undefined;
  readonly section: string | undefined;
  readonly inherited: CertificateExtensions | undefined;
}

export function extensionFailure(host: OpenSslHost, summary: string, build: ExtensionBuild & { readonly ok: false }): string {
  return build.unimplemented === undefined ? withErrors(host, summary, build.queue) : `openssl: '${build.unimplemented}' is not implemented in this simulator`;
}

export function extensionsFromFile(
  host: OpenSslHost, source: ExtensionSource, subject: { readonly publicKey: { readonly material: string } }, issuer: X509Certificate,
): { readonly extensions: CertificateExtensions | undefined } | { readonly error: string } {
  if (source.file === undefined) {
    return {
      extensions: source.inherited === undefined ? undefined
        : withKeyIdentifiers(source.inherited, { publicKey: subject.publicKey, issuer, selfSigned: issuer.publicKey.material === subject.publicKey.material }),
    };
  }
  const read = readConfiguration(host, 'x509', source.file);
  if (read.ok === false) return { error: read.error };
  const config = read.value;
  const name = extensionSectionOf(config, source.section);
  const entries = config.sections.get(name);
  if (entries === undefined) return { error: `Error checking extension section ${name}` };
  const context = { publicKey: subject.publicKey, issuer, selfSigned: issuer.publicKey.material === subject.publicKey.material };
  const checked = buildExtensions(entries, config, { ...context, checkOnly: true }, name);
  if (checked.ok === false) return { error: extensionFailure(host, `Error checking extension section ${name}`, checked) };
  const built = buildExtensions(entries, config, context, name);
  if (built.ok === false) return { error: extensionFailure(host, `Error adding extensions from section ${name}`, built) };
  return { extensions: withKeyIdentifiers({ ...source.inherited, ...built.extensions }, context) };
}

const SHORT_LINE: QueuedError = {
  code: 0x06800096, library: 'asn1 encoding routines', routine: 'a2i_ASN1_INTEGER', reason: 'short line', file: '../crypto/asn1/f_int.c', line: 140,
};

export const KEY_MISMATCH: QueuedError = {
  code: 0x05800074, library: 'x509 certificate routines', routine: 'X509_check_private_key', reason: 'key values mismatch',
  file: '../crypto/x509/x509_cmp.c', line: 405,
};

type Signer = { readonly certificate: X509Certificate | null; readonly key: PkiPrivateKey };
type Prepared = { readonly cert: X509Certificate; readonly messages: readonly string[] } | { readonly refusal: OpenSslResult };

const refusal = (...messages: readonly string[]): { readonly refusal: OpenSslResult } => ({ refusal: fail(messages.filter((text) => text !== '').join('\n')) });

export function serialFrom(text: string | undefined, host: OpenSslHost): string | null {
  if (text === undefined) {
    const bytes = host.randomBytes(RANDOM_SERIAL_BYTES);
    bytes[0] &= 0x7f;
    return bytesToHex(bytes);
  }
  if (/^0[xX][0-9a-fA-F]+$/.test(text)) return text.slice(2);
  return /^\d+$/.test(text) ? BigInt(text).toString(16) : null;
}

function serialFileFor(caPath: string, line: CommandLine): string {
  return line.value('CAserial') ?? `${caPath.replace(/\.[^.]*$/, '')}.srl`;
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

function requestOf(host: OpenSslHost, line: CommandLine): { readonly csr: CertificateRequest; readonly messages: string[] } | { readonly refusal: OpenSslResult } {
  const description = 'certificate request input';
  const read = readInputText(host, line.value('in'));
  if (read.ok === false) return refusal(read.error, `Unable to load ${description}`);
  const csr = pemToCsr(inputPem(read.value, 'CERTIFICATE REQUEST'));
  if (csr === null) return refusal(withErrors(host, `Unable to load ${description}`, [noStartLine('CERTIFICATE REQUEST')]));
  const parameter = verificationParameterRefusal(line.values('vfyopt'));
  if (parameter !== null) return refusal(parameter, 'Error while verifying certificate request self-signature');
  if (!verifyCertificateRequest(csr)) return refusal('Certificate request self-signature did not match the contents');
  return { csr, messages: ['Certificate request self-signature ok', `subject=${opensslDistinguishedName(csr.subject)}`] };
}

function signerFor(host: OpenSslHost, line: CommandLine, passPhrase: string | null): Signer | { readonly refusal: OpenSslResult } {
  const caPath = line.value('CA');
  if (caPath === undefined) {
    const key = loadPrivateKey(host, line.value(line.lastOf(['key', 'signkey']) ?? 'key'), passPhrase);
    return key.ok === false ? refusal(key.error) : { certificate: null, key: key.value };
  }
  const authority = loadCertificate(host, caPath, 'CA certificate');
  if (authority.ok === false) return refusal(authority.error);
  const key = loadPrivateKey(host, line.value('CAkey') ?? caPath, passPhrase, 'CA private key');
  if (key.ok === false) return refusal(key.error);
  if (!privateKeyPairsWith(authority.value.publicKey, key.value)) {
    return refusal(withErrors(host, 'CA certificate and CA private key do not match', [KEY_MISMATCH]));
  }
  return { certificate: authority.value, key: key.value };
}

function issue(host: OpenSslHost, line: CommandLine, passPhrase: string | null): Prepared {
  const selfKey = line.lastOf(['key', 'signkey']);
  if (selfKey !== undefined && line.value('CA') !== undefined) return refusal('Cannot use both -key/-signkey and -CA option');
  const ignored = line.value('extfile') === undefined && line.value('extensions') !== undefined
    ? ['Warning: ignoring -extensions option without -extfile'] : [];
  if (line.value('CA') === undefined && line.value('CAkey') !== undefined) ignored.push('Warning: ignoring -CAkey option since no -CA option is given');
  if (line.value('extfile') !== undefined) {
    const readable = readConfiguration(host, 'x509', line.value('extfile')!);
    if (readable.ok === false) return refusal(...ignored, readable.error);
    const config = readable.value;
    const name = extensionSectionOf(config, line.value('extensions'));
    const entries = config.sections.get(name);
    const checked = entries === undefined ? null : buildExtensions(entries, config, { publicKey: { material: '' }, checkOnly: true }, name);
    if (checked === null) return refusal(...ignored, `Error checking extension section ${name}`);
    if (checked.ok === false) return refusal(...ignored, extensionFailure(host, `Error checking extension section ${name}`, checked));
  }
  const request = requestOf(host, line);
  if ('refusal' in request) return request;
  const messages = [...ignored, ...request.messages];
  const refuseAfter = (text: string): Prepared => refusal(...messages, text);
  if (selfKey === undefined && line.value('CA') === undefined && line.value('CAkey') === undefined) {
    return refuseAfter('We need a private key to sign with, use -key or -CAkey or -CA with private key');
  }
  const requestedSerial = serialFrom(line.value('set_serial'), host);
  if (requestedSerial === null) return refuseAfter('x509: Use -help for summary.');
  const signer = signerFor(host, line, passPhrase);
  if ('refusal' in signer) return refuseAfter(signer.refusal.stderr);
  const algorithm = chosenSignatureAlgorithm(host, { key: signer.key, digest: line.unknown, options: line.values('sigopt') });
  if (algorithm.ok === false) return refuseAfter(algorithm.error);

  const { csr } = request;
  let serial = requestedSerial;
  const caPath = line.value('CA');
  if (caPath !== undefined && line.value('set_serial') === undefined && (line.value('CAserial') !== undefined || line.has('CAcreateserial'))) {
    const numbered = nextSerial(host, serialFileFor(caPath, line), line.has('CAcreateserial'));
    if (numbered.ok === false) return refuseAfter(numbered.error);
    serial = numbered.value;
  }
  const issuer = signer.certificate ?? ({
    subject: csr.subject, issuer: csr.subject, publicKey: publicKeyOf(signer.key), serialNumber: serial,
  } as unknown as X509Certificate);
  const copies = line.value('copy_extensions');
  if (copies !== undefined && !['none', 'copy', 'copyall'].includes(copies)) return refuseAfter(`Invalid extension copy option: "${copies}"`);
  const inherited = copies === 'copy' || copies === 'copyall' ? csr.extensions as CertificateExtensions | undefined : undefined;
  const subjectKey = signer.certificate === null ? publicKeyOf(signer.key) : csr.publicKey;
  const built = extensionsFromFile(host, { file: line.value('extfile'), section: line.value('extensions'), inherited }, { publicKey: subjectKey }, issuer);
  if ('error' in built) return refuseAfter(built.error);
  const now = host.now();
  const days = line.value('days') === undefined ? DEFAULT_DAYS : parseLong(line.value('days')!) ?? DEFAULT_DAYS;
  const cert = signCertificate({
    version: 3, serialNumber: serial, subject: csr.subject, issuer: issuer.subject, notBefore: now, notAfter: now + days * DAY_MS,
    publicKey: subjectKey, signatureAlgorithm: algorithm.value,
    ...(built.extensions === undefined ? {} : { extensions: built.extensions }),
  }, signer.key);
  return { cert, messages };
}

function modulusText(cert: X509Certificate): string {
  const rsa = materialToPublicKey(cert.publicKey.material);
  return `Modulus=${rsa === null ? 'No modulus for this public key type' : rsa.n.toString(16).toUpperCase()}\n`;
}

const lines = (rows: readonly string[]): string => rows.map((row) => `${row}\n`).join('');

interface Printing { readonly text: string; readonly notice: string }

function printed(host: OpenSslHost, cert: X509Certificate, name: string, value: string, line: CommandLine, style: NamePrintingStyle, date: DatePrinter): Printing {
  const shown = (text: string, notice = ''): Printing => ({ text, notice });
  const dated = (label: string, when: number): string => `${label}=${date(when)}\n`;
  const named = (label: string, encoded: Uint8Array): string => titledName(`${label}=`, parseDer(encoded), style);
  switch (name) {
    case 'subject': return shown(named('subject', subjectNameDerOf(cert)));
    case 'issuer': return shown(named('issuer', issuerNameDerOf(cert)));
    case 'serial': return shown(`serial=${shownSerial(cert.serialNumber)}\n`);
    case 'next_serial': return shown(`${shownSerial((BigInt(`0x${cert.serialNumber}`) + 1n).toString(16))}\n`);
    case 'startdate': return shown(dated('notBefore', cert.notBefore));
    case 'enddate': return shown(dated('notAfter', cert.notAfter));
    case 'dates': return shown(dated('notBefore', cert.notBefore) + dated('notAfter', cert.notAfter));
    case 'hash': case 'subject_hash': return shown(`${nameHash(subjectNameDerOf(cert))}\n`);
    case 'issuer_hash': return shown(`${nameHash(issuerNameDerOf(cert))}\n`);
    case 'subject_hash_old': return shown(`${oldNameHash(subjectNameDerOf(cert))}\n`);
    case 'issuer_hash_old': return shown(`${oldNameHash(issuerNameDerOf(cert))}\n`);
    case 'alias': return shown('<No Alias>\n');
    case 'email': return shown(lines((cert.extensions?.subjectAltName ?? []).filter((entry) => entry.startsWith('email:')).map((entry) => entry.slice(6))));
    case 'ocsp_uri': return shown(lines((cert.extensions?.authorityInfoAccess ?? []).filter((access) => access.method === 'OCSP').map((access) => access.uri)));
    case 'purpose': return shown(lines(purposeLines(cert)));
    case 'pubkey': return shown(publicKeyToPem(cert.publicKey));
    case 'modulus': return shown(modulusText(cert));
    case 'text': return shown(lines(certificateText(cert, (dn) => embeddedName(dn, style, 12))));
    case 'fingerprint': {
      const digest = findDigest(line.unknown ?? 'sha1');
      if (digest === null) return shown('', 'Unknown digest');
      const hex = bytesToHex(digest.hash.digest(encodeCertificate(cert))).toUpperCase();
      return shown(`${line.unknown ?? 'SHA1'} Fingerprint=${hex.match(/../g)!.join(':')}\n`);
    }
    case 'ext': {
      const selected = selectedExtensions(cert, value.split(',').map((part) => part.trim()));
      return selected.length === 0 ? shown('', 'No extensions in certificate') : shown(lines(extensionTextLines(selected, '')));
    }
    default: return shown('');
  }
}

export function runX509(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(X509_TABLE, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 0) return line.usageError();
  const unimplemented = line.lastOf(UNIMPLEMENTED);
  if (unimplemented !== undefined) return notImplemented(`x509 -${unimplemented}`);
  const style = nameStyleFrom(line.values('nameopt'));
  if (style === null) return line.usageError();
  const date = dateStyleFrom(line.value('dateopt'));
  if (date === null) return fail(`Invalid date format: ${line.value('dateopt')}`);
  const passIn = passPhraseSource(host, line.value('passin'));
  if (passIn.ok === false) return fail(passPhraseFailure(host, line.value('passin')!, 'Error getting password', passIn.error));

  let cert: X509Certificate;
  let messages: string[] = [];
  if (line.has('req')) {
    const issued = issue(host, line, passIn.value);
    if ('refusal' in issued) return issued.refusal;
    cert = issued.cert;
    messages = [...issued.messages];
  } else {
    if (line.lastOf(['CA', 'key', 'signkey', 'extfile', 'set_serial']) !== undefined) return notImplemented(`x509 -${line.lastOf(['CA', 'key', 'signkey', 'extfile', 'set_serial'])} without -req`);
    const read = loadCertificate(host, line.value('in'));
    if (read.ok === false) return fail(`${read.error}\nUnable to load certificate`);
    cert = read.value;
  }

  let content = '';
  for (const [name, value] of line.inOrder()) {
    const printing = printed(host, cert, name, value, line, style, date);
    content += printing.text;
    if (printing.notice !== '') messages.push(printing.notice);
  }
  const target = { path: line.value('out'), mode: 'text' as const };
  const checkend = line.value('checkend');
  if (checkend !== undefined) {
    const expires = cert.notAfter < host.now() + Number(checkend) * 1000;
    return finishWith(host, target, `${content}Certificate will${expires ? '' : ' not'} expire\n`, messages.join('\n'), expires ? 1 : 0);
  }
  const hostname = line.value('checkhost');
  if (hostname !== undefined) content += `Hostname ${hostname} does${certificateMatchesHostname(cert, hostname) ? '' : ' NOT'} match certificate\n`;
  const address = line.value('checkip');
  if (address !== undefined) content += `IP ${address} does${certificateMatchesHostname(cert, address) ? '' : ' NOT'} match certificate\n`;
  if (line.has('noout') || line.has('nocert')) return finishWith(host, target, content, messages.join('\n'));
  const pem = certToPem(cert);
  return line.wantsDer()
    ? finishWith(host, { ...target, mode: 'binary' }, content + (derFromPem(pem) ?? ''), messages.join('\n'))
    : finishWith(host, target, content + pem, messages.join('\n'));
}

export function certificateRequestText(csr: CertificateRequest): string[] {
  const requested = extensionTextLines(requestExtensionNodes(csr), '                ');
  const typed = (csr.attributes ?? []).map(({ type, value }) => `            ${type.padEnd(25)}:${value}`);
  return [
    'Certificate Request:',
    '    Data:',
    '        Version: 1 (0x0)',
    `        Subject: ${opensslDistinguishedName(csr.subject)}`,
    ...publicKeyTextLines(csr.publicKey),
    '        Attributes:',
    ...(typed.length === 0 && requested.length === 0 ? ['            (none)'] : typed),
    '            Requested Extensions:', ...requested,
    ...signatureTextLines(csr.signatureAlgorithm, csr.signature),
  ];
}

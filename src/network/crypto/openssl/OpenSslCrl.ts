import { bytesToHex } from '@/crypto/encoding';
import { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import { parseDer } from '@/network/pki/der/Asn1';
import { crlEntryNodes, crlExtensionNodes, crlIssuerNode, crlVersionOf, encodeCrl, tbsBytesOfCrl, type CrlEntryNode } from '@/network/pki/der/CrlDer';
import { sameName } from '@/network/pki/der/DistinguishedName';
import { embeddedName, nameStyleFrom, ONE_LINE_NAME, titledName, type NamePrintingStyle } from '@/network/pki/der/NamePrinting';
import { crlToPem, derFromPem } from '@/network/pki/pem';
import { CRL_OPTIONS } from './ContainerOptionTables';
import { extensionTextLines } from './ExtensionText';
import { nameHash, oldNameHash } from './OpenSslCertificateText';
import { findDigest } from './OpenSslDigests';
import { fetchUnsupported, withErrors, type QueuedError } from './OpenSslErrorQueue';
import { corruptedSignature } from './OpenSslSigning';
import { chosenSignatureAlgorithm, itemVerificationErrors } from './OpenSslCertificateSigning';
import { crlDifference, type CrlDifferenceProblem } from '@/network/pki/crlDifference';
import { publicKeyOf } from '@/network/pki/PkiKeyPair';
import { loaded, refused, type Loaded } from './OpenSslIo';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { loadPrivateKey, loadRevocationList } from './OpenSslKeys';
import { parseCommandLine, type CommandLine } from './OpenSslOptions';
import { dateStyleFrom, pssLines, signatureName, signatureTextLines, type DatePrinter } from './OpenSslText';
import { Transcript } from './OpenSslTranscript';
import { anchorsFrom } from './OpenSslTrust';

const NEVER = Number.MAX_SAFE_INTEGER;
const VERIFYING_OPTIONS = ['verify', 'CAfile', 'CApath', 'CAstore'];

function dated(when: number, print: DatePrinter): string {
  return when === NEVER ? 'NONE' : print(when);
}

function serialDigits(entry: CrlEntryNode): string {
  const hex = bytesToHex(entry.serial).toUpperCase();
  return hex === '' ? '00' : hex;
}

export function crlText(crl: CertificateRevocationList, style: NamePrintingStyle = ONE_LINE_NAME): string {
  const print = dateStyleFrom(undefined)!;
  const version = crlVersionOf(crl);
  const extensions = crlExtensionNodes(crl);
  const entries = crlEntryNodes(crl);
  const lines = [
    'Certificate Revocation List (CRL):', `        Version ${version} (0x${version - 1})`, `        Signature Algorithm: ${signatureName(crl.signatureAlgorithm)}`,
    ...pssLines(crl.signatureAlgorithm, '        '),
    `        Issuer: ${embeddedName(crlIssuerNode(crl), style)}`, `        Last Update: ${print(crl.thisUpdate)}`,
    `        Next Update: ${dated(crl.nextUpdate, print)}`,
    ...(extensions.length === 0 ? [] : ['        CRL extensions:', ...extensionTextLines(extensions, '            ')]),
    entries.length === 0 ? 'No Revoked Certificates.' : 'Revoked Certificates:',
    ...entries.flatMap((entry) => [
      `    Serial Number: ${serialDigits(entry)}`, `        Revocation Date: ${print(entry.revocationDate)}`,
      ...(entry.extensions.length === 0 ? [] : ['        CRL entry extensions:', ...extensionTextLines(entry.extensions, '            ')]),
    ]),
    ...signatureTextLines(crl.signatureAlgorithm, crl.signature),
  ];
  return lines.map((line) => `${line}\n`).join('');
}

function numberText(crl: CertificateRevocationList): string {
  const node = crlExtensionNodes(crl).find((extension) => extension.oid === '2.5.29.20');
  return node === undefined ? '<NONE>' : `0x${bytesToHex(parseDer(node.value).content).toUpperCase()}`;
}

interface CrlPrinting { readonly style: NamePrintingStyle; readonly date: DatePrinter; readonly titled: boolean }

function printedField(crl: CertificateRevocationList, option: string, line: CommandLine, printing: CrlPrinting): string {
  const issuerNode = crlIssuerNode(crl);
  const issuer = issuerNode.raw;
  const title = (text: string): string => (printing.titled ? text : '');
  switch (option) {
    case 'issuer': return titledName('issuer=', issuerNode, printing.style);
    case 'crlnumber': return `crlNumber=${numberText(crl)}\n`;
    case 'hash': return `${title('issuer name hash=')}${nameHash(issuer)}\n`;
    case 'hash_old': return `${title('issuer name old hash=')}${oldNameHash(issuer)}\n`;
    case 'lastupdate': return `lastUpdate=${printing.date(crl.thisUpdate)}\n`;
    case 'nextupdate': return `nextUpdate=${dated(crl.nextUpdate, printing.date)}\n`;
    case 'fingerprint': {
      const digest = findDigest(line.unknown ?? 'sha1');
      if (digest === null) return '';
      return `${digest.label} Fingerprint=${bytesToHex(digest.hash.digest(encodeCrl(crl))).toUpperCase().match(/../g)!.join(':')}\n`;
    }
    default: return '';
  }
}

const PRINTED_FIELDS = ['issuer', 'crlnumber', 'hash', 'hash_old', 'lastupdate', 'nextupdate', 'fingerprint'];

const differenceError = (reason: number, text: string, line: number): QueuedError => ({
  code: 0x05800000 + reason, library: 'x509 certificate routines', routine: 'X509_CRL_diff', reason: text, file: '../crypto/x509/x509_vfy.c', line,
});

const DIFFERENCE_ERRORS: Readonly<Record<CrlDifferenceProblem, QueuedError>> = {
  'already-delta': differenceError(127, 'crl already delta', 2023), 'no-number': differenceError(130, 'no crl number', 2028),
  'issuer-mismatch': differenceError(129, 'issuer mismatch', 2034), 'authority-key-mismatch': differenceError(110, 'akid mismatch', 2039),
  'distribution-point-mismatch': differenceError(128, 'idp mismatch', 2043), 'not-newer': differenceError(132, 'newer crl not newer', 2048),
  'verify-failure': differenceError(131, 'crl verify failure', 2054),
};

function deltaBetween(host: OpenSslHost, base: CertificateRevocationList, path: string, line: CommandLine): Loaded<CertificateRevocationList> {
  const keyFile = line.value('key');
  if (keyFile === undefined) return refused('Missing CRL signing key');
  const newer = loadRevocationList(host, path, 'other CRL');
  if (newer.ok === false) return refused(`${newer.error}\nUnable to load other CRL`);
  const key = loadPrivateKey(host, keyFile, null, 'CRL signing key');
  if (key.ok === false) return key;
  const algorithm = chosenSignatureAlgorithm(host, { key: key.value, digest: line.unknown ?? 'sha1', options: [] });
  if (algorithm.ok === false) return algorithm;
  const difference = crlDifference(base, newer.value, key.value, algorithm.value);
  if (typeof difference !== 'string') return loaded(difference);
  const signer = publicKeyOf(key.value);
  const unsigned = difference === 'verify-failure' ? [base, newer.value].find((list) => !list.isValidSignature(signer))! : null;
  const errors = unsigned === null ? [] : itemVerificationErrors({
    key: signer, content: tbsBytesOfCrl(unsigned), algorithm: unsigned.signatureAlgorithm, signature: unsigned.signature,
  });
  return refused(withErrors(host, 'Error creating delta CRL', [...errors, DIFFERENCE_ERRORS[difference]]));
}

export function runCrl(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(CRL_OPTIONS, argv, (path) => host.readErrno(path) === 'EISDIR');
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  const date = dateStyleFrom(line.value('dateopt'));
  if (date === null) return line.usageError();
  const style = nameStyleFrom(line.values('nameopt'));
  if (style === null || line.rest.length > 0) return line.usageError();
  if (line.unknown !== null && findDigest(line.unknown) === null) {
    return fail(withErrors(
      host, `crl: Unknown option or message digest: ${line.unknown}\ncrl: Use -help for summary.`, [fetchUnsupported(`${line.unknown} : 0`, '<null>')],
    ));
  }
  const read = loadRevocationList(host, line.value('in'), 'CRL');
  if (read.ok === false) return fail(`${read.error}\nUnable to load CRL`);
  let crl = read.value;

  const transcript = new Transcript();
  const refuse = (message: string): OpenSslResult => { transcript.say(message); return transcript.result(host, { path: undefined, mode: 'text' }, 1); };
  if (line.lastOf(VERIFYING_OPTIONS) !== undefined) {
    const anchors = anchorsFrom(host, line);
    if (anchors.ok === false) return refuse(anchors.error);
    const issuer = anchors.value.find((candidate) => sameName(candidate.subject, crl.issuer));
    if (issuer === undefined) return refuse('Error getting CRL issuer certificate');
    transcript.say(crl.isValidSignature(issuer.publicKey) ? 'verify OK' : 'verify failure');
  }
  const newer = line.value('gendelta');
  if (newer !== undefined) {
    const difference = deltaBetween(host, crl, newer, line);
    if (difference.ok === false) return refuse(difference.error);
    crl = difference.value;
  }
  if (line.has('badsig')) crl = CertificateRevocationList.fromParsed(crl, corruptedSignature(crl.signature), tbsBytesOfCrl(crl));
  const asked = [...new Map(line.inOrder().filter(([option]) => PRINTED_FIELDS.includes(option)).map(([option], index) => [option, index]))]
    .sort(([, left], [, right]) => left - right).map(([option]) => option);
  const fields = asked.map((option) => printedField(crl, option, line, { style, date, titled: asked.length > 1 })).join('');
  const text = line.has('text') ? crlText(crl, style) : '';
  const binary = line.wantsDer() && !line.has('noout');
  const pem = crlToPem(crl);
  const encoded = line.has('noout') ? '' : binary ? derFromPem(pem) ?? '' : pem;
  const target = { path: line.value('out'), mode: binary ? 'binary' as const : 'text' as const };
  if (target.path === undefined) {
    transcript.print(fields + text + encoded);
    return transcript.result(host, target);
  }
  transcript.print(text + encoded);
  return { ...transcript.result(host, target), output: fields };
}

import { bytesToHex } from '@/crypto/encoding';
import type { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import { parseDer } from '@/network/pki/der/Asn1';
import { crlEntryNodes, crlExtensionNodes, crlIssuerNode, crlVersionOf, encodeCrl, type CrlEntryNode } from '@/network/pki/der/CrlDer';
import { sameName } from '@/network/pki/der/DistinguishedName';
import { embeddedName, nameStyleFrom, ONE_LINE_NAME, titledName, type NamePrintingStyle } from '@/network/pki/der/NamePrinting';
import { crlToPem, derFromPem } from '@/network/pki/pem';
import { CRL_OPTIONS } from './ContainerOptionTables';
import { extensionTextLines } from './ExtensionText';
import { nameHash, oldNameHash } from './OpenSslCertificateText';
import { findDigest } from './OpenSslDigests';
import { fetchUnsupported, withErrors } from './OpenSslErrorQueue';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { loadRevocationList } from './OpenSslKeys';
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
  const crl = read.value;

  const transcript = new Transcript();
  const refuse = (message: string): OpenSslResult => { transcript.say(message); return transcript.result(host, { path: undefined, mode: 'text' }, 1); };
  if (line.lastOf(VERIFYING_OPTIONS) !== undefined) {
    const anchors = anchorsFrom(host, line);
    if (anchors.ok === false) return refuse(anchors.error);
    const issuer = anchors.value.find((candidate) => sameName(candidate.subject, crl.issuer));
    if (issuer === undefined) return refuse('Error getting CRL issuer certificate');
    transcript.say(crl.isValidSignature(issuer.publicKey) ? 'verify OK' : 'verify failure');
  }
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

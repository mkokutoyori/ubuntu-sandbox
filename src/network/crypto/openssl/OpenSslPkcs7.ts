import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import type { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import { children, der, DerError, parseDer } from '@/network/pki/der/Asn1';
import { COMPATIBLE_NAME, embeddedName } from '@/network/pki/der/NamePrinting';
import { decodeCertificate, encodeCertificate } from '@/network/pki/der/X509Der';
import { armourDer, certToPem, crlToPem, derFromPem, pemToCertChain, pemToCrl, splitPemChain } from '@/network/pki/pem';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { asn1LibraryError, readDerElement } from './Asn1Dump';
import { asn1ItemText } from './Asn1ItemPrint';
import { CRL2PKCS7_OPTIONS, NSEQ_OPTIONS, PKCS7_OPTIONS } from './ContainerOptionTables';
import { certificateText } from './OpenSslCertificateText';
import { crlText } from './OpenSslCrl';
import { noStartLine, openFailed, withErrors, type QueuedError } from './OpenSslErrorQueue';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { finishWith, readInputText } from './OpenSslIo';
import { certificateNameText } from './OpenSslKeys';
import { parseCommandLine } from './OpenSslOptions';
import { armouredStructure, certificateSet, CONTENT_TYPE, contentInfo, crlSet, embeddedCredentials, pemContentInfo, readContentInfo, type ContentInfo } from './Pkcs7Structure';

const NETSCAPE_CERTIFICATE_SEQUENCE = '2.16.840.1.113730.2.5';

export function notDecodable(item: string): readonly QueuedError[] {
  return [
    asn1LibraryError(168, 'asn1_check_tlen', 'wrong tag', 'tasn_dec.c', 1156),
    asn1LibraryError(0x8010a, 'asn1_item_embed_d2i', 'nested asn1 error', 'tasn_dec.c', 322, `Type=${item}`),
  ];
}

export function compatibleCertificateText(certificate: X509Certificate): string {
  return certificateText(certificate, (name) => embeddedName(name, COMPATIBLE_NAME)).map((row) => `${row}\n`).join('');
}

export function runPkcs7(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(PKCS7_OPTIONS, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 0) return line.usageError();
  const asDer = line.wantsDer('inform');
  const read = readInputText(host, line.value('in'), asDer ? 'binary' : 'text');
  if (read.ok === false) return fail(read.error);
  const source = asDer ? readDerElement(fileTextToBytes(read.value)) : pemContentInfo(read.value);
  if (source === null) return fail(withErrors(host, 'unable to load PKCS7 object', [noStartLine('PKCS7')]));
  if ('errors' in source) return fail(withErrors(host, 'unable to load PKCS7 object', source.errors));
  const bytes = 'element' in source ? source.element : source;
  let info: ContentInfo;
  let structure = '';
  let credentials: ReturnType<typeof embeddedCredentials> = { certificates: [], crls: [] };
  try {
    info = readContentInfo(bytes);
    if (line.has('print')) structure = asn1ItemText('PKCS7', info.node);
    if (info.type === CONTENT_TYPE.signed && info.content !== null) credentials = embeddedCredentials(info.content);
  } catch (error) {
    if (error instanceof DerError) return fail(withErrors(host, 'unable to load PKCS7 object', notDecodable('PKCS7')));
    throw error;
  }
  const noout = line.has('noout');
  if (line.has('print_certs')) {
    const certificates = credentials.certificates.map((certificate) => (
      `${line.has('text') ? compatibleCertificateText(certificate) : certificateNameText(certificate)}${noout ? '' : certToPem(certificate)}\n`));
    const crls = credentials.crls.map((crl) => `${crlText(crl)}${noout ? '' : crlToPem(crl)}\n`);
    return finishWith(host, { path: line.value('out'), mode: line.wantsDer() ? 'binary' : 'text' }, structure + certificates.join('') + crls.join(''));
  }
  const encoded = noout ? '' : line.wantsDer() ? bytesToFileText(info.node.raw) : armouredStructure(info.node.raw, 'PKCS7');
  return finishWith(host, { path: line.value('out'), mode: line.wantsDer() ? 'binary' : 'text' }, structure + encoded);
}

export function runCrl2Pkcs7(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(CRL2PKCS7_OPTIONS, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 0) return line.usageError();
  const crls: CertificateRevocationList[] = [];
  if (!line.has('nocrl')) {
    const asDer = line.wantsDer('inform');
    const read = readInputText(host, line.value('in'), asDer ? 'binary' : 'text');
    if (read.ok === false) return fail(read.error);
    const crl = asDer
      ? pemToCrl(armourDer(read.value, 'X509 CRL')) : splitPemChain(read.value).flatMap((block) => pemToCrl(block) ?? [])[0] ?? null;
    if (crl === null) {
      return fail(withErrors(host, 'unable to load CRL', asDer ? notDecodable('X509_CRL') : [noStartLine('X509 CRL')]));
    }
    crls.push(crl);
  }
  const certificates: X509Certificate[] = [];
  const files = line.values('certfile');
  for (const path of files) {
    const errno = host.readErrno(path);
    if (errno !== null) {
      return fail(withErrors(host, `error opening the file, ${path}\nerror loading certificates`, openFailed(path, 'r', errno)));
    }
    certificates.push(...pemToCertChain(host.readFile(path) ?? ''));
  }
  const signed = der.sequence(
    der.integer(1n), der.set(), contentInfo(CONTENT_TYPE.data, null), ...(files.length > 0 ? [certificateSet(certificates)] : []),
    ...(crls.length > 0 ? [crlSet(crls)] : []), der.set(),
  );
  const encoded = contentInfo(CONTENT_TYPE.signed, signed);
  return line.wantsDer()
    ? finishWith(host, { path: line.value('out'), mode: 'binary' }, bytesToFileText(encoded))
    : finishWith(host, { path: line.value('out'), mode: 'text' }, armouredStructure(encoded, 'PKCS7'));
}

export function runNseq(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(NSEQ_OPTIONS, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 0) return line.usageError();
  const source = line.value('in');
  const read = readInputText(host, source);
  if (read.ok === false) return fail(read.error);
  const target = { path: line.value('out'), mode: 'text' as const };
  if (line.has('toseq')) {
    const certificates = pemToCertChain(read.value);
    if (certificates.length === 0) {
      return fail(withErrors(host, `nseq: Error reading certs file ${source ?? '(null)'}`, [noStartLine('CERTIFICATE')]));
    }
    const sequence = contentInfo(NETSCAPE_CERTIFICATE_SEQUENCE, der.sequence(...certificates.map(encodeCertificate)));
    return finishWith(host, target, armourDer(bytesToFileText(sequence), 'CERTIFICATE'));
  }
  const refusal = (queue: readonly QueuedError[]): OpenSslResult => fail(withErrors(host, `nseq: Error reading sequence file ${source ?? '(null)'}`, queue));
  const [block] = splitPemChain(read.value).filter((candidate) => candidate.startsWith('-----BEGIN CERTIFICATE-----'));
  if (block === undefined) return refusal([noStartLine('CERTIFICATE')]);
  try {
    const [, wrapper] = children(parseDer(fileTextToBytes(derFromPem(block) ?? '')));
    const certificates = children(children(wrapper)[0]).map((node) => decodeCertificate(node.raw));
    return finishWith(host, target, certificates.map((certificate) => certificateNameText(certificate) + certToPem(certificate)).join(''));
  } catch (error) {
    if (error instanceof DerError || error instanceof TypeError) return refusal(notDecodable('NETSCAPE_CERT_SEQUENCE'));
    throw error;
  }
}

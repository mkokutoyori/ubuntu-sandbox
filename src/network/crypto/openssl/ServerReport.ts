import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import { parseDer } from '@/network/pki/der/Asn1';
import { encodeName } from '@/network/pki/der/DistinguishedName';
import { commaSeparatedName, printedName, type NamePrintingStyle } from '@/network/pki/der/NamePrinting';
import { encodeCertificate } from '@/network/pki/der/X509Der';
import { certToPem } from '@/network/pki/pem';
import { factsOf } from '@/network/pki/validation/CertificateFacts';
import { VERIFY_ERROR, verifyErrorText, type VerifyErrorCode } from '@/network/pki/validation/verificationErrors';
import { ALERT_DESCRIPTION_CODE, type AlertDescription } from '@/network/tls/alerts';
import { cipherByCode, createCipherList, DEFAULT_TLS13_CIPHERSUITES, securityLevelOf, TLS13_CIPHERS } from '@/network/tls/legacy/cipherString';
import { legacySuiteByName, PROTOCOL_VERSION_WIRE } from '@/network/tls/legacy/legacyCipherSuites';
import { isEllipticGroup, isImplementedGroup } from '@/network/tls/keyExchange';
import { opensslSignatureSchemes, signatureSchemeNamed } from '@/network/tls/signatureSchemes';
import { deriveResumptionPsk } from '@/network/tls/sessionTickets';
import type { SslSessionFields } from '@/network/tls/sslSession';
import { sslSessionToPem } from '@/network/tls/sslSession';
import { EXTENDED_MASTER_SECRET_FLAG } from '@/network/tls/sslSessionBridge';
import type { TlsServerSession } from '@/network/tls/TlsServerSession';
import { cipherSuiteCode } from '@/network/tls/wire/TlsRegistry';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { certificateText } from './OpenSslCertificateText';
import type { QueuedError } from './OpenSslErrorQueue';
import { certificateNameText } from './OpenSslKeys';
import { sessionText } from './OpenSslSessionFile';
import { cipherVersionText, receivedAlertErrors, schemeText, sslError, suiteLabel, suiteVersion, versionLabel } from './OpenSslSClientReport';

export interface ServedPeer {
  readonly session: TlsServerSession;
  readonly verification: VerifyErrorCode;
  readonly now: number;
}

export interface ServerReportSettings {
  readonly style: NamePrintingStyle;
  readonly cipherString: string | null;
  readonly tls13Ciphersuites: string | null;
  readonly groups: readonly string[];
  readonly signatureSchemes: readonly string[] | null;
  readonly prefersOwnOrder: boolean;
  readonly exporter: { readonly label: string; readonly length: number } | null;
}

export interface ServerCounters {
  readonly cached: number;
  readonly accepts: number;
  readonly renegotiations: number;
  readonly finished: number;
  readonly hits: number;
  readonly misses: number;
  readonly callbackHits: number;
  readonly cacheSize: number;
}

export const NO_CONNECTION: ServerCounters = { cached: 0, accepts: 0, renegotiations: 0, finished: 0, hits: 0, misses: 0, callbackHits: 0, cacheSize: 128 };

const POINT_FORMATS = 'uncompressed:ansiX962_compressed_prime:ansiX962_compressed_char2';
const RENEGOTIATION_SCSV = 0x00ff;
const SESSION_LIFETIME_SECONDS = 7200;
const SESSION_CONTEXT = Uint8Array.of(1, 0, 0, 0);
const NAME_COLUMN = 26;

interface NamedSuite { readonly code: number; readonly name: string; readonly version: string }

function suiteOfCode(code: number): NamedSuite | null {
  const modern = TLS13_CIPHERS.find(({ id }) => (id & 0xffff) === code);
  if (modern !== undefined) return { code, name: modern.name, version: 'TLSv1.3' };
  const cipher = cipherByCode(code);
  return cipher === undefined ? null : { code, name: cipher.name, version: cipherVersionText(cipher.minTls) };
}

export function ownSuites({ cipherString, tls13Ciphersuites }: ServerReportSettings): readonly NamedSuite[] {
  const list = createCipherList(cipherString ?? 'DEFAULT', { tls13Suites: tls13Ciphersuites ?? DEFAULT_TLS13_CIPHERSUITES });
  return list.ok === false ? [] : [...list.tls13, ...list.ciphers].flatMap(({ id }) => suiteOfCode(id & 0xffff) ?? []);
}

function offeredCodes(session: TlsServerSession): readonly number[] {
  const hello = session.clientHello;
  if (hello === null) return [];
  return [...hello.cipherSuites.map((name) => cipherSuiteCode(name)), ...(hello.legacyCipherSuites ?? [])];
}

function sharedSuites(session: TlsServerSession, settings: ServerReportSettings): readonly NamedSuite[] {
  const own = ownSuites(settings);
  return offeredCodes(session).flatMap((code) => own.find((suite) => suite.code === code) ?? []);
}

function sharedOf(offered: readonly string[], own: readonly string[], ownOrder: boolean): readonly string[] {
  return ownOrder ? own.filter((name) => offered.includes(name)) : offered.filter((name) => own.includes(name));
}

const isModern = (session: TlsServerSession): boolean => session.negotiatedVersion === '1.3';

function offeredSchemes(session: TlsServerSession): readonly string[] {
  return session.clientHello?.extensions.signatureAlgorithms ?? [];
}

const schemesText = (schemes: readonly string[]): string => schemes.map(schemeText).join(':');

function signatureLines(session: TlsServerSession, settings: ServerReportSettings): string[] {
  if (isModern(session) && session.sessionReused) return [];
  const offered = offeredSchemes(session);
  const usable = (settings.signatureSchemes ?? opensslSignatureSchemes(securityLevelOf(settings.cipherString))).filter((name) => !isModern(session) || signatureSchemeNamed(name)?.family !== 'dsa');
  const shared = sharedOf(offered, usable, settings.prefersOwnOrder);
  return [
    ...(offered.length === 0 ? [] : [`Signature Algorithms: ${schemesText(offered)}`]), ...(shared.length === 0 ? [] : [`Shared Signature Algorithms: ${schemesText(shared)}`]),
    ...peerSignatureLines(session, 'Peer signing digest', 'Peer signature type'),
  ];
}

function peerSignatureLines({ peerSignature }: TlsServerSession, digestLabel: string, typeLabel: string): string[] {
  if (peerSignature === null) return [];
  return [...(peerSignature.digest === null ? [] : [`${digestLabel}: ${peerSignature.digest}`]), `${typeLabel}: ${peerSignature.type}`];
}

function pointFormatLines(session: TlsServerSession): string[] {
  return !isModern(session) && session.clientHello?.legacyExtensions?.pointFormats === true ? [`Supported Elliptic Curve Point Formats: ${POINT_FORMATS}`] : [];
}

function groupLines(session: TlsServerSession, settings: ServerReportSettings, withShared: boolean): string[] {
  const offered = session.clientHello?.extensions.supportedGroups ?? [];
  if (offered.length === 0) return [];
  const own = settings.groups.filter(isModern(session) ? isImplementedGroup : isEllipticGroup);
  const shared = sharedOf(offered, own, settings.prefersOwnOrder);
  return [`Supported groups: ${offered.join(':')}`, ...(withShared ? [`Shared groups: ${shared.length === 0 ? 'NONE' : shared.join(':')}`] : [])];
}

export function servedSession({ session, verification, now }: ServedPeer): SslSessionFields {
  const common = {
    ...(session.peerCertificate === null ? {} : { peerDer: encodeCertificate(session.peerCertificate) }), verifyResult: verification, sessionIdContext: SESSION_CONTEXT,
    ...(session.negotiatedServerName === null ? {} : { hostname: session.negotiatedServerName }), maxEarlyData: 0,
  };
  const legacy = session.servedLegacySession;
  if (legacy !== null) {
    return {
      ...common, protocolVersion: PROTOCOL_VERSION_WIRE[session.negotiatedVersion!], cipherId: legacySuiteByName(session.negotiatedCipherSuite!)!.code,
      sessionId: hexToBytes(legacy.id), masterKey: hexToBytes(legacy.master), time: Math.floor(legacy.startedAt / 1000), timeout: SESSION_LIFETIME_SECONDS,
      ...(legacy.pskIdentity === null ? {} : { pskIdentity: legacy.pskIdentity }),
      ticketLifetimeHint: 0, ticketAgeAdd: 0, ...(legacy.extended ? { flags: EXTENDED_MASTER_SECRET_FLAG } : {}),
    };
  }
  const ticket = session.issuedTickets[session.issuedTickets.length - 1];
  return {
    ...common, protocolVersion: PROTOCOL_VERSION_WIRE['1.3'], cipherId: cipherSuiteCode(session.negotiatedCipherSuite!), sessionId: hexToBytes(ticket?.ticket ?? '').slice(0, 32),
    masterKey: ticket === undefined ? new Uint8Array(0) : hexToBytes(deriveResumptionPsk(ticket)), time: Math.floor(now / 1000), timeout: SESSION_LIFETIME_SECONDS,
    ticketLifetimeHint: 0, ticketAgeAdd: Number.parseInt(ticket?.ticketAgeAdd ?? '0', 16),
  };
}

function authorityLines(session: TlsServerSession, style: NamePrintingStyle, requested: readonly string[]): string[] {
  if (session.negotiatedVersion === null || requested.length === 0) return [];
  return ['Acceptable client certificate CA names', ...requested.map((name) => printedName(parseDer(encodeName(name)), style))];
}

function exportedLines(session: TlsServerSession, exporter: ServerReportSettings['exporter']): string[] {
  if (exporter === null) return [];
  const material = session.exportKeyingMaterial(exporter.label, new Uint8Array(0), exporter.length);
  return [
    'Keying material exporter:', `    Label: '${exporter.label}'`, `    Length: ${exporter.length} bytes`,
    material === null ? '    Error' : `    Keying material: ${bytesToHex(material).toUpperCase()}`,
  ];
}

const reportsRenegotiation = (session: TlsServerSession): boolean => isModern(session) || session.clientHello?.legacyExtensions?.renegotiationInfo != null
  || (session.clientHello?.legacyCipherSuites ?? []).includes(RENEGOTIATION_SCSV);

const renegotiationLine = (session: TlsServerSession): string => `Secure Renegotiation IS${reportsRenegotiation(session) ? '' : ' NOT'} supported`;

function offerLines(session: TlsServerSession, settings: ServerReportSettings): string[] {
  return [
    `Shared ciphers:${sharedSuites(session, settings).map(({ name }) => name).join(':')}`, ...signatureLines(session, settings), ...pointFormatLines(session),
    ...groupLines(session, settings, true),
  ];
}

export function connectionInformation(peer: ServedPeer, settings: ServerReportSettings): string[] {
  const { session } = peer;
  const certificate = session.peerCertificate;
  return [
    ...sslSessionToPem(servedSession(peer)).trimEnd().split('\n'),
    ...(certificate === null ? [] : ['Client certificate', certToPem(certificate).trimEnd(), certificateNameText(certificate, settings.style).trimEnd()]),
    ...(isModern(session) || !session.sessionReused ? offerLines(session, settings) : []), ...authorityLines(session, settings.style, session.clientHello?.extensions.certificateAuthorities ?? []),
    `CIPHER is ${suiteLabel(session.negotiatedCipherSuite!)}`, ...(session.sessionReused ? ['Reused session-id'] : []), renegotiationLine(session), ...(session.renegotiationDisabled ? ['Renegotiation is DISABLED'] : []),
    ...exportedLines(session, settings.exporter),
  ];
}

function rawCipherText(code: number): string {
  const known = suiteOfCode(code);
  if (known !== null) return known.name;
  if (code === RENEGOTIATION_SCSV) return 'TLS_EMPTY_RENEGOTIATION_INFO_SCSV';
  return code === 0x5600 ? 'TLS_FALLBACK_SCSV' : `0x${code.toString(16).toUpperCase().padStart(4, '0')}`;
}

export function connectionSummary({ session, verification }: ServedPeer, settings: ServerReportSettings): string[] {
  const certificate = session.peerCertificate;
  return [
    `Protocol version: ${versionLabel(session.negotiatedVersion!)}`, `Client cipher list: ${offeredCodes(session).map(rawCipherText).join(':')}`,
    `Ciphersuite: ${suiteLabel(session.negotiatedCipherSuite!)}`, ...signatureLines(session, settings).slice(0, offeredSchemes(session).length === 0 ? 0 : 1),
    ...(certificate === null ? ['No peer certificate'] : [
      `Peer certificate: ${printedName(factsOf(certificate).subjectNode, settings.style)}`, ...peerSignatureLines(session, 'Hash used', 'Signature type'),
      verification === VERIFY_ERROR.OK ? 'Verification: OK' : `Verification error: ${verifyErrorText(verification)}`,
    ]),
    ...pointFormatLines(session), ...groupLines(session, settings, false),
  ];
}

export function statisticsLines(counters: ServerCounters): string[] {
  const row = (value: number, text: string): string => `${padToWidth(String(value), 4, 'right')} ${text}`;
  return [
    row(counters.cached, 'items in the session cache'), row(0, 'client connects (SSL_connect())'), row(0, 'client renegotiates (SSL_connect())'),
    row(0, 'client connects that finished'), row(counters.accepts, 'server accepts (SSL_accept())'), row(counters.renegotiations, 'server renegotiates (SSL_accept())'),
    row(counters.finished, 'server accepts that finished'), row(counters.hits, 'session cache hits'), row(counters.misses, 'session cache misses'),
    row(0, 'session cache timeouts'), row(counters.callbackHits, 'callback cache hits'), row(0, `cache full overflows (${counters.cacheSize} allowed)`),
  ];
}

const escaped = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function ownSuiteTable(suites: readonly NamedSuite[]): string {
  return suites.map(({ name, version }, index) => `${version.padEnd(11)}:${name.padEnd(25)} ${index % 2 === 1 && index + 1 < suites.length ? '\n' : ''}`).join('');
}

function commonSuiteTable(suites: readonly NamedSuite[]): string {
  return suites.map(({ name }, index) => (index === suites.length - 1 ? name : `${name}${' '.repeat(Math.max(0, NAME_COLUMN - name.length))}${(index + 1) % 3 === 0 ? '\n' : ' '}`)).join('');
}

export function statusPage(peer: ServedPeer, settings: ServerReportSettings, argv: readonly string[], counters: ServerCounters): string {
  const { session } = peer;
  const certificate = session.peerCertificate;
  const suite = session.negotiatedCipherSuite!;
  const lines = [
    '<HTML><BODY BGCOLOR="#ffffff">', '<pre>', '', `${['s_server', ...argv].map((word) => `${escaped(word)} `).join('')}`, renegotiationLine(session), 'Ciphers supported in s_server binary',
    ownSuiteTable(ownSuites(settings)), '---', 'Ciphers common between both SSL end points:', commonSuiteTable(sharedSuites(session, settings)), ...signatureLines(session, settings),
    ...groupLines(session, settings, true), ...authorityLines(session, settings.style, session.clientHello?.extensions.certificateAuthorities ?? []), '---',
    `${session.sessionReused ? 'Reused' : 'New'}, ${suiteVersion(suite)}, Cipher is ${suiteLabel(suite)}`, ...sessionText(servedSession(peer)).trimEnd().split('\n'), '---',
    ...statisticsLines(counters), '---',
    ...(certificate === null ? ['no client certificate available'] : ['Client certificate', ...certificateText(certificate, commaSeparatedName), certToPem(certificate).trimEnd()]),
  ];
  return `HTTP/1.0 200 ok\r\nContent-type: text/html\r\n\r\n${lines.join('\n')}\n</pre></BODY></HTML>\r\n\r\n`;
}

const STATEM = 'statem/statem_srvr.c';
const LOCAL_FAILURES: Readonly<Partial<Record<AlertDescription, QueuedError>>> = {
  protocol_version: sslError(0x102, 'tls_early_post_process_client_hello', 'unsupported protocol', STATEM, 1657),
  inappropriate_fallback: sslError(0x175, 'tls_early_post_process_client_hello', 'inappropriate fallback', STATEM, 1729),
  handshake_failure: sslError(0xc1, 'tls_post_process_client_hello', 'no shared cipher', STATEM, 2220),
  no_application_protocol: sslError(0xeb, 'tls_handle_alpn', 'no application protocol', STATEM, 2165),
  unrecognized_name: sslError(0xea, 'final_server_name', 'callback failed', 'statem/extensions.c', 1000),
  certificate_required: sslError(0xc7, 'tls_process_client_certificate', 'peer did not return a certificate', STATEM, 3509),
  decrypt_error: sslError(0xfd, 'tls_psk_do_binder', 'binder does not verify', 'statem/extensions.c', 1630),
  bad_record_mac: sslError(0x119, 'ssl3_get_record', 'decryption failed or bad record mac', 'record/ssl3_record.c', 622),
};
const unopened = (mode: string, line: number): QueuedError => ({
  code: 0x1c800066, library: 'Provider routines', routine: `ossl_${mode}_stream_update`, reason: 'cipher operation failed',
  file: `../providers/implementations/ciphers/ciphercommon_${mode}.c`, line,
});
const UNOPENED_RECORD = { gcm: unopened('gcm', 312), ccm: unopened('ccm', 278) } as const;
const NO_SIGNATURE_SCHEME = sslError(0x76, 'tls_choose_sigalg', 'no suitable signature algorithm', 't1_lib.c', 3220);
const NO_KEY_SHARE = sslError(0x65, 'final_key_share', 'no suitable key share', 'statem/extensions.c', 1397);
const TOO_MUCH_EARLY_DATA = sslError(0xa4, 'early_data_count_ok', 'too much early data', 'record/ssl3_record.c', 142);
const UNTRUSTED_CLIENT = sslError(0x86, 'tls_process_client_certificate', 'certificate verify failed', STATEM, 3522);
const MISSING_CERTIFICATE = LOCAL_FAILURES.certificate_required!;
export const UNEXPECTED_END = sslError(0x126, 'ssl3_read_n', 'unexpected eof while reading', 'record/rec_layer_s3.c', 308);
export const HTTP_REQUEST = sslError(0x9c, 'ssl3_get_record', 'http request', 'record/ssl3_record.c', 345);
export const WRONG_VERSION_NUMBER = sslError(0x10b, 'ssl3_get_record', 'wrong version number', 'record/ssl3_record.c', 354);

export function serverHandshakeErrors(session: TlsServerSession, verification: VerifyErrorCode): readonly QueuedError[] {
  if (session.peerAlert !== null) return receivedAlertErrors(session.peerAlert.description);
  const alert = session.lastAlert?.description;
  if (alert === undefined || !(alert in ALERT_DESCRIPTION_CODE)) return [];
  if (session.lacksSignatureScheme) return [NO_SIGNATURE_SCHEME];
  if (session.lacksKeyShare) return [NO_KEY_SHARE];
  if (session.tooMuchEarlyData) return [TOO_MUCH_EARLY_DATA];
  if (verification !== VERIFY_ERROR.OK) return [UNTRUSTED_CLIENT];
  if (alert === 'handshake_failure' && session.negotiatedCipherSuite !== null && session.peerVerificationReason === null && session.clientHello !== null && session.negotiatedVersion !== null) {
    return [MISSING_CERTIFICATE];
  }
  const known = LOCAL_FAILURES[alert];
  if (known === undefined) return [];
  const mode = alert === 'bad_record_mac' && session.negotiatedVersion !== '1.3' ? /(GCM|CCM)/.exec(session.negotiatedCipherSuite ?? '')?.[1].toLowerCase() : undefined;
  return mode === undefined ? [known] : [UNOPENED_RECORD[mode as 'gcm' | 'ccm'], known];
}

import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import type { Errno } from '@/network/core/Errno';
import { errnoNumber } from '@/network/core/Errno';
import { parseDer } from '@/network/pki/der/Asn1';
import { encodeName } from '@/network/pki/der/DistinguishedName';
import { printedName, type NamePrintingStyle } from '@/network/pki/der/NamePrinting';
import { certToPem } from '@/network/pki/pem';
import { daneMatchText, type DaneMatch } from '@/network/pki/validation/dane';
import { factsOf } from '@/network/pki/validation/CertificateFacts';
import { VERIFY_ERROR, verifyErrorText, type VerifyErrorCode } from '@/network/pki/validation/verificationErrors';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { ALERT_DESCRIPTION_CODE, opensslAlertReason, type AlertDescription } from '@/network/tls/alerts';
import { cipherByStandardName, protocolString, TLS1_3_VERSION } from '@/network/tls/legacy/cipherString';
import { legacySuiteByName, PROTOCOL_VERSION_WIRE, type LegacyVersion } from '@/network/tls/legacy/legacyCipherSuites';
import type { SslSessionFields } from '@/network/tls/sslSession';
import { EXTENDED_MASTER_SECRET_FLAG, legacyToSslSession, ticketToSslSession } from '@/network/tls/sslSessionBridge';
import type { TlsHandshakeDetails, TlsProbeOutcome } from '@/network/tls/tlsPeerProbe';
import { publicKeyBits } from './KeyText';
import { printErrors, systemFailure, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost, OpenSslResult } from './OpenSslHost';
import { certificateNameText } from './OpenSslKeys';
import { sessionText } from './OpenSslSessionFile';
import { peerChainLines } from './OpenSslText';

const SESSION_TIMEOUT_SECONDS = 7200;
const FALLBACK_LATEST_VERSION = '1.2';

export function isDnsName(host: string): boolean {
  if (!host.includes('.') || !/[A-Za-z_]/.test(host) || host.startsWith('.') || host.endsWith('.')) return false;
  return host.split('.').every((label) => label.length < 64 && /^[A-Za-z0-9_](?:[A-Za-z0-9_-]*[A-Za-z0-9_])?$/.test(label));
}

export interface PeerConnection {
  readonly outcome: TlsProbeOutcome;
  readonly latestVersion: string;
  readonly verification: VerifyErrorCode;
  readonly peerName: string | null;
  readonly daneMatch: DaneMatch | null;
  readonly serverName?: string;
  readonly now: number;
}

export interface ReportSettings {
  readonly validatesTransparency: boolean;
  readonly style: NamePrintingStyle;
  readonly showsCertificates: boolean;
  readonly exporter?: { readonly label: string; readonly length: number };
}

export const versionLabel = (version: string): string => `TLSv${version === '1.0' ? '1' : version}`;

export const suiteLabel = (suite: string): string => legacySuiteByName(suite)?.opensslName ?? suite;

const TLS1_VERSION = 0x0301;

export const cipherVersionText = (minTls: number): string => (minTls === TLS1_VERSION ? 'TLSv1.0' : protocolString(minTls));

export const suiteVersion = (suite: string): string => cipherVersionText(cipherByStandardName(suite)?.minTls ?? TLS1_3_VERSION);

export const acceptedPeer = ({ outcome }: PeerConnection): X509Certificate | null => (outcome.peerAccepted === true ? outcome.certificate : null);

const connectedVersion = ({ outcome, latestVersion }: PeerConnection): string => outcome.protocolVersion ?? latestVersion;

const CERTIFICATE_TYPE_TEXTS: Readonly<Record<string, string>> = {
  rsa_sign: 'RSA sign', dss_sign: 'DSA sign', rsa_fixed_dh: 'RSA fixed DH', dss_fixed_dh: 'DSS fixed DH', ecdsa_sign: 'ECDSA sign',
};

export function schemeText(scheme: string): string {
  if (scheme === 'ed25519') return 'Ed25519';
  if (scheme === 'ed448') return 'Ed448';
  const type = scheme.startsWith('ecdsa') ? 'ECDSA' : scheme.startsWith('rsa_pss') ? 'RSA-PSS' : scheme.startsWith('dsa') ? 'DSA' : 'RSA';
  return `${type}+${scheme.slice(scheme.lastIndexOf('_') + 1).toUpperCase()}`;
}

function requestedSignatureLines({ certificateRequest }: TlsHandshakeDetails): string[] {
  const schemes = certificateRequest?.signatureSchemes ?? [];
  return schemes.length === 0 ? [] : [`Requested Signature Algorithms: ${schemes.map(schemeText).join(':')}`];
}

function clientRequestLines(details: TlsHandshakeDetails): string[] {
  const { types = [], shared = [] } = details.certificateRequest ?? {};
  return [
    ...(types.length === 0 ? [] : [`Client Certificate Types: ${types.map((type) => CERTIFICATE_TYPE_TEXTS[type] ?? type).join(', ')}`]),
    ...requestedSignatureLines(details), ...(shared.length === 0 ? [] : [`Shared Requested Signature Algorithms: ${shared.map(schemeText).join(':')}`]),
  ];
}

function signatureLines({ peerSignature }: TlsHandshakeDetails, digestLabel: string, typeLabel: string): string[] {
  if (!peerSignature) return [];
  return [...(peerSignature.digest === null ? [] : [`${digestLabel}: ${peerSignature.digest}`]), `${typeLabel}: ${peerSignature.type}`];
}

const temporaryKeyLines = ({ serverTempKey }: TlsHandshakeDetails): string[] => (serverTempKey ? [`Server Temp Key: ${serverTempKey}`] : []);

function peerLines(connection: PeerConnection, { style, showsCertificates, validatesTransparency }: ReportSettings): string[] {
  const { chain = [], details, bytesRead = 0, bytesWritten = 0 } = connection.outcome;
  const peer = acceptedPeer(connection);
  const authorities = details?.certificateRequest?.authorities ?? [];
  return [
    ...(chain.length === 0 ? [] : ['---', 'Certificate chain', ...peerChainLines(chain, showsCertificates, style)]), '---',
    ...(peer === null ? ['no peer certificate available'] : [
      'Server certificate', ...(showsCertificates && chain.length > 0 ? [] : [certToPem(peer).trimEnd()]), certificateNameText(peer, style).trimEnd(),
    ]),
    '---',
    ...(authorities.length === 0 ? ['No client certificate CA names sent']
      : ['Acceptable client certificate CA names', ...authorities.map((name) => printedName(parseDer(encodeName(name)), style))]),
    ...(details === undefined ? [] : [...clientRequestLines(details), ...signatureLines(details, 'Peer signing digest', 'Peer signature type'), ...temporaryKeyLines(details)]),
    ...(validatesTransparency && peer !== null && details?.resumed !== true ? ['---', 'SCTs present (0)'] : []),
    '---', `SSL handshake has read ${details?.bytesRead ?? bytesRead} bytes and written ${details?.bytesWritten ?? bytesWritten} bytes`,
  ];
}

function verificationLines({ verification, peerName, daneMatch }: PeerConnection): string[] {
  if (verification !== VERIFY_ERROR.OK) return [`Verification error: ${verifyErrorText(verification)}`];
  return ['Verification: OK', ...(peerName === null ? [] : [`Verified peername: ${peerName}`]), ...(daneMatch === null ? [] : [daneMatchText(daneMatch)])];
}

export function sessionOf(connection: PeerConnection): SslSessionFields | null {
  const { outcome, verification, serverName, now } = connection;
  const { details, cipherSuite } = outcome;
  const context = {
    ...(outcome.certificate ? { peer: outcome.certificate } : {}), verifyResult: verification,
    ...(serverName === undefined ? {} : { serverName }), ...(details?.alpn ? { alpn: details.alpn } : {}),
  };
  if (details?.ticket) return ticketToSslSession(details.ticket, context);
  if (details?.legacySession) return { ...legacyToSslSession(details.legacySession, context), timeout: SESSION_TIMEOUT_SECONDS };
  const suite = cipherSuite === null ? undefined : legacySuiteByName(cipherSuite);
  if (!details?.legacyMaster || suite === undefined) return null;
  return {
    protocolVersion: PROTOCOL_VERSION_WIRE[connectedVersion(connection) as LegacyVersion], cipherId: suite.code, sessionId: new Uint8Array(0),
    masterKey: hexToBytes(details.legacyMaster.secret), time: Math.floor(now / 1000), timeout: SESSION_TIMEOUT_SECONDS, verifyResult: verification,
    ...(details.legacyMaster.pskHint === undefined ? {} : { pskIdentityHint: details.legacyMaster.pskHint }),
    ...(details.legacyMaster.pskIdentity === undefined ? {} : { pskIdentity: details.legacyMaster.pskIdentity }),
    ticketLifetimeHint: 0, ticketAgeAdd: 0, maxEarlyData: 0, ...(details.legacyMaster.extended ? { flags: EXTENDED_MASTER_SECRET_FLAG } : {}),
  };
}

function unfinishedSession(connection: PeerConnection): SslSessionFields {
  return {
    protocolVersion: PROTOCOL_VERSION_WIRE[connectedVersion(connection) as LegacyVersion] ?? PROTOCOL_VERSION_WIRE[FALLBACK_LATEST_VERSION], cipherId: 0,
    sessionId: new Uint8Array(0), masterKey: new Uint8Array(0), time: Math.floor(connection.now / 1000), timeout: SESSION_TIMEOUT_SECONDS,
    verifyResult: VERIFY_ERROR.OK, ticketLifetimeHint: 0, ticketAgeAdd: 0, maxEarlyData: 0,
    ...(connection.outcome.protocolVersion ? { flags: EXTENDED_MASTER_SECRET_FLAG } : {}),
  };
}

function conclusionLines(connection: PeerConnection): string[] {
  const { outcome: { details, reason }, verification } = connection;
  if (connectedVersion(connection) !== '1.3' && reason !== 'no protocols available') {
    return sessionText(sessionOf(connection) ?? unfinishedSession(connection)).trimEnd().split('\n');
  }
  const early = details?.earlyData ?? 'not-sent';
  return [`Early data was ${early === 'not-sent' ? 'not sent' : early}`, `Verify return code: ${verification} (${verifyErrorText(verification)})`];
}

function exportedKeyLines({ outcome: { details } }: PeerConnection, { exporter }: ReportSettings): string[] {
  if (exporter === undefined) return [];
  const material = details?.keyingMaterial ?? null;
  return [
    'Keying material exporter:', `    Label: '${exporter.label}'`, `    Length: ${exporter.length} bytes`,
    material === null ? '    Error' : `    Keying material: ${bytesToHex(material).toUpperCase()}`,
  ];
}

export function connectionReport(connection: PeerConnection, settings: ReportSettings, full: boolean): string[] {
  const { outcome } = connection;
  const { details, cipherSuite, protocolVersion } = outcome;
  const version = connectedVersion(connection);
  const established = cipherSuite !== null && (version === '1.3' || outcome.completed === true || details?.legacyMaster != null);
  const peer = acceptedPeer(connection);
  return [
    ...(full ? peerLines(connection, settings) : []), ...verificationLines(connection), '---',
    `${details?.resumed === true ? 'Reused' : 'New'}, ${established ? `${suiteVersion(cipherSuite)}, Cipher is ${suiteLabel(cipherSuite)}` : '(NONE), Cipher is (NONE)'}`,
    ...(peer === null || !full ? [] : [`Server public key is ${publicKeyBits(peer.publicKey)} bit`]),
    `Secure Renegotiation IS ${protocolVersion && version !== '1.3' ? '' : 'NOT '}supported`, 'Compression: NONE', 'Expansion: NONE',
    details?.alpn ? `ALPN protocol: ${details.alpn}` : 'No ALPN negotiated',
    ...conclusionLines(connection), ...exportedKeyLines(connection, settings), '---',
  ];
}

export function ticketReport(connection: PeerConnection): string[] {
  const session = connection.outcome.details?.ticket ? sessionOf(connection) : null;
  return session === null ? [] : ['---', 'Post-Handshake New Session Ticket arrived:', ...sessionText(session).trimEnd().split('\n'), '---', 'read R BLOCK'];
}

export function briefReport(connection: PeerConnection, style: NamePrintingStyle): string[] {
  const { outcome: { details, cipherSuite } } = connection;
  const version = connectedVersion(connection);
  const suite = suiteLabel(cipherSuite ?? '');
  const peer = acceptedPeer(connection);
  const showsPoints = version !== '1.3' && /^ECDHE/.test(suite) && details?.resumed !== true;
  return [
    'CONNECTION ESTABLISHED', `Protocol version: ${versionLabel(version)}`, `Ciphersuite: ${suite}`, ...(details ? requestedSignatureLines(details) : []),
    ...(peer === null ? ['No peer certificate'] : [
      `Peer certificate: ${printedName(factsOf(peer).subjectNode, style)}`, ...(details ? signatureLines(details, 'Hash used', 'Signature type') : []),
      ...verificationLines(connection),
    ]),
    ...(showsPoints ? ['Supported Elliptic Curve Point Formats: uncompressed:ansiX962_compressed_prime:ansiX962_compressed_char2'] : []),
    ...(details ? temporaryKeyLines(details) : []),
  ];
}

export const sslError = (reason: number, routine: string, text: string, file: string, line: number, data?: string): QueuedError => ({
  code: 0x0a000000 + reason, library: 'SSL routines', routine, reason: text, file: `../ssl/${file}`, line, ...(data === undefined ? {} : { data }),
});

const UNTRUSTED_PEER = sslError(0x86, 'tls_post_process_server_certificate', 'certificate verify failed', 'statem/statem_clnt.c', 1889);

export function handshakeErrors(outcome: TlsProbeOutcome): readonly QueuedError[] {
  if (outcome.certificate !== null && !outcome.verified) return [UNTRUSTED_PEER];
  if (outcome.reason === 'no protocols available') return [sslError(0xbf, 'tls_setup_handshake', outcome.reason, 'statem/statem_lib.c', 104)];
  if (outcome.reason === 'wrong version number') return [sslError(0x10b, 'ssl3_get_record', outcome.reason, 'record/ssl3_record.c', 354)];
  return outcome.alert ? receivedAlertErrors(outcome.alert as AlertDescription) : [];
}

export function receivedAlertErrors(alert: AlertDescription): readonly QueuedError[] {
  const [, code, text] = /^error:([0-9A-F]+):SSL routines::(.*)$/.exec(opensslAlertReason(alert) ?? '') ?? [];
  if (code === undefined) return [];
  return [sslError(Number.parseInt(code, 16) & 0xffffff, 'ssl3_read_bytes', text, 'record/rec_layer_s3.c', 1584, `SSL alert number ${ALERT_DESCRIPTION_CODE[alert]}`)];
}

const refusedWith = (host: OpenSslHost, errors: readonly QueuedError[], errno: number): OpenSslResult =>
  ({ output: '', exitCode: 1, stderr: `${printErrors(host, errors)}\nconnect:errno=${errno}` });

export function connectionRefused(host: OpenSslHost, errno: Errno): OpenSslResult {
  return refusedWith(host, [
    systemFailure(errno, 'BIO_connect', '../crypto/bio/bio_sock2.c', 114, 'calling connect()'),
    { code: 0x10000067, library: 'BIO routines', routine: 'BIO_connect', reason: 'connect error', file: '../crypto/bio/bio_sock2.c', line: 116 },
  ], errnoNumber(errno));
}

export function bindingRefused(host: OpenSslHost): OpenSslResult {
  return refusedWith(host, [
    systemFailure('EADDRNOTAVAIL', 'BIO_bind', '../crypto/bio/bio_sock2.c', 176, 'calling bind()'),
    { code: 0x10000075, library: 'BIO routines', routine: 'BIO_bind', reason: 'unable to bind socket', file: '../crypto/bio/bio_sock2.c', line: 178 },
  ], errnoNumber('EADDRNOTAVAIL'));
}

export function lookupFailed(host: OpenSslHost, reason: string): OpenSslResult {
  return refusedWith(host, [
    { code: 0x10080002, library: 'BIO routines', routine: 'BIO_lookup_ex', reason: 'system lib', file: '../crypto/bio/bio_addr.c', line: 738, data: reason },
  ], 0);
}

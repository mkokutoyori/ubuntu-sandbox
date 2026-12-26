import { bitLength, materialToPublicKey } from '@/crypto/rsa';
import type { Errno } from '@/network/core/Errno';
import { errnoNumber } from '@/network/core/Errno';
import { CertificateVerifier } from '@/network/pki/CertificateVerifier';
import type { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import { opensslDistinguishedName } from '@/network/pki/der/DistinguishedName';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { ALERT_DESCRIPTION_CODE, opensslAlertReason, type AlertDescription } from '@/network/tls/alerts';
import type { TlsHandshakeDetails } from '@/network/tls/tlsPeerProbe';
import { systemFailure, withErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost, OpenSslResult } from './OpenSslHost';
import { opensslDate } from './OpenSslText';

const SELF_SIGNED = 18;
const NO_LOCAL_ISSUER = 20;
const NO_FIRST_VERIFICATION = 21;
const EXPIRED = 10;
const NOT_YET_VALID = 9;

export function isDnsName(host: string): boolean {
  if (!host.includes('.') || !/[A-Za-z_]/.test(host) || host.startsWith('.') || host.endsWith('.')) return false;
  return host.split('.').every((label) => label.length < 64 && /^[A-Za-z0-9_](?:[A-Za-z0-9_-]*[A-Za-z0-9_])?$/.test(label));
}

export interface PeerVerification { readonly code: number; readonly text: string; readonly transcript: readonly string[] }

export function peerVerification(
  chain: readonly X509Certificate[], reported: readonly [number, string], quiet: boolean,
  context: { readonly anchors: readonly X509Certificate[]; readonly now: number; readonly crls: readonly CertificateRevocationList[] },
): PeerVerification {
  const lines: string[] = [];
  const depthLine = (depth: number, cert: X509Certificate): string => `depth=${depth} ${opensslDistinguishedName(cert.subject)}`;
  const accepted = (depth: number, cert: X509Certificate, extra: readonly string[] = []): void => {
    if (quiet) lines.push(...extra);
    else lines.push(depthLine(depth, cert), ...extra, 'verify return:1');
  };
  const refused = (depth: number, cert: X509Certificate, code: number, text: string, extra: readonly string[] = []): void => {
    lines.push(depthLine(depth, cert), `verify error:num=${code}:${text}`, ...extra, ...(quiet ? [] : ['verify return:1']));
  };
  const leaf = chain[0];
  const built = new CertificateVerifier({ trustAnchors: context.anchors, clock: () => context.now }).diagnose(leaf, undefined, chain.slice(1));
  const path = built.chain;
  let [code, text] = reported;
  if (code === 0) {
    for (let depth = path.length - 1; depth >= 0; depth--) accepted(depth, path[depth]);
    return { code, text, transcript: lines };
  }
  const dated = code === EXPIRED ? (cert: X509Certificate) => [`notAfter=${opensslDate(cert.notAfter)}`]
    : code === NOT_YET_VALID ? (cert: X509Certificate) => [`notBefore=${opensslDate(cert.notBefore)}`] : () => [];
  const top = Math.min(built.depth, path.length - 1);
  if (code === NO_LOCAL_ISSUER) {
    refused(path.length - 1, path[path.length - 1], code, text);
    if (path.length === 1) {
      [code, text] = [NO_FIRST_VERIFICATION, 'unable to verify the first certificate'];
      refused(0, leaf, code, text);
    }
    for (let depth = path.length - 1; depth >= 0; depth--) accepted(depth, path[depth]);
  } else if (code === SELF_SIGNED || code === SELF_SIGNED + 1) {
    refused(path.length - 1, path[path.length - 1], code, text);
    for (let depth = path.length - 1; depth >= 0; depth--) accepted(depth, path[depth]);
  } else {
    for (let depth = path.length - 1; depth >= 0; depth--) {
      if (depth === top) refused(depth, path[depth], code, text, dated(path[depth]));
      accepted(depth, path[depth], depth <= top ? dated(path[depth]) : []);
    }
  }
  return { code, text, transcript: lines };
}

const sslError = (reason: number, routine: string, text: string, file: string, line: number, data?: string): QueuedError => ({
  code: 0x0a000000 + reason, library: 'SSL routines', routine, reason: text, file: `../ssl/${file}`, line, ...(data === undefined ? {} : { data }),
});

export interface FailedHandshake {
  readonly reason: string;
  readonly alert: string | null;
  readonly bytesRead: number;
  readonly bytesWritten: number;
  readonly latestVersion: string;
}

function handshakeErrors(failure: FailedHandshake): readonly QueuedError[] {
  if (failure.reason === 'no protocols available') return [sslError(0xbf, 'tls_setup_handshake', failure.reason, 'statem/statem_lib.c', 104)];
  if (failure.reason === 'wrong version number') return [sslError(0x10b, 'ssl3_get_record', failure.reason, 'record/ssl3_record.c', 354)];
  if (failure.alert === null) return [];
  const [, code, text] = /^error:([0-9A-F]+):SSL routines::(.*)$/.exec(opensslAlertReason(failure.alert as AlertDescription) ?? '') ?? [];
  if (code === undefined) return [];
  return [sslError(Number.parseInt(code, 16) & 0xffffff, 'ssl3_read_bytes', text, 'record/rec_layer_s3.c', 1584, `SSL alert number ${ALERT_DESCRIPTION_CODE[failure.alert as AlertDescription]}`)];
}

export function failedHandshakeReport(host: OpenSslHost, failure: FailedHandshake, brief: boolean, notices: readonly string[]): OpenSslResult {
  const errors = handshakeErrors(failure);
  const stderr = [...notices, ...(errors.length === 0 ? [] : [withErrors(host, '', errors).replace(/^\n/, '')])].join('\n');
  if (brief) return { output: '', stderr, exitCode: 1 };
  const session = failure.latestVersion === '1.3' || failure.reason === 'no protocols available'
    ? ['Early data was not sent', 'Verify return code: 0 (ok)', '---']
    : [
      'SSL-Session:', `    Protocol  : TLSv${failure.latestVersion === '1.0' ? '1' : failure.latestVersion}`, '    Cipher    : 0000', '    Session-ID: ', '    Session-ID-ctx: ', '    Master-Key: ',
      '    PSK identity: None', '    PSK identity hint: None', '    SRP username: None', `    Start Time: ${Math.floor(host.now() / 1000)}`,
      '    Timeout   : 7200 (sec)', '    Verify return code: 0 (ok)', '    Extended master secret: no', '---',
    ];
  const report = [
    '---', 'no peer certificate available', '---', 'No client certificate CA names sent', '---',
    `SSL handshake has read ${failure.bytesRead} bytes and written ${failure.bytesWritten} bytes`, 'Verification: OK', '---',
    'New, (NONE), Cipher is (NONE)', 'Secure Renegotiation IS NOT supported', 'Compression: NONE', 'Expansion: NONE', 'No ALPN negotiated', ...session,
  ];
  return {
    output: ['CONNECTED(00000003)', ...report].join('\n'), stderr, exitCode: 1,
    interleaved: ['CONNECTED(00000003)', ...(stderr === '' ? [] : [stderr]), ...report].join('\n'),
  };
}

export function briefReport(version: string, suite: string, leaf: X509Certificate, details: TlsHandshakeDetails, verification: PeerVerification): string[] {
  const legacy = version !== '1.3';
  return [
    'CONNECTION ESTABLISHED', `Protocol version: TLSv${version === '1.0' ? '1' : version}`, `Ciphersuite: ${suite}`,
    `Peer certificate: ${opensslDistinguishedName(leaf.subject)}`,
    ...(details.peerSignature ? [...(details.peerSignature.digest === null ? [] : [`Hash used: ${details.peerSignature.digest}`]), `Signature type: ${details.peerSignature.type}`] : []),
    verification.code === 0 ? 'Verification: OK' : `Verification error: ${verification.text}`,
    ...(legacy && /^ECDHE/.test(suite) ? ['Supported Elliptic Curve Point Formats: uncompressed:ansiX962_compressed_prime:ansiX962_compressed_char2'] : []),
    ...(details.serverTempKey ? [`Server Temp Key: ${details.serverTempKey}`] : []),
  ];
}

export function publicKeyBits(cert: X509Certificate): number {
  const rsa = materialToPublicKey(cert.publicKey.material);
  return rsa ? bitLength(rsa.n) : 256;
}

export function connectionRefused(host: OpenSslHost, errno: Errno): OpenSslResult {
  return {
    output: '', exitCode: 1,
    stderr: `${withErrors(host, '', [
      systemFailure(errno, 'BIO_connect', '../crypto/bio/bio_sock2.c', 114, 'calling connect()'),
      { code: 0x10000067, library: 'BIO routines', routine: 'BIO_connect', reason: 'connect error', file: '../crypto/bio/bio_sock2.c', line: 116 },
    ]).replace(/^\n/, '')}\nconnect:errno=${errnoNumber(errno)}`,
  };
}

export function lookupFailed(host: OpenSslHost, reason: string): OpenSslResult {
  return {
    output: '', exitCode: 1,
    stderr: `${withErrors(host, '', [
      { code: 0x10080002, library: 'BIO routines', routine: 'BIO_lookup_ex', reason: 'system lib', file: '../crypto/bio/bio_addr.c', line: 738, data: reason },
    ]).replace(/^\n/, '')}\nconnect:errno=0`,
  };
}

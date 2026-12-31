import { strerror } from '@/network/core/Errno';
import { isIpLiteral } from '@/network/dns/compat/DnsWireCompat';
import { simulationNowMs } from '@/network/core/SystemClock';

import { curlDistinguishedName } from '@/network/pki/der/DistinguishedName';
import { opensslAlertReason, opensslErrorLine } from '@/network/tls/alerts';
import { x509VerifyError } from '@/network/pki/x509VerifyErrors';
import { opensslDate } from '@/network/crypto/openssl/OpenSslText';
import type { VerificationReason } from '@/network/pki/CertificateVerifier';
import { resolveCipherList } from '@/network/tls/legacy/legacyCipherSuites';
import { legacySuiteByName, type TlsProtocolVersion } from '@/network/tls/legacy/legacyCipherSuites';
import { Http1ClientSession } from '../http1/Http1ClientSession';
import { HttpsClientSession } from '../https/HttpsClientSession';
import {
  CertificateVerifier,
  certificateMatchesHostname,
  type VerificationResult,
} from '@/network/pki/CertificateVerifier';
import { pemToCertChain, pemToCrls } from '@/network/pki/pem';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { createRequest, type HttpMessage, type HttpMethod } from '../semantics/types';
import { encodeBasicCredentials } from '../auth/BasicAuth';
import type { CookieJar } from '../cookies/CookieJar';
import { serializeCookieHeader } from '../cookies/SetCookie';
import { jarFromArgument, serializeNetscapeCookies } from './CurlCookies';
import { buildMultipart } from './CurlForm';
import { isKnownMethod } from '../semantics/methods';
import type { CurlOptions, LocalPortRange } from './CurlArgs';
import { MAX_PORT, PortNumber } from '@/network/core/ports/PortNumber';
import type { CurlHost } from './CurlHost';
import type { TcpSocket } from '@/network/tcp/TcpStack';
import { performCurlFtp } from './CurlFtp';
import { isFileUrl, parseFileUrl, performCurlFile } from './CurlFile';
import { judgeCertStatus } from './CurlCertStatus';
import { curlHandshakeLines } from './CurlHandshakeTrace';
import { loadCurlClientCredential } from './CurlClientCertificate';
import { parseGroupList } from '@/network/tls/legacy/sslConf';
import { encodeRequest } from '../http1/Http1Wire';
import { ACCEPT_ENCODING_VALUE, decodeContentCodings } from '../ContentCodings';
import { pinnedKeyMatches, publicKeyHashLine, PINNED_KEY_MISMATCH } from './CurlPinning';
import { encodeSubjectPublicKeyInfo } from '@/network/pki/der/X509Der';
import { binaryStringToBytes, bytesToBinaryString, wireStringOfFileText } from '@/crypto/encoding';


function opensslSuiteName(name: string): string {
  return legacySuiteByName(name)?.opensslName ?? name;
}

const WRONG_VERSION_NUMBER = 0x10b;
const UNEXPECTED_EOF_WHILE_READING = 0x126;

function servedNameMatches(certificate: X509Certificate | null, name: string): boolean {
  return certificate !== null && certificateMatchesHostname(certificate, name);
}
const NO_PROTOCOLS_AVAILABLE = 0xbf;

const ALL_TLS_VERSIONS: readonly TlsProtocolVersion[] = ['1.0', '1.1', '1.2', '1.3'];

interface CurlTlsConfig {
  readonly versions: readonly TlsProtocolVersion[];
  readonly cipherList?: string;
  readonly tls13Ciphersuites?: string;
  readonly supportedGroups?: readonly string[];
  readonly alpn?: readonly string[];
}

function curlTlsPolicy(
  opts: CurlOptions,
): { ok: true; config: CurlTlsConfig } | { ok: false; message: string } {
  const min = ALL_TLS_VERSIONS.indexOf(opts.tlsMin ?? '1.2');
  const max = ALL_TLS_VERSIONS.indexOf(opts.tlsMax ?? '1.3');
  const versions = ALL_TLS_VERSIONS.filter((_, index) => index >= min && index <= max);
  const config: { -readonly [K in keyof CurlTlsConfig]: CurlTlsConfig[K] } = { versions };
  if (opts.ciphers !== null) {
    if (resolveCipherList(opts.ciphers).ok === false) {
      return { ok: false, message: `curl: (59) failed setting cipher list: ${opts.ciphers}` };
    }
    config.cipherList = opts.ciphers;
  }
  if (opts.tls13Ciphers !== null) config.tls13Ciphersuites = opts.tls13Ciphers;
  if (opts.http2) config.alpn = ['h2', 'http/1.1'];
  if (opts.curves !== null) {
    const groups = parseGroupList(opts.curves);
    if (groups.ok === false) return { ok: false, message: `curl: (59) failed setting curves list: '${opts.curves}'` };
    config.supportedGroups = groups.groups;
  }
  return { ok: true, config };
}

export interface CurlUrl {
  readonly scheme: 'http' | 'https' | 'ftp' | 'file';
  readonly host: string;
  readonly user?: string;
  readonly password?: string;
  readonly port: number;
  readonly path: string;
  readonly effective: string;
}

export interface CurlHeaderPair { readonly name: string; readonly value: string }

export type CurlResponseHead = Pick<CurlSuccess, 'httpVersion' | 'statusCode' | 'reasonPhrase' | 'headers'>;

export interface TransferStats {
  startedAt: number;
  requestBytes: number;
  uploadBytes: number;
  headerBytes: number;
  connects: number;
  namelookupAt: number | null;
  connectAt: number | null;
  appconnectAt: number | null;
  pretransferAt: number | null;
  starttransferAt: number | null;
  redirectMs: number;
  sslVerifyResult: number;
  numCerts: number;
  readonly previousHeads: CurlResponseHead[];
}

export function newTransferStats(): TransferStats {
  return {
    startedAt: simulationNowMs(), requestBytes: 0, uploadBytes: 0, headerBytes: 0, connects: 0, namelookupAt: null,
    connectAt: null, appconnectAt: null, pretransferAt: null, starttransferAt: null, redirectMs: 0,
    sslVerifyResult: 0, numCerts: 0, previousHeads: [],
  };
}

export interface CurlSuccess {
  readonly ok: true;
  readonly url: CurlUrl;
  readonly remoteIp: string;
  readonly localIp: string;
  readonly localPort: number;
  readonly statusCode: number;
  readonly reasonPhrase: string;
  readonly httpVersion: string;
  readonly headers: readonly CurlHeaderPair[];
  readonly body: string;
  readonly method: string;
  readonly numRedirects: number;
  readonly trace: readonly string[];
  stats?: TransferStats;
}

export interface CurlFailure {
  readonly ok: false;
  readonly code: number;
  readonly message: string;
  readonly url: CurlUrl | null;
  readonly remoteIp: string;
  readonly method: string;
  readonly numRedirects: number;
  readonly trace: readonly string[];
  stats?: TransferStats;
}

export type CurlOutcome = CurlSuccess | CurlFailure;

class InsecureCertificateVerifier extends CertificateVerifier {
  verify(): VerificationResult {
    return { ok: true };
  }
}

function x509VerifyResult(
  reason: string | null, peer: X509Certificate | null, chain: readonly X509Certificate[],
  anchors: readonly X509Certificate[], nowMs: number, insecure: boolean, handshakeFailed: boolean,
): { n: number; texte: string } | null {
  if (peer === null) return handshakeFailed && !insecure ? { n: 20, texte: 'unable to get local issuer certificate' } : null;
  const settled = reason !== null
    ? { ok: false as const, reason: reason as VerificationReason }
    : new CertificateVerifier({ trustAnchors: anchors, clock: () => nowMs }).verify(peer, undefined, chain.filter(candidate => candidate !== peer));
  return settled.ok === false ? x509VerifyError(settled.reason, peer, [], chain) : null;
}

const URL_RE = /^(?:([A-Za-z][A-Za-z0-9+.-]*):\/\/)?(?:([^/?#@]*)@)?(\[[0-9A-Fa-f:.]+\]|[^/?#:@\[\]]+)(?::(\d+))?([/?#].*)?$/;

const hostInAuthority = (host: string): string => (host.includes(':') ? `[${host}]` : host);

const DEFAULT_PORTS: Readonly<Record<CurlUrl['scheme'], number>> = { http: 80, https: 443, ftp: 21, file: 0 };

export type UrlParse =
  | { ok: true; url: CurlUrl }
  | { ok: false; code: number; message: string };

export function parseCurlUrl(raw: string): UrlParse {
  if (isFileUrl(raw)) return parseFileUrl(raw);
  const m = URL_RE.exec(raw);
  if (!m) return { ok: false, code: 3, message: 'curl: (3) URL using bad/illegal format or missing URL' };
  const scheme = (m[1] ?? 'http').toLowerCase();
  if (scheme !== 'http' && scheme !== 'https' && scheme !== 'ftp') {
    return { ok: false, code: 1, message: `curl: (1) Protocol "${scheme}" not supported or disabled in libcurl` };
  }
  const userinfo = m[2];
  const host = m[3].replace(/^\[|\]$/g, '');
  const port = m[4] ? parseInt(m[4], 10) : DEFAULT_PORTS[scheme];
  const path = m[5] || '/';
  const authority = port === DEFAULT_PORTS[scheme] ? hostInAuthority(host) : `${hostInAuthority(host)}:${port}`;
  const colon = userinfo === undefined ? -1 : userinfo.indexOf(':');
  const credentials = userinfo === undefined ? {}
    : colon < 0 ? { user: decodeURIComponent(userinfo) }
    : { user: decodeURIComponent(userinfo.slice(0, colon)), password: decodeURIComponent(userinfo.slice(colon + 1)) };
  return { ok: true, url: { scheme, host, port, path, effective: `${scheme}://${authority}${path}`, ...credentials } };
}

function headerPairs(message: HttpMessage): CurlHeaderPair[] {
  return message.headers.entries().map(([name, value]) => ({ name, value }));
}



export function resolvedOverride(opts: CurlOptions, url: CurlUrl): string | null {
  const entry = opts.resolve.find((r) => r.host === url.host && r.port === url.port);
  return entry ? entry.address : null;
}

function readAsWireString(host: CurlHost, path: string): string | null {
  const text = host.readFile(path);
  return text === null ? null : wireStringOfFileText(text);
}

function bodyFor(opts: CurlOptions, host: CurlHost): string | null {
  if (opts.uploadFile !== null) return readAsWireString(host, opts.uploadFile);
  if (opts.data.length === 0) return null;
  return wireStringOfFileText(opts.data.join('&'));
}

function methodFor(opts: CurlOptions): string {
  if (opts.method) return opts.method;
  if (opts.head) return 'HEAD';
  if (opts.form.length > 0) return 'POST';
  // `-T` fait un PUT, pas un POST : c'est un TÉLÉVERSEMENT, et le
  // confondre changerait la sémantique côté serveur.
  if (opts.uploadFile !== null) return 'PUT';
  if (opts.data.length > 0) return 'POST';
  return 'GET';
}

interface CustomHeader {
  readonly name: string;
  readonly value: string | null;
}

function parseCustomHeaders(specs: readonly string[]): CustomHeader[] {
  const parsed: CustomHeader[] = [];
  for (const spec of specs) {
    const colon = spec.indexOf(':');
    if (colon === -1) {
      if (spec.endsWith(';')) parsed.push({ name: spec.slice(0, -1).trim(), value: '' });
      continue;
    }
    const name = spec.slice(0, colon).trim();
    if (name) parsed.push({ name, value: spec.slice(colon + 1).trim() === '' ? null : spec.slice(colon + 1).trim() });
  }
  return parsed;
}

export interface ProxyHop { readonly host: string; readonly port: number }

const CURL_DEFAULT_PROXY_PORT = 1080;

export function proxyHopOf(proxy: string | null): ProxyHop | null {
  if (proxy === null || proxy === '') return null;
  const bare = proxy.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/\/.*$/, '');
  const colon = bare.lastIndexOf(':');
  if (colon > 0 && /^\d+$/.test(bare.slice(colon + 1))) {
    return { host: bare.slice(0, colon), port: Number(bare.slice(colon + 1)) };
  }
  return { host: bare, port: CURL_DEFAULT_PROXY_PORT };
}

async function openTunnel(socket: TcpSocket, url: CurlUrl): Promise<string | null> {
  const authority = `${hostInAuthority(url.host)}:${url.port}`;
  const answer = await new Promise<string>((resolve) => {
    let received = '';
    const settle = (): void => { stop(); stopClose(); resolve(received); };
    const stop = socket.onData((chunk) => {
      received += String(chunk);
      if (received.includes('\r\n\r\n')) settle();
    });
    const stopClose = socket.onClose(settle);
    socket.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`);
  });
  const status = /^HTTP\/1\.[01] (\d{3})/.exec(answer);
  if (status === null) return '000';
  return status[1] === '200' ? null : status[1];
}

function buildRequest(
  url: CurlUrl, method: string, opts: CurlOptions, body: string | null,
  jar?: CookieJar, formContentType?: string,
): HttpMessage {
  const verb: HttpMethod = isKnownMethod(method) ? method : 'GET';
  const request = createRequest(verb, proxyHopOf(opts.proxy) !== null && url.scheme === 'http' ? `http://${hostInAuthority(url.host)}${url.port === 80 ? '' : `:${url.port}`}${url.path}` : url.path);
  const custom = parseCustomHeaders(opts.headers);
  const overridden = (name: string): boolean => custom.some((h) => h.name.toLowerCase() === name.toLowerCase());
  const authority = (url.scheme === 'https' && url.port === 443) || (url.scheme === 'http' && url.port === 80)
    ? hostInAuthority(url.host)
    : `${hostInAuthority(url.host)}:${url.port}`;
  if (!overridden('Host')) request.headers.set('Host', authority);
  if (opts.user && !overridden('Authorization')) {
    const colon = opts.user.indexOf(':');
    const name = colon === -1 ? opts.user : opts.user.slice(0, colon);
    const secret = colon === -1 ? '' : opts.user.slice(colon + 1);
    request.headers.set('Authorization', encodeBasicCredentials(name, secret));
  }
  if (!overridden('User-Agent')) request.headers.set('User-Agent', opts.userAgent);
  for (const header of custom) {
    if (header.value !== null) request.headers.append(header.name, header.value);
  }
  if (!overridden('Accept')) request.headers.set('Accept', opts.json ? 'application/json' : '*/*');
  if (opts.compressed && !overridden('Accept-Encoding')) request.headers.set('Accept-Encoding', ACCEPT_ENCODING_VALUE);
  if (opts.range !== null && !overridden('Range')) request.headers.set('Range', `bytes=${opts.range}`);
  if (opts.referer !== null && !overridden('Referer')) request.headers.set('Referer', opts.referer);
  if (jar) {
    const envoyes = jar.cookiesFor(url.host, url.path.split('?')[0], {
      secure: url.scheme === 'https',
    });
    if (envoyes.length > 0 && !overridden('Cookie')) request.headers.set('Cookie', serializeCookieHeader(envoyes));
  }
  if (body !== null) {
    request.headers.set('Content-Length', String(body.length));
    if (formContentType) request.headers.set('Content-Type', formContentType);
    else if (opts.uploadFile === null && !overridden('Content-Type')) {
      request.headers.set('Content-Type', opts.json ? 'application/json' : 'application/x-www-form-urlencoded');
    }
    request.body = binaryStringToBytes(body);
  }
  return request;
}

function traceRequest(trace: string[], request: HttpMessage, url: CurlUrl): void {
  trace.push(`> ${request.method} ${url.path} HTTP/1.1`);
  for (const [name, value] of request.headers.entries()) trace.push(`> ${name}: ${value}`);
  trace.push('> ');
}

function traceResponse(trace: string[], response: HttpMessage): void {
  trace.push(`< HTTP/${response.httpVersion} ${response.statusCode} ${response.reasonPhrase ?? ''}`.trimEnd());
  for (const [name, value] of response.headers.entries()) trace.push(`< ${name}: ${value}`);
  trace.push('< ');
}

export function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

function redirectMethod(status: number, method: string): string {
  if (status === 307 || status === 308) return method;
  if (method === 'HEAD') return 'HEAD';
  return 'GET';
}

export function resolveLocation(base: CurlUrl, location: string): UrlParse {
  if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(location)) return parseCurlUrl(location);
  if (location.startsWith('/')) {
    const authority = (base.scheme === 'https' && base.port === 443) || (base.scheme === 'http' && base.port === 80)
      ? hostInAuthority(base.host)
      : `${hostInAuthority(base.host)}:${base.port}`;
    return parseCurlUrl(`${base.scheme}://${authority}${location}`);
  }
  const dir = base.path.slice(0, base.path.lastIndexOf('/') + 1);
  const authority = (base.scheme === 'https' && base.port === 443) || (base.scheme === 'http' && base.port === 80)
    ? hostInAuthority(base.host)
    : `${hostInAuthority(base.host)}:${base.port}`;
  return parseCurlUrl(`${base.scheme}://${authority}${dir}${location}`);
}

export type DialOutcome =
  | { readonly kind: 'open'; readonly socket: TcpSocket }
  | { readonly kind: 'bind-failed' }
  | { readonly kind: 'refused'; readonly elapsedMs: number }
  | { readonly kind: 'kernel-timeout'; readonly elapsedMs: number }
  | { readonly kind: 'timeout'; readonly elapsedMs: number }
  | { readonly kind: 'aborted' };

const CURL_DEFAULT_CONNECT_TIMEOUT_MS = 300_000;

export interface DialPolicy {
  readonly connectTimeoutMs: number | null;
  readonly maxTimeMs: number | null;
  readonly operationStartedAt: number;
  readonly localPorts: LocalPortRange | null;
}

export function startOperation(host: CurlHost, opts: CurlOptions): DialPolicy {
  return {
    connectTimeoutMs: opts.connectTimeoutMs,
    maxTimeMs: opts.maxTimeMs,
    operationStartedAt: host.tcpStack().clock().now(),
    localPorts: opts.localPorts,
  };
}

function freeLocalPort(host: CurlHost, address: string, range: LocalPortRange): PortNumber | null {
  for (let port = range.first; port < range.first + range.count && port <= MAX_PORT; port++) {
    const candidate = PortNumber.of(port);
    if (!host.tcpStack().localPortInUse(candidate, address)) return candidate;
  }
  return null;
}

function connectLimitMs(budget: DialPolicy, now: number): number {
  const connectLimit = budget.connectTimeoutMs ?? CURL_DEFAULT_CONNECT_TIMEOUT_MS;
  if (budget.maxTimeMs === null) return connectLimit;
  const operationLeft = budget.maxTimeMs - (now - budget.operationStartedAt);
  return Math.max(0, Math.min(connectLimit, operationLeft));
}

export async function dial(
  host: CurlHost, address: string, port: number, budget: DialPolicy,
): Promise<DialOutcome> {
  const stack = host.tcpStack();
  const clock = stack.clock();
  const signal = host.signal;
  if (signal?.aborted) return { kind: 'aborted' };
  const startedAt = clock.now();
  const limitMs = connectLimitMs(budget, startedAt);
  const elapsed = (): number => Math.round(clock.now() - startedAt);
  const localPort = budget.localPorts ? freeLocalPort(host, address, budget.localPorts) : undefined;
  if (localPort === null) return { kind: 'bind-failed' };
  const socket = stack.connect(address, port, { localPort });
  if (!socket) return { kind: 'refused', elapsedMs: elapsed() };
  if (signal) {
    const closeOnAbort = (): void => { socket.close(); };
    signal.addEventListener('abort', closeOnAbort, { once: true });
    socket.onClose(() => signal.removeEventListener('abort', closeOnAbort));
  }
  const settled = await new Promise<'open' | 'closed' | 'deadline'>((resolve) => {
    if (socket.state === 'established') { resolve('open'); return; }
    if (socket.closed) { resolve('closed'); return; }
    const timer = clock.setTimeout(() => { offOpen(); offClose(); resolve('deadline'); }, limitMs);
    const offOpen = socket.onOpen(() => { clock.clear(timer); offOpen(); offClose(); resolve('open'); });
    const offClose = socket.onClose(() => { clock.clear(timer); offOpen(); offClose(); resolve('closed'); });
  });
  if (signal?.aborted) return { kind: 'aborted' };
  if (settled === 'open') return { kind: 'open', socket };
  if (settled === 'deadline') {
    socket.close();
    return { kind: 'timeout', elapsedMs: elapsed() };
  }
  return socket.connectRefused || socket.connectProhibited
    ? { kind: 'refused', elapsedMs: elapsed() }
    : { kind: 'kernel-timeout', elapsedMs: elapsed() };
}

export function connectFailure(
  outcome: Exclude<DialOutcome, { kind: 'open' }>, url: CurlUrl, port: number, remoteIp: string,
  method: string, numRedirects: number, trace: readonly string[],
): CurlFailure {
  if (outcome.kind === 'timeout') {
    return connectTimeoutFailure(url, outcome.elapsedMs, remoteIp, method, numRedirects, trace);
  }
  if (outcome.kind === 'aborted') {
    return { ok: false, code: 130, message: '', url, remoteIp, method, numRedirects, trace };
  }
  if (outcome.kind === 'bind-failed') {
    return {
      ok: false, code: 45, message: 'curl: (45) bind failed with errno 98: Address already in use',
      url, remoteIp, method, numRedirects, trace,
    };
  }
  const code = outcome.kind === 'kernel-timeout' ? 28 : 7;
  return {
    ok: false, code,
    message: `curl: (${code}) Failed to connect to ${url.host} port ${port} after ${outcome.elapsedMs} ms: Couldn't connect to server`,
    url, remoteIp, method, numRedirects, trace,
  };
}

export function connectTimeoutFailure(
  url: CurlUrl, elapsedMs: number, remoteIp: string, method: string,
  numRedirects: number, trace: readonly string[],
): CurlFailure {
  return {
    ok: false, code: 28,
    message: `curl: (28) Failed to connect to ${url.host} port ${url.port} after ${elapsedMs} ms: Timeout was reached`,
    url, remoteIp, method, numRedirects, trace,
  };
}

export async function performCurlRequest(
  host: CurlHost,
  first: CurlUrl,
  opts: CurlOptions,
): Promise<CurlOutcome> {
  const stats = newTransferStats();
  const outcome = await performHttpRequest(host, first, opts, stats);
  return { ...outcome, stats };
}

function headBytesOf(response: HttpMessage): number {
  const status = `HTTP/${response.httpVersion} ${response.statusCode} ${response.reasonPhrase ?? ''}`.trimEnd();
  return [status, ...response.headers.entries().map(([name, value]) => `${name}: ${value}`)].join('\r\n').length + 4;
}

async function performHttpRequest(
  host: CurlHost,
  first: CurlUrl,
  opts: CurlOptions,
  stats: TransferStats,
): Promise<CurlOutcome> {
  const trace: string[] = [];
  const body = bodyFor(opts, host);
  // `-T` sur un fichier absent est une erreur AVANT toute connexion :
  // curl ne va pas ouvrir une socket pour découvrir qu'il n'a rien à
  // envoyer.
  if (opts.uploadFile !== null && body === null) {
    return {
      ok: false, code: 26,
      message: `curl: (26) Failed to open/read local data from file/application`,
      url: first, remoteIp: '', method: 'PUT', numRedirects: 0, trace: [],
    };
  }
  const budget = startOperation(host, opts);
  if (first.scheme === 'file') return performCurlFile(host, first, opts, body);
  if (first.scheme === 'ftp') return performCurlFtp(host, first, opts, body, budget);
  // Le corps multipart est construit AVANT toute connexion : un
  // fichier de partie absent doit échouer comme `-T`, sans ouvrir de
  // socket pour rien.
  let formContentType: string | undefined;
  let corpsForm: string | null = null;
  if (opts.form.length > 0) {
    const forme = buildMultipart(opts.form, (p) => host.readFile(p));
    if (forme.ok === false) {
      return {
        ok: false, code: forme.code, message: forme.message,
        url: first, remoteIp: '', method: 'POST', numRedirects: 0, trace: [],
      };
    }
    formContentType = forme.contentType;
    corpsForm = forme.body;
  }
  let url = first;
  let method = methodFor(opts);
  let sendBody = body !== null || opts.form.length > 0;
  let redirects = 0;
  let remoteIp = '';
  // Le bocal vit pour tout le transfert, redirections comprises — et
  // c'est là qu'il sert vraiment : une session s'ouvre par un `302` qui
  // pose le témoin, et la requête suivante doit le porter.
  const jar = jarFromArgument(opts.cookie, first.host, (p) => host.readFile(p), () => host.tcpStack().nowMs());

  // `--cacert` REPLACES the machine's trust store, it does not add to it.
  // That is the whole reason a lab uses it: the operator's own root has to
  // be the only thing that can vouch for the server, otherwise passing the
  // wrong bundle would still succeed through the system anchors and the
  // option would prove nothing. Resolved once, before any connection, so a
  // path that does not exist fails the way real curl fails it — before the
  // handshake, not after.
  let anchors: readonly X509Certificate[] = host.trustAnchors();
  if (opts.caCert !== null) {
    const pem = host.readFile(opts.caCert);
    if (pem === null) {
      return {
        ok: false, code: 77,
        message: `curl: (77) error setting certificate file: ${opts.caCert}`,
        url: null, remoteIp, method, numRedirects: redirects, trace,
      };
    }
    anchors = pemToCertChain(pem);
  }
  const crls = opts.crlFile === null ? [] : pemToCrls(host.readFile(opts.crlFile) ?? '');
  if (opts.crlFile !== null && crls.length === 0) {
    return {
      ok: false, code: 82,
      message: `curl: (82) error loading CRL file: ${opts.crlFile}`,
      url: null, remoteIp, method, numRedirects: redirects, trace,
    };
  }

  for (;;) {
    const via = proxyHopOf(opts.proxy);
    const override = via === null ? resolvedOverride(opts, url) : undefined;
    let address = override;
    if (!address) {
      const resolved = await host.resolveHostname(via?.host ?? url.host, opts.ipFamily ?? undefined);
      if (!resolved) {
        return {
          ok: false, code: 6, message: `curl: (6) Could not resolve host: ${url.host}`,
          url, remoteIp, method, numRedirects: redirects, trace,
        };
      }
      address = resolved;
    }
    const hopStartedAt = simulationNowMs();
    stats.namelookupAt ??= hopStartedAt;
    remoteIp = address;
    let ticketLines: readonly string[] = [];
    trace.push(`*   Trying ${address}:${via?.port ?? url.port}...`);

    const request = buildRequest(
      url, method, opts, sendBody ? (corpsForm ?? body) : null, jar, formContentType);
    const sentBytes = (): void => {
      stats.requestBytes += encodeRequest(request).length;
      stats.uploadBytes += request.body?.length ?? 0;
    };

    let response: HttpMessage | null = null;
    let failure: CurlFailure | null = null;
    let local = { ip: '', port: 0 };

    if (url.scheme === 'https') {
      const verifier = opts.insecure
        ? new InsecureCertificateVerifier({ trustAnchors: [] })
        : new CertificateVerifier({
          trustAnchors: anchors, clock: () => host.tcpStack().nowMs(),
          ...(opts.crlFile === null ? {} : { crls, revocationCheck: 'crl-strict' as const, partialChain: false }),
        });
      const porte = await dial(host, address, via?.port ?? url.port, budget);
      if (porte.kind !== 'open') {
        return connectFailure(porte, url, via?.port ?? url.port, remoteIp, method, redirects, trace);
      }
      local = { ip: porte.socket.localIp, port: porte.socket.localPort };
      stats.connects++;
      stats.connectAt = simulationNowMs();
      if (via !== null) {
        const refused = await openTunnel(porte.socket, url);
        if (refused !== null) {
          porte.socket.close();
          return {
            ok: false, code: 56, message: `curl: (56) CONNECT tunnel failed, response ${refused}`,
            url, remoteIp, method, numRedirects: redirects, trace,
          };
        }
      }
      sentBytes();

      let session: HttpsClientSession | null = null;
      try {
        const clientCredential = loadCurlClientCredential(opts, (p) => host.readFile(p));
        if (clientCredential.ok === false) {
          return {
            ok: false, code: 58, message: clientCredential.message,
            url, remoteIp, method, numRedirects: redirects, trace,
          };
        }
        const tlsPolicy = curlTlsPolicy(opts);
        if (tlsPolicy.ok === false) {
          return {
            ok: false, code: 59, message: tlsPolicy.message,
            url, remoteIp, method, numRedirects: redirects, trace,
          };
        }
        const credential = clientCredential.credential;
        session = new HttpsClientSession(host.tcpStack(), via === null ? address : url.host, url.port, {
          ...(opts.verbose ? { recordsHandshake: true } : {}),
          middleboxCompatibility: true,
          verifier, ...(isIpLiteral(url.host) ? {} : { serverName: url.host, verifyHostname: false }), ...tlsPolicy.config, ...(opts.certStatus ? { collectOcspStaple: true } : {}),
          ...(credential ? { clientCert: credential.cert, clientChain: credential.chain, clientPrivateKey: credential.key } : {}),
        });
        session.adopt(porte.socket);
        const result = await session.sendAsync(request);
        stats.appconnectAt = session.handshakeCompletedAtMs ?? stats.connectAt;
        stats.pretransferAt = stats.appconnectAt;
        const handshake = session.handshake;
        const told = curlHandshakeLines(session.handshakeRecord, tlsPolicy.config.versions?.at(-1) ?? '1.3', handshake?.negotiatedVersion ?? null);
        if (handshake !== null) trace.push(`* Connected to ${url.host} (${address}) port ${url.port}`, ...told.handshake);
        ticketLines = told.afterwards;
        stats.numCerts = handshake?.result === 'success'
          ? handshake.peerCertificateChain.length || (session.peerCertificate ? 1 : 0) : 0;
        const verifyResult = x509VerifyResult(
          handshake?.peerVerificationReason ?? null, session.peerCertificate ?? handshake?.peerCertificate ?? null,
          handshake?.peerCertificateChain ?? [],
          anchors, host.tcpStack().nowMs(), opts.insecure, handshake?.result === 'failure',
        );
        stats.sslVerifyResult = verifyResult?.n ?? 0;
        const peerAlert = handshake?.peerAlert ?? null;
        const localReason = handshake?.result === 'failure' ? handshake.peerVerificationReason : null;
        const statusProblem = opts.certStatus && result.ok
          ? judgeCertStatus(handshake?.receivedStaple ?? null, session.peerCertificate, handshake?.peerCertificateChain ?? [], anchors, simulationNowMs())
          : null;
        if (!result.ok || !result.response) {
          if (handshake?.lacksProtocol) {
            failure = {
              ok: false, code: 35, message: `curl: (35) OpenSSL/3.0.13: ${opensslErrorLine(NO_PROTOCOLS_AVAILABLE, 'no protocols available')}`,
              url, remoteIp, method, numRedirects: redirects, trace,
            };
          } else if (session.handshakeWasReset) {
            failure = {
              ok: false, code: 35,
              message: `curl: (35) OpenSSL SSL_connect: Connection reset by peer in connection to ${url.host}:${url.port} `,
              url, remoteIp, method, numRedirects: redirects, trace,
            };
          } else if (peerAlert !== null) {
            failure = {
              ok: false, code: 35, message: `curl: (35) OpenSSL/3.0.13: ${opensslAlertReason(peerAlert.description)}`,
              url, remoteIp, method, numRedirects: redirects, trace,
            };
          } else if (localReason !== null && handshake?.peerCertificate) {
            failure = {
              ok: false, code: 60,
              message: `curl: (60) SSL certificate problem: ${x509VerifyError(localReason as VerificationReason, handshake.peerCertificate, crls, handshake.peerCertificateChain).texte}`,
              url, remoteIp, method, numRedirects: redirects, trace,
            };
          } else if (session.handshakeCompletedAtMs !== null && (opts.insecure || servedNameMatches(session.peerCertificate, url.host))) {
            failure = session.connectionIsOpen
              ? {
                ok: false, code: 28,
                message: `curl: (28) Operation timed out after ${Math.round(host.tcpStack().clock().now() - budget.operationStartedAt)} milliseconds with 0 bytes received`,
                url, remoteIp, method, numRedirects: redirects, trace,
              }
              : {
                ok: false, code: 56,
                message: `curl: (56) OpenSSL SSL_read: OpenSSL/3.0.13: ${opensslErrorLine(UNEXPECTED_EOF_WHILE_READING, 'unexpected eof while reading')}, errno 0`,
                url, remoteIp, method, numRedirects: redirects, trace,
              };
          } else if (!opts.insecure) {
            failure = {
              ok: false, code: 60,
              message: 'curl: (60) SSL certificate problem: unable to get local issuer certificate',
              url, remoteIp, method, numRedirects: redirects, trace,
            };
          } else {
            failure = {
              ok: false, code: 35,
              message: `curl: (35) OpenSSL/3.0.13: ${opensslErrorLine(WRONG_VERSION_NUMBER, 'wrong version number')}`,
              url, remoteIp, method, numRedirects: redirects, trace,
            };
          }
        } else if (opts.pinnedPublicKey !== null && !(session.peerCertificate !== undefined && session.peerCertificate !== null
          && pinnedKeyMatches(opts.pinnedPublicKey, encodeSubjectPublicKeyInfo(session.peerCertificate.publicKey), (p) => host.readFile(p)))) {
          if (session.peerCertificate) trace.push(`*${publicKeyHashLine(encodeSubjectPublicKeyInfo(session.peerCertificate.publicKey))}`);
          failure = {
            ok: false, code: 90, message: `curl: (90) ${PINNED_KEY_MISMATCH}`,
            url, remoteIp, method, numRedirects: redirects, trace,
          };
        } else if (statusProblem !== null) {
          failure = {
            ok: false, code: 91, message: `curl: (91) ${statusProblem}`,
            url, remoteIp, method, numRedirects: redirects, trace,
          };
        } else {
          const peer = session.peerCertificate;
          if (peer && !opts.insecure && !certificateMatchesHostname(peer, url.host)) {
            failure = {
              ok: false, code: 60,
              message: `curl: (60) SSL: no alternative certificate subject name matches target host name '${url.host}'`,
              url, remoteIp, method, numRedirects: redirects, trace,
            };
          } else {
            trace.push(`* SSL connection using TLSv${session.handshake?.negotiatedVersion ?? '1.3'} / ${opensslSuiteName(session.handshake?.negotiatedCipherSuite ?? '')}`);
            if (peer) {
              trace.push('* Server certificate:');
              trace.push(`*  subject: ${curlDistinguishedName(peer.subject)}`);
              trace.push(`*  start date: ${opensslDate(peer.notBefore)}`);
              trace.push(`*  expire date: ${opensslDate(peer.notAfter)}`);
              trace.push(`*  issuer: ${curlDistinguishedName(peer.issuer)}`);
              trace.push(verifyResult === null ? '*  SSL certificate verify ok.'
                : `*  SSL certificate verify result: ${verifyResult.texte} (${verifyResult.n}), continuing anyway.`);
            }
            response = result.response;
          }
        }
      } catch {
        failure = {
          ok: false, code: 35,
          message: `curl: (35) OpenSSL/3.0.13: ${opensslErrorLine(WRONG_VERSION_NUMBER, 'wrong version number')}`,
          url, remoteIp, method, numRedirects: redirects, trace,
        };
      } finally {
        session?.close();
      }
    } else {
      const session = new Http1ClientSession(host.tcpStack(), address, via?.port ?? url.port);
      const porte = await dial(host, address, via?.port ?? url.port, budget);
      if (porte.kind !== 'open') {
        return connectFailure(porte, url, url.port, remoteIp, method, redirects, trace);
      }
      session.adopt(porte.socket);
      local = { ip: porte.socket.localIp, port: porte.socket.localPort };
      stats.connects++;
      stats.connectAt = simulationNowMs();
      stats.pretransferAt = stats.connectAt;
      sentBytes();
      // `sendAsync` et non `send` : un serveur qui doit authentifier par
      // AAA répond après un aller-retour, et le contrat synchrone rendait
      // sa réponse invisible. Un serveur synchrone répond au premier tour,
      // donc rien ne change pour nginx, Apache ou IIS.
      const responseWait = budget.maxTimeMs === null
        ? undefined
        : { timeoutMs: Math.max(0, budget.maxTimeMs - (host.tcpStack().clock().now() - budget.operationStartedAt)) };
      const result = await session.sendAsync(request, undefined, responseWait);
      session.close();
      if (!result.ok || !result.response) {
        const empty = result.error === 'Empty reply from server';
        failure = result.failure === 'response-timeout'
          ? {
            ok: false, code: 28,
            message: `curl: (28) Operation timed out after ${Math.round(host.tcpStack().clock().now() - budget.operationStartedAt)} milliseconds with 0 bytes received`,
            url, remoteIp, method, numRedirects: redirects, trace,
          }
          : result.failure === 'reset'
          ? {
            ok: false, code: 56, message: `curl: (56) Recv failure: ${host.resetText ?? strerror('ECONNRESET')}`,
            url, remoteIp, method, numRedirects: redirects, trace,
          }
          : empty
          ? {
            ok: false, code: 52, message: 'curl: (52) Empty reply from server',
            url, remoteIp, method, numRedirects: redirects, trace,
          }
          : connectFailure({ kind: 'refused', elapsedMs: 0 }, url, url.port, remoteIp, method, redirects, trace);
      } else {
        trace.push(`* Connected to ${url.host} (${address}) port ${url.port}`);
        response = result.response;
      }
    }

    if (failure) return failure;
    if (!response) {
      return {
        ok: false, code: 52, message: 'curl: (52) Empty reply from server',
        url, remoteIp, method, numRedirects: redirects, trace,
      };
    }

    stats.starttransferAt = simulationNowMs();
    stats.headerBytes += headBytesOf(response);
    traceRequest(trace, request, url);
    trace.push(...ticketLines);
    traceResponse(trace, response);

    // Récolté AVANT de décider d'une redirection : un `302` qui pose un
    // témoin de session est le cas d'usage même de cette option, et
    // attendre la réponse finale le perdrait.
    for (const [nom, valeur] of response.headers.entries()) {
      if (nom.toLowerCase() === 'set-cookie') {
        jar.setFromHeader(valeur, url.host, url.path.split('?')[0]);
      }
    }

    const status = response.statusCode ?? 0;
    const location = response.headers.get('Location');
    if (opts.location && isRedirect(status) && location) {
      if (redirects >= opts.maxRedirs) {
        return {
          ok: false, code: 47,
          message: `curl: (47) Maximum (${opts.maxRedirs}) redirects followed`,
          url, remoteIp, method, numRedirects: redirects, trace,
        };
      }
      const next = resolveLocation(url, location);
      if (next.ok === false) {
        return {
          ok: false, code: next.code, message: next.message,
          url, remoteIp, method, numRedirects: redirects, trace,
        };
      }
      if (next.url.scheme === 'file') {
        return {
          ok: false, code: 1, message: 'curl: (1) Protocol "file" not supported or disabled in libcurl',
          url, remoteIp, method, numRedirects: redirects, trace,
        };
      }
      stats.redirectMs += simulationNowMs() - hopStartedAt;
      stats.previousHeads.push({
        httpVersion: response.httpVersion, statusCode: status, reasonPhrase: response.reasonPhrase ?? '',
        headers: response.headers.entries().map(([name, value]) => ({ name, value })),
      });
      trace.push(`* Issue another request to this URL: '${next.url.effective}'`);
      const redirected = redirectMethod(status, method);
      if (redirected !== method) sendBody = false;
      method = redirected;
      url = next.url;
      redirects++;
      continue;
    }

    trace.push(`* Connection #0 to host ${url.host} left intact`);
    // `-c` écrit le bocal à la FIN du transfert, comme curl : ce qu'il
    // garde est l'état après la dernière réponse, redirections
    // comprises.
    if (opts.cookieJar !== null) {
      host.writeFile(opts.cookieJar, serializeNetscapeCookies(jar.entries()));
    }
    const codings = response.headers.getAll('Content-Encoding');
    const decoded = opts.compressed && method !== 'HEAD' && response.body && codings.length > 0
      ? decodeContentCodings(response.body, codings.join(','))
      : null;
    if (decoded !== null && decoded.ok === false) {
      return {
        ok: false, code: 61, message: `curl: (61) ${decoded.message}`,
        url, remoteIp, method, numRedirects: redirects, trace,
      };
    }
    const received = decoded !== null && decoded.ok ? decoded.body : response.body;
    return {
      ok: true,
      url,
      remoteIp,
      localIp: local.ip,
      localPort: local.port,
      statusCode: status,
      reasonPhrase: response.reasonPhrase ?? '',
      httpVersion: response.httpVersion,
      headers: headerPairs(response),
      body: received ? bytesToBinaryString(received) : '',
      method,
      numRedirects: redirects,
      trace,
    };
  }
}

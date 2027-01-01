import { bytesToBase64, bytesToBinaryString, binaryStringToBytes, bytesToHex } from '@/crypto/encoding';
import { sha1, sha256 } from '@/crypto/hash';
import { IPAddress, IPv6Address } from '@/network/core/types';
import type { TcpStack } from '@/network/tcp/TcpStack';
import { HttpsClientSession, type HttpsClientConfig } from '@/network/http/https/HttpsClientSession';
import type { HttpsByteStream } from '@/network/http/https/HttpsServerSession';
import { createRequest, type HttpMessage } from '@/network/http/semantics/types';
import { decodeIpPacket, encodePacket, type IpPacket } from '@/network/ipsec/packetCodec';
import { CertificateVerifier, certificateMatchesHostname, type VerificationReason } from '@/network/pki/CertificateVerifier';
import { encodePublicKeySpki } from '@/network/pki/der/KeyDer';
import { pemToCertChain } from '@/network/pki/pem';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { ANYCONNECT_COOKIE, ANYCONNECT_TUNNEL_PATH, readAnyConnectAnswer, xmlEscaped, type AnyConnectAnswer, type AuthFormSelect } from '@/network/sslvpn/AnyConnectMessages';
import { CSTP_PACKET, CstpFramingError, CstpPacketReader, encodeCstpPacket, type CstpPacket } from '@/network/sslvpn/CstpFraming';
import type { TunInterface } from '../VpnInterface';
import { randomHex } from '@/network/tls/legacy/LegacyHandshake';
import { dtlsCipherOffer } from './DtlsCipherOffer';
import { OpenConnectDatagrams, type DatagramParameters, type OpenConnectDatagramsHost } from './OpenConnectDatagrams';
import { ClientIdentityLoader, type ClientIdentity } from './ClientIdentity';
import { gnutlsSessionDescription } from './GnutlsSessionDescription';
import { PROGRESS, type OpenConnectSettings } from './OpenConnectOptions';
import type { TunnelAddressing, TunnelScript } from './TunnelScript';

export interface OpenConnectHost {
  readonly tcp: () => TcpStack;
  readonly resolve: (name: string) => Promise<IPAddress | null>;
  readonly trustAnchors: () => readonly X509Certificate[];
  readonly readFile: (path: string) => string | null;
  readonly createInterface: (wanted: string | null, server: string) => TunInterface | null;
  readonly inputEnded: string;
  readonly interfaceRefusal: string;
  readonly tunnelScript: (device: string, tunnel: TunnelAddressing, mtu: number) => TunnelScript;
  readonly after: (milliseconds: number, run: () => void) => () => void;
  readonly nowMs: () => number;
  readonly ask: (prompt: string, hidden: boolean) => Promise<string | null>;
  readonly print: (line: string) => void;
  readonly progress: (level: number, line: string) => void;
  readonly pathMtu: (gateway: IPAddress) => number;
  readonly detach: () => void;
  readonly udpConnect: OpenConnectDatagramsHost['udpConnect'];
}

const DEFAULT_BASE_MTU = 1406;
const LOWEST_BASE_MTU = 1280;
const DATAGRAM_OVERHEAD = 110;
const MASTER_SECRET_BYTES = 48;
const DATAGRAM_ATTEMPT_SECONDS = 60;
const FIRST_RETRY_SECONDS = 10;
const LONGEST_RETRY_SECONDS = 100;
const GROUP_ATTEMPTS = 5;
const REQUEST_ATTEMPTS = 3;
const COOKIE_REFUSED = 2;
const USER_LEAVES = 0xb0;
const BY_SIGNAL = 'Aborted by caller';
const CONNECT_FAILURES: Readonly<Record<string, string>> = { refused: 'Connection refused', timeout: 'Connection timed out', unreachable: 'No route to host' };
const REASONS: Partial<Record<VerificationReason, string>> = {
  unknown: 'signer not found', expired: 'certificate expired', revoked: 'certificate revoked', 'not-yet-valid': 'certificate not yet activated', 'bad-signature': 'signature verification failed',
  'hostname-mismatch': 'certificate does not match hostname', 'not-a-ca': 'signer not a CA certificate', 'weak-digest': 'insecure algorithm', 'weak-key': 'insecure algorithm',
};

interface TunnelOptions {
  readonly headers: readonly (readonly [string, string])[];
  readonly mtu: number;
  readonly dpd: number;
  readonly keepalive: number;
}

type Attempt = 'connected' | 'refused' | 'rejected' | 'failed';

export class OpenConnectClient {
  private http: HttpsClientSession | null = null;
  private gateway: IPAddress | null = null;
  private stream: HttpsByteStream | null = null;
  private device: TunInterface | null = null;
  private script: TunnelScript | null = null;
  private options: TunnelOptions | null = null;
  private datagrams: OpenConnectDatagrams | null = null;
  private readonly dtlsSecret = randomHex(MASTER_SECRET_BYTES).toUpperCase();
  private lastHeardMs = 0;
  private lastSentMs = 0;
  private probedAtMs: number | null = null;
  private stopTimer: (() => void) | null = null;
  private acceptedByUser: string | null = null;
  private groupSettled = false;
  private lastFormWasEmpty = false;
  private password: string | null = null;
  private identity: ClientIdentity | null = null;
  private readonly identityNotes: (readonly [number, string])[] = [];
  private leaving = false;
  private ended = false;
  exitCode = 1;
  private readonly endListeners = new Set<(exitCode: number) => void>();

  constructor(private readonly host: OpenConnectHost, private readonly settings: OpenConnectSettings) {}

  onEnd(listener: (exitCode: number) => void): void { this.endListeners.add(listener); }

  private info(line: string): void { this.host.progress(PROGRESS.info, line); }
  private error(line: string): void { this.host.progress(PROGRESS.error, line); }
  private debug(line: string): void { this.host.progress(PROGRESS.debug, line); }

  private get authority(): string { return `${this.settings.host}${this.settings.port === 443 ? '' : `:${this.settings.port}`}`; }

  async run(): Promise<boolean> {
    const { settings } = this;
    if (settings.cookieOnStdin) settings.cookie = await this.host.ask('', true) ?? '';
    else if (settings.passwordOnStdin) this.password = await this.host.ask('', true);
    if (settings.cookie === null && !await this.obtainCookie()) {
      if (!this.leaving) this.host.print('Failed to complete authentication');
      return false;
    }
    if (!this.printsCookie()) return false;
    const attempt = await this.connectTunnel();
    if (attempt !== 'connected') {
      this.host.print('Creating SSL connection failed');
      this.exitCode = attempt === 'rejected' ? COOKIE_REFUSED : 1;
      this.error(attempt === 'rejected' ? 'Cookie was rejected by server; exiting.' : 'Unknown error; exiting.');
      return false;
    }
    return this.bringUp();
  }

  private printsCookie(): boolean {
    const { cookieMode, cookie, host } = this.settings;
    if (cookieMode === 'connect') return true;
    if (cookieMode === 'details') {
      const fingerprint = this.http?.peerCertificate == null ? '' : this.fingerprintOf(this.http.peerCertificate);
      for (const [name, value] of [['COOKIE', cookie], ['HOST', this.gateway], ['CONNECT_URL', `https://${this.authority}/`], ['FINGERPRINT', fingerprint], ['RESOLVE', `${host}:${this.gateway}`]]) this.host.print(`${name}='${value}'`);
    } else this.host.print(cookie ?? '');
    if (cookieMode === 'print') return true;
    this.exitCode = 0;
    return false;
  }

  private async locate(): Promise<boolean> {
    const { host, resolved } = this.settings;
    const named = resolved !== null && resolved.host === host ? resolved.address : host;
    this.gateway = IPAddress.tryParse(named) ?? await this.host.resolve(named);
    if (this.gateway !== null) return true;
    this.error(`getaddrinfo failed for host '${host}': Name or service not known`);
    return false;
  }

  private async openHttps(): Promise<boolean> {
    if (this.http?.connectionIsOpen === true) return true;
    if (this.gateway === null && !await this.locate()) return this.noConnection();
    const { host, port } = this.settings;
    if (!await this.loadIdentity()) return this.noConnection();
    const session = new HttpsClientSession(this.host.tcp(), this.gateway!.toString(), port, this.tlsConfig());
    if (!session.connect()) {
      if (session.connectFailure === 'tls') { this.info(`Connected to ${this.gateway}:${port}`); this.info(`SSL negotiation with ${host}`); this.error('SSL connection failure: A TLS fatal alert has been received.'); }
      else { this.info(`Failed to connect to ${this.gateway}:${port}: ${CONNECT_FAILURES[session.connectFailure ?? 'timeout'] ?? CONNECT_FAILURES.timeout}`); this.error(`Failed to connect to host ${host}`); }
      return this.noConnection();
    }
    this.info(`Connected to ${this.gateway}:${port}`);
    this.reportIdentity();
    this.info(`SSL negotiation with ${host}`);
    if (!await this.trusts(session)) { session.close(); return this.noConnection(); }
    this.http = session;
    this.info(`Connected to HTTPS on ${host} with ciphersuite ${gnutlsSessionDescription(session.handshake)}`);
    return true;
  }

  private noConnection(): false { this.http = null; return false; }

  private async loadIdentity(): Promise<boolean> {
    const { certificate, key, keyPassphrase, expiryWarningDays } = this.settings;
    if (certificate === null || this.identity !== null) return true;
    this.identity = await new ClientIdentityLoader({
      readFile: this.host.readFile, nowMs: () => this.host.tcp().nowMs(), progress: (level, line) => { this.identityNotes.push([level, line]); },
      askPassphrase: async (prompt) => { this.reportIdentity(); return (await this.question(prompt, true)) || null; },
    }, { certificate, key, passphrase: keyPassphrase, warningDays: expiryWarningDays }).load();
    if (this.identity !== null) return true;
    this.reportIdentity();
    this.error('Loading certificate failed. Aborting.');
    return false;
  }

  private reportIdentity(): void { for (const [level, line] of this.identityNotes.splice(0)) this.host.progress(level, line); }

  private tlsConfig(): HttpsClientConfig {
    const { caFile, trustsSystem, host } = this.settings;
    const { identity } = this;
    const added = caFile === null ? [] : pemToCertChain(this.host.readFile(caFile) ?? '');
    const anchors = [...added, ...(trustsSystem ? this.host.trustAnchors() : [])];
    return {
      verifier: new CertificateVerifier({ trustAnchors: anchors, clock: () => this.host.tcp().nowMs() }), allowUntrustedPeer: true, verifyHostname: false,
      ...(IPAddress.tryParse(host) === null ? { serverName: host } : {}), ...(identity === null ? {} : { clientCert: identity.certificate, clientChain: identity.chain, clientPrivateKey: identity.key }),
    };
  }

  private fingerprintOf(certificate: X509Certificate): string { return `pin-sha256:${bytesToBase64(sha256(encodePublicKeySpki(certificate.publicKey)))}`; }

  private matches(certificate: X509Certificate, typed: string): boolean {
    const spki = encodePublicKeySpki(certificate.publicKey);
    const [, kind, value] = /^(?:(sha1|sha256|pin-sha256):)?(.*)$/.exec(typed)!;
    if (kind === 'pin-sha256') return bytesToBase64(sha256(spki)).startsWith(value) && value.length >= 4;
    return bytesToHex(kind === 'sha256' ? sha256(spki) : sha1(spki)).startsWith(value.toLowerCase()) && value.length >= 4;
  }

  private async trusts(session: HttpsClientSession): Promise<boolean> {
    const certificate = session.peerCertificate;
    if (certificate === null) { this.error('Server presented no certificate'); return false; }
    const { host, fingerprints, interactive } = this.settings;
    const verified = session.handshake?.peerVerified === true;
    const reason = !verified ? REASONS[session.handshake?.peerVerificationReason ?? 'unknown'] ?? 'signer not found'
      : certificateMatchesHostname(certificate, host) ? null : REASONS['hostname-mismatch']!;
    const own = this.fingerprintOf(certificate);
    if (reason === null && fingerprints.length === 0) return true;
    if (reason !== null) this.info(`Server certificate verify failed: ${reason}`);
    if (this.acceptedByUser === own || fingerprints.some(({ fingerprint }) => this.matches(certificate, fingerprint))) return true;
    if (fingerprints.length > 0) {
      this.error(`None of the ${fingerprints.length} fingerprint(s) specified via --servercert match server's certificate: ${own}`);
      return false;
    }
    while (!this.leaving) {
      for (const line of ['', `Certificate from VPN server "${host}" failed verification.`, `Reason: ${reason}`, 'To trust this server in future, perhaps add this to your command line:', `    --servercert ${own}`]) this.host.print(line);
      if (!interactive) return false;
      const answer = (await this.typed("Enter 'yes' to accept, 'no' to abort; anything else to view: ", false) ?? '').trim().toLowerCase();
      if (answer === 'yes') { this.acceptedByUser = own; return true; }
      if (answer === 'no' || answer === '') return false;
      for (const line of [`- subject \`${certificate.subject}', issuer \`${certificate.issuer}', serial 0x${certificate.serialNumber}`, `Server key hash: ${own}`]) this.host.print(line);
    }
    return false;
  }

  private async post(document: string, path: string): Promise<AnyConnectAnswer | null> {
    this.info(`POST https://${this.authority}/${path}`);
    if (!await this.openHttps()) { this.error(`Failed to open HTTPS connection to ${this.settings.host}`); return null; }
    const request = createRequest('POST', `/${path}`);
    for (const [name, value] of [
      ['Host', this.authority], ['User-Agent', this.settings.userAgent], ['X-Transcend-Version', '1'], ['X-Aggregate-Auth', '1'], ['X-AnyConnect-Platform', this.settings.platform],
      ['X-Support-HTTP-Auth', 'true'], ['Content-Type', 'application/xml; charset=utf-8'], ['Content-Length', String(document.length)],
    ]) request.headers.set(name, value);
    request.body = binaryStringToBytes(document);
    const outcome = await this.http!.sendAsync(request);
    if (!outcome.ok || outcome.response === undefined) { this.error('Error reading HTTP response: Broken pipe'); return null; }
    return this.understand(outcome.response);
  }

  private understand(response: HttpMessage): AnyConnectAnswer | null {
    const line = `Got HTTP response: HTTP/1.1 ${response.statusCode} ${response.reasonPhrase}`;
    if (response.statusCode === 200) this.debug(line); else this.info(line);
    for (const [name, value] of response.headers.entries()) this.debug(`${name}: ${name.toLowerCase() === 'set-cookie' ? value.replace(/^(webvpn=)[^;]+/, '$1<elided>') : value}`);
    if (response.statusCode !== 200) { this.error(`Unexpected ${response.statusCode} result from server`); return null; }
    const body = bytesToBinaryString(response.body ?? new Uint8Array(0));
    this.debug(`HTTP body length:  (${body.length})`);
    const answer = readAnyConnectAnswer(body);
    if (answer.authId === undefined && !answer.wantsCertificate) { this.error('XML response has no "auth" node'); return null; }
    const cookie = new RegExp(`^${ANYCONNECT_COOKIE}=([^;]+)`).exec(response.headers.get('Set-Cookie') ?? '')?.[1] ?? answer.sessionToken;
    if (answer.authId === 'success' && cookie !== undefined) this.settings.cookie = cookie;
    return answer;
  }

  private document(type: string, body: string): string {
    const { version, platform } = this.settings;
    return `<?xml version="1.0" encoding="UTF-8"?>\n<config-auth client="vpn" type="${type}"><version who="vpn">${xmlEscaped(version)}</version><device-id>${platform}</device-id>${body}</config-auth>\n`;
  }

  private start(group: string | null, certificateFailed: boolean): Promise<AnyConnectAnswer | null> {
    const url = `https://${this.authority}${this.settings.path === '' ? '' : `/${this.settings.path}`}`;
    return this.post(this.document('init', `<group-access>${xmlEscaped(url)}</group-access>${certificateFailed ? '<client-cert-fail/>' : ''}${group === null ? '' : `<group-select>${xmlEscaped(group)}</group-select>`}`), this.settings.path);
  }

  private async begin(group: string | null): Promise<AnyConnectAnswer | null> {
    let sent = this.identity === null && this.settings.certificate === null;
    let failed = false;
    for (let tries = 0; tries < REQUEST_ATTEMPTS; tries++) {
      const answer = await this.start(group, failed);
      if (!sent) { this.http?.close(); this.http = null; }
      if (answer?.wantsCertificate !== true) return answer;
      failed = sent;
      if (!sent) sent = true;
      else if (this.settings.certificate !== null) this.error('Server requested SSL client certificate after one was provided');
      else this.info('Server requested SSL client certificate; none was configured');
    }
    return null;
  }

  private async obtainCookie(): Promise<boolean> {
    let group = this.settings.authGroup;
    for (let attempts = GROUP_ATTEMPTS; attempts > 0 && !this.leaving; attempts--) {
      let answer = await this.begin(group);
      if (answer === null) return false;
      this.info('XML POST enabled');
      while (answer !== null && !this.leaving) {
        if (answer.authId === 'success') return this.settings.cookie !== null;
        const filled = await this.fill(answer);
        if (filled === null) return false;
        if ('group' in filled) { group = filled.group; break; }
        answer = await this.post(filled.document, this.settings.path);
      }
      if (answer === null) return false;
    }
    return false;
  }

  private async fill(answer: AnyConnectAnswer): Promise<{ readonly document: string } | { readonly group: string } | null> {
    const { form } = answer;
    const loud = this.settings.verbosity > PROGRESS.error;
    if (!this.settings.asksPassword) { this.error("Asked for password but '--no-passwd' set"); return null; }
    if (answer.banner !== undefined && loud) this.host.print(answer.banner);
    if (answer.error !== undefined) this.host.print(answer.error);
    if (answer.message !== undefined && loud) this.host.print(answer.message);
    if (form === undefined) return null;
    const chosen = form.select === undefined ? null : await this.chooseGroup(form.select);
    if (form.select !== undefined && chosen === null) return null;
    if (chosen !== null && !this.groupSettled) { this.groupSettled = true; return { group: chosen }; }
    const values: string[] = [];
    for (const { type, name, label, value } of form.fields) {
      const typed = type === 'hidden' ? value ?? '' : await this.valueOf(answer.authId ?? '', name, label, type === 'password');
      if (typed === null) return null;
      values.push(`<${name}>${xmlEscaped(typed)}</${name}>`);
    }
    const empty = values.length === 0;
    if (this.lastFormWasEmpty && empty) return null;
    this.lastFormWasEmpty = empty;
    return { document: this.document('auth-reply', `${answer.opaque ?? ''}<auth>${values.join('')}</auth>${chosen === null ? '' : `<group-select>${xmlEscaped(chosen)}</group-select>`}`) };
  }

  private async valueOf(form: string, name: string, label: string, hidden: boolean): Promise<string | null> {
    const { user, formEntries } = this.settings;
    if (!hidden && user !== null && /^(user|uname)/i.test(name)) return user;
    if (hidden && this.password !== null) { const { password } = this; this.password = null; return password; }
    const entry = formEntries.find((each) => each.form === form && each.option === name);
    return entry?.value ?? this.question(label, hidden);
  }

  private async typed(prompt: string, hidden: boolean): Promise<string | null> {
    const answer = await this.host.ask(prompt, hidden);
    if (answer === null) { this.host.print(this.host.inputEnded); this.leaving = true; }
    return answer;
  }

  private async question(label: string, hidden: boolean): Promise<string | null> {
    if (this.settings.interactive) return this.typed(label, hidden);
    this.host.print(`${label}***`);
    this.error('User input required in non-interactive mode');
    return null;
  }

  private async chooseGroup({ label, choices }: AuthFormSelect): Promise<string | null> {
    for (;;) {
      const typed = this.settings.authGroup ?? (choices.length === 1 ? choices[0].label : await this.question(`${label} [${choices.map((choice) => choice.label).join('|')}]:`, false));
      if (typed === null || typed === '') return null;
      if (this.settings.authGroup === null && choices.length === 1) this.host.print(`${label} [${choices[0].label}]:${choices[0].label}`);
      this.settings.authGroup = typed;
      const named = choices.filter((choice) => choice.label.toLowerCase().startsWith(typed.toLowerCase()));
      const exact = named.find((choice) => choice.label.length === typed.length);
      if (exact !== undefined || named.length === 1) return (exact ?? named[0]).value;
      this.error(named.length > 1 ? `Auth choice "${typed}" matches multiple options` : `Auth choice "${typed}" not available`);
      this.settings.authGroup = null;
      if (!this.settings.interactive) return null;
    }
  }

  private async connectTunnel(): Promise<Attempt> {
    if (!await this.openHttps()) return 'failed';
    const { settings } = this;
    const baseMtu = Math.max(LOWEST_BASE_MTU, settings.baseMtu || this.host.pathMtu(this.gateway!) || DEFAULT_BASE_MTU);
    const request = createRequest('CONNECT', ANYCONNECT_TUNNEL_PATH);
    for (const [name, value] of [
      ['Host', this.authority], ['User-Agent', settings.userAgent], ['Cookie', `${ANYCONNECT_COOKIE}=${settings.cookie}`], ['X-CSTP-Version', '1'], ['X-CSTP-Hostname', settings.localHostname],
      ['X-CSTP-Base-MTU', String(baseMtu)], ['X-CSTP-MTU', String(settings.mtu || baseMtu - DATAGRAM_OVERHEAD)], ['X-CSTP-Address-Type', settings.ipv6 ? 'IPv6,IPv4' : 'IPv4'],
      ...(settings.ipv6 ? [['X-CSTP-Full-IPv6-Capability', 'true']] : []),
      ...this.datagramHeaders(),
    ]) request.headers.append(name, value);
    const reader = new CstpPacketReader();
    let head = '';
    let attempt: Attempt | null = null;
    const held: Uint8Array[] = [];
    let settle: (() => void) | null = null;
    const stream = this.http!.takeOver(request, (bytes) => {
      if (attempt === 'connected') { this.receive(reader, bytes, held); return; }
      head += bytesToBinaryString(bytes);
      const end = head.indexOf('\r\n\r\n');
      if (end < 0) return;
      attempt = this.readTunnelAnswer(head.slice(0, end).split('\r\n'));
      if (attempt === 'connected' && head.length > end + 4) held.push(binaryStringToBytes(head.slice(end + 4)));
      settle?.();
    });
    this.http = null;
    if (stream === null) return 'failed';
    this.stream = stream;
    if (attempt === null) await new Promise<void>((resolve) => { settle = resolve; stream.onClose(resolve); });
    if (attempt !== 'connected') { stream.close(); this.stream = null; return attempt ?? 'failed'; }
    stream.onClose(() => { if (this.stream === stream) void this.reconnect(); });
    this.reader = reader;
    this.held = held;
    return 'connected';
  }

  private datagramHeaders(): readonly (readonly [string, string])[] {
    const { datagrams, dtlsCiphers, dtls12Ciphers } = this.settings;
    if (!datagrams || this.datagrams?.state === 'disabled') return [];
    const own = dtlsCiphers !== null || dtls12Ciphers !== null;
    const usual = dtlsCipherOffer();
    const legacy = own ? dtlsCiphers : usual.legacy;
    const cisco12 = own ? dtls12Ciphers : usual.cisco12;
    return [['X-DTLS-Master-Secret', this.dtlsSecret], ...(legacy === null ? [] : [['X-DTLS-CipherSuite', legacy] as const]), ...(cisco12 === null ? [] : [['X-DTLS12-CipherSuite', cisco12] as const])];
  }

  private datagramParameters(): DatagramParameters {
    const { dtlsLocalPort, forcedDpd } = this.settings;
    return {
      gateway: this.gateway!, localPort: dtlsLocalPort || undefined, master: this.dtlsSecret, mtu: this.options!.mtu, forcedDpd, attemptSeconds: DATAGRAM_ATTEMPT_SECONDS,
      headers: this.options!.headers.filter(([name]) => name.startsWith('X-DTLS')),
    };
  }

  private openDatagrams(): void {
    if (!this.settings.datagrams) return;
    this.datagrams = new OpenConnectDatagrams({
      udpConnect: this.host.udpConnect, after: this.host.after, nowMs: this.host.nowMs, progress: this.host.progress, handle: (packet) => { this.arrived(packet.payload); },
      mtuFound: (mtu) => { this.options = { ...this.options!, mtu }; },
    }, this.datagramParameters());
    if (!this.datagrams.setUp()) this.host.print('Set up UDP failed; using SSL instead');
  }

  private reader: CstpPacketReader | null = null;
  private held: Uint8Array[] = [];

  private readTunnelAnswer([status, ...lines]: readonly string[]): Attempt {
    const headers = lines.map((line): readonly [string, string] => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()]);
    const valueOf = (name: string): string | undefined => headers.find(([each]) => each.toLowerCase() === name.toLowerCase())?.[1];
    if (!status.startsWith('HTTP/1.1 200 ')) {
      if (status.startsWith('HTTP/1.1 503 ')) this.error(`VPN service unavailable; reason: ${valueOf('X-Reason') ?? '<unknown>'}`);
      else this.error(`Got inappropriate HTTP CONNECT response: ${status}`);
      return status.startsWith('HTTP/1.1 401 ') ? 'rejected' : 'refused';
    }
    this.info(`Got CONNECT response: ${status}`);
    for (const [name, value] of headers) if (/^X-(CSTP|DTLS|DTLS12)-/.test(name)) this.debug(`${name}: ${value}`);
    const mtu = Math.max(Number(valueOf('X-CSTP-MTU') ?? 0), Number(valueOf('X-DTLS-MTU') ?? 0));
    if (mtu === 0) { this.error('No MTU received. Aborting'); return 'refused'; }
    const dpd = this.settings.forcedDpd || Number(valueOf('X-CSTP-DPD') ?? 0);
    const keepalive = Number(valueOf('X-CSTP-Keepalive') ?? 0);
    this.options = { headers, mtu, dpd, keepalive };
    this.info(`CSTP connected. DPD ${dpd}, Keepalive ${keepalive}`);
    return 'connected';
  }

  private all(name: string): readonly string[] { return this.options!.headers.filter(([each]) => each === name).map(([, value]) => value); }

  private nameServers(): readonly string[] { return this.options!.headers.filter(([name]) => name === 'X-CSTP-DNS' || name === 'X-CSTP-DNS-IP6').map(([, value]) => value).slice(0, 3); }

  private ofFamily4(name: string): readonly string[] { return this.all(name).filter((value) => !value.includes(':')); }

  private ofFamily6(name: string): readonly string[] { return [...this.all(name), ...this.all(`${name}-IP6`)].filter((value) => value.includes(':')); }

  private arrived(payload: Uint8Array): void {
    const packet = decodeIpPacket(payload);
    if (packet.type === 'ipv6') this.device?.receive6(packet); else this.device?.receive(packet);
  }

  private bringUp(): boolean {
    this.openDatagrams();
    const addresses = this.all('X-CSTP-Address');
    const address = addresses.find((each) => !each.includes(':')) ?? null;
    const ipv6 = !this.settings.ipv6 ? null : this.all('X-CSTP-Address-IP6')[0] ?? addresses.find((each) => each.includes(':')) ?? null;
    const device = this.host.createInterface(this.settings.interfaceName, this.settings.host);
    if (device === null) {
      this.error(this.host.interfaceRefusal);
      this.error('Set up tun device failed; exiting');
      const { stream } = this;
      this.stream = null;
      this.datagrams?.close();
      stream?.close();
      return false;
    }
    this.device = device;
    const banner = this.all('X-CSTP-Banner')[0];
    this.script = this.host.tunnelScript(device.name, {
      gateway: this.gateway!, address, netmask: this.all('X-CSTP-Netmask')[0] ?? null, winsServers: this.all('X-CSTP-NBNS').slice(0, 3), ipv6Address: ipv6, nameServers: this.nameServers(), domain: this.all('X-CSTP-Default-Domain')[0] ?? null,
      includes: this.ofFamily4('X-CSTP-Split-Include'), excludes: this.ofFamily4('X-CSTP-Split-Exclude'), banner: banner === undefined ? null : decodeURIComponent(banner),
      ipv6: ipv6 === null ? null : { includes: this.ofFamily6('X-CSTP-Split-Include'), excludes: this.ofFamily6('X-CSTP-Split-Exclude') },
    }, this.options!.mtu);
    this.script.protectGateway();
    if (address === null) device.raise(this.options!.mtu); else device.configure(new IPAddress(address), new IPAddress(address), this.options!.mtu);
    device.onTransmit((packet) => this.transmit(packet));
    if (ipv6 !== null) {
      const [host, length = '128'] = ipv6.split('/');
      device.onTransmit6((packet) => { this.transmit(packet); });
      device.configure6(new IPv6Address(host), Number(length));
    }
    this.script.connect();
    this.info(`Configured as ${[address, ipv6].filter((each) => each !== null).join(' + ')}, with SSL connected and DTLS ${this.datagrams?.state ?? 'disabled'}`);
    this.follow();
    for (const bytes of this.held.splice(0)) this.receive(this.reader!, bytes, []);
    this.host.detach();
    return true;
  }

  private follow(): void {
    this.lastHeardMs = this.lastSentMs = this.host.nowMs();
    this.probedAtMs = null;
    this.armTimer();
  }

  private armTimer(): void {
    this.stopTimer?.();
    this.stopTimer = null;
    const { dpd, keepalive } = this.options!;
    const due = [
      ...(dpd > 0 ? [this.probedAtMs === null ? this.lastHeardMs + dpd * 1000 : this.lastHeardMs + dpd * 2000] : []), ...(keepalive > 0 ? [this.lastSentMs + keepalive * 1000] : []),
    ];
    if (due.length === 0 || this.ended) return;
    this.stopTimer = this.host.after(Math.max(0, Math.min(...due) - this.host.nowMs()), () => this.tick());
  }

  private tick(): void {
    if (this.stream === null || this.ended) return;
    const now = this.host.nowMs();
    const { dpd, keepalive } = this.options!;
    if (dpd > 0 && now >= this.lastHeardMs + dpd * 2000) {
      this.error('CSTP Dead Peer Detection detected dead peer!');
      const { stream } = this;
      this.stream = null;
      stream.close();
      void this.reconnect();
      return;
    }
    if (dpd > 0 && this.probedAtMs === null && now >= this.lastHeardMs + dpd * 1000) {
      this.debug('Send CSTP DPD');
      this.probedAtMs = now;
      this.write(encodeCstpPacket(CSTP_PACKET.dpdRequest));
    } else if (keepalive > 0 && now >= this.lastSentMs + keepalive * 1000) {
      this.debug('Send CSTP Keepalive');
      this.write(encodeCstpPacket(CSTP_PACKET.keepalive));
    }
    this.armTimer();
  }

  private write(bytes: Uint8Array): void {
    this.lastSentMs = this.host.nowMs();
    this.stream?.write(bytes);
  }

  private transmit(packet: IpPacket): boolean {
    if (this.datagrams?.isEstablished === true) { this.datagrams.write(Uint8Array.from([CSTP_PACKET.data, ...encodePacket(packet)])); return true; }
    if (this.stream === null) return false;
    this.write(encodeCstpPacket(CSTP_PACKET.data, encodePacket(packet)));
    return true;
  }

  private receive(reader: CstpPacketReader, bytes: Uint8Array, held: Uint8Array[]): void {
    if (this.device === null) { held.push(bytes); return; }
    try { for (const packet of reader.push(bytes)) this.handle(packet); } catch (failure) {
      if (!(failure instanceof CstpFramingError)) throw failure;
      this.error(`Unknown packet ${failure.message}`);
      this.finish('Unknown packet received; exiting', 1);
    }
  }

  private handle({ type, payload }: CstpPacket): void {
    this.lastHeardMs = this.host.nowMs();
    this.probedAtMs = null;
    switch (type) {
      case CSTP_PACKET.data: this.arrived(payload); break;
      case CSTP_PACKET.dpdRequest: this.debug('Got CSTP DPD request'); this.write(encodeCstpPacket(CSTP_PACKET.dpdResponse)); break;
      case CSTP_PACKET.dpdResponse: this.debug('Got CSTP DPD response'); break;
      case CSTP_PACKET.keepalive: this.debug('Got CSTP Keepalive'); break;
      case CSTP_PACKET.disconnect:
        this.error(`Received server disconnect: ${(payload[0] ?? 0).toString(16).padStart(2, '0')} '${bytesToBinaryString(payload.slice(1))}'`);
        this.finish('Session terminated by server; exiting.', 1);
        break;
      case CSTP_PACKET.terminate: this.error('received server terminate packet'); this.finish('Session terminated by server; exiting.', 1); break;
      default: this.finish('Unknown packet received; exiting', 1);
    }
  }

  private async reconnect(): Promise<void> {
    this.stream = null;
    this.stopTimer?.();
    let remaining = this.settings.reconnectSeconds;
    for (let pause = FIRST_RETRY_SECONDS; !this.ended; pause = Math.min(pause + FIRST_RETRY_SECONDS, LONGEST_RETRY_SECONDS)) {
      const attempt = await this.connectTunnel();
      if (this.ended) { this.stream?.close(); return; }
      if (attempt === 'connected') {
        for (const bytes of this.held.splice(0)) this.receive(this.reader!, bytes, []);
        this.datagrams?.renew(this.datagramParameters());
        this.follow();
        return;
      }
      if (attempt === 'rejected') { this.error('Cookie is no longer valid, ending session'); this.finishReconnect('Cookie was rejected by server; exiting.', COOKIE_REFUSED); return; }
      if (remaining <= 0) { this.finishReconnect('CSTP reconnect failed; exiting', 1); return; }
      this.info(`sleep ${pause}s, remaining timeout ${remaining}s`);
      await new Promise<void>((resolve) => { this.host.after(pause * 1000, resolve); });
      remaining -= pause;
    }
  }

  private finishReconnect(line: string, code: number): void {
    this.error('Reconnect failed');
    this.finish(line, code);
  }

  stop(): void {
    this.leaving = true;
    if (this.device === null) { this.finish(null, 1); return; }
    this.info(`Send BYE packet: ${BY_SIGNAL}`);
    this.write(encodeCstpPacket(CSTP_PACKET.disconnect, Uint8Array.from([USER_LEAVES, ...binaryStringToBytes(BY_SIGNAL)])));
    this.finish('User cancelled (SIGINT/SIGTERM); exiting.', 0, PROGRESS.info);
  }

  private finish(line: string | null, code: number, level: number = PROGRESS.error): void {
    if (this.ended) return;
    this.ended = true;
    this.exitCode = code;
    this.stopTimer?.();
    this.datagrams?.close();
    this.script?.disconnect();
    this.device?.remove();
    const { stream } = this;
    this.stream = null;
    stream?.close();
    if (line !== null) this.host.progress(level, line);
    for (const listener of this.endListeners) listener(code);
  }
}

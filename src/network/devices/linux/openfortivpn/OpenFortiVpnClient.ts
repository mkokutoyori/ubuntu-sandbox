import { IPAddress } from '@/network/core/types';
import type { TcpStack } from '@/network/tcp/TcpStack';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { CertificateVerifier, certificateMatchesHostname } from '@/network/pki/CertificateVerifier';
import { encodeCertificate } from '@/network/pki/der/X509Der';
import { pemToCertChain, pemToEncryptedPrivateKey, pemToPrivateKey } from '@/network/pki/pem';
import { HttpsClientSession, type HttpsClientConfig } from '@/network/http/https/HttpsClientSession';
import type { HttpsByteStream } from '@/network/http/https/HttpsServerSession';
import { createRequest, type HttpMessage, type HttpMethod } from '@/network/http/semantics/types';
import { FortinetFrameReader, encodeFortinetFrame } from '@/network/sslvpn/FortinetPppFraming';
import { PPP_CODE, PPP_PROTOCOL } from '@/network/ppp/PppPackets';
import { bytesToBinaryString, binaryStringToBytes, bytesToHex } from '@/crypto/encoding';
import { sha256 } from '@/crypto/hash';
import { strongswanDn } from '../ipsec/StrongswanCredentials';
import type { MinimumTls, VpnConfig } from './OpenFortiVpnConfig';
import type { OpenFortiVpnLog } from './OpenFortiVpnLog';
import { PPPD_EXIT_MESSAGES } from './OpenFortiVpnTexts';
import { PPPD_EXIT, PPPD_MRU, PPPD_REMOTE_ADDRESS, PppdProcess, type PppdHost } from './PppdProcess';
import { VpnResolvConf, type TextFile } from './VpnResolvConf';
import { VpnRoutes, type RouteControl, type SplitRoute } from './VpnRoutes';

export interface VpnClientHost {
  readonly tcp: () => TcpStack;
  readonly resolve: (name: string) => Promise<IPAddress | null>;
  readonly trustAnchors: () => readonly X509Certificate[];
  readonly readFile: (path: string) => string | null;
  readonly routes: RouteControl;
  readonly resolvConf: TextFile;
  readonly pppd: Omit<PppdHost, 'write' | 'remoteAddress'>;
  readonly wait: (seconds: number) => Promise<void>;
  readonly askSecret: (prompt: string) => Promise<string>;
}

type HttpFailure = 'ssl' | 'permission' | 'no-cookie' | 'status' | 'refused';
type HttpAnswer = { readonly ok: true; readonly response: HttpMessage; readonly body: string } | { readonly ok: false; readonly why: HttpFailure };

const HTTP_FAILURE_TEXT: Readonly<Record<HttpFailure, { readonly text: string; readonly code: number }>> = {
  ssl: { text: 'SSL error', code: -4 }, permission: { text: 'Permission denied', code: -6 },
  'no-cookie': { text: 'No cookie given', code: -7 }, status: { text: 'HTTP status code', code: 403 }, refused: { text: 'Invalid input', code: -1 },
};
const DENIED_MARKERS = ['<!--sslvpnerrmsgkey=sslvpn_login_permission_denied-->', 'permission_denied denied'];
const CONNECT_FAILURES: Readonly<Record<string, string>> = { refused: 'Connection refused', timeout: 'Connection timed out', unreachable: 'Network is unreachable' };
const TLS_VERSIONS: readonly MinimumTls[] = ['1.0', '1.1', '1.2', '1.3'];

const encoded = (text: string): string => encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const attributeOf = (element: string, name: string): string | null => new RegExp(`\\s${name}=["']([^"']*)["']`).exec(element)?.[1] ?? null;

interface TunnelSettings {
  readonly nameServers: readonly string[];
  readonly suffix: string | null;
  readonly splits: readonly SplitRoute[];
}

export class OpenFortiVpnClient {
  private http: HttpsClientSession | null = null;
  private gateway: IPAddress | null = null;
  private cookie = '';
  private settings: TunnelSettings = { nameServers: [], suffix: null, splits: [] };
  private stream: HttpsByteStream | null = null;
  private pppd: PppdProcess | null = null;
  private routes: VpnRoutes | null = null;
  private readonly resolvConf: VpnResolvConf;
  private isUp = false;
  private stopping = false;
  private readonly endListeners = new Set<(exitCode: number) => void>();

  constructor(private readonly host: VpnClientHost, private readonly config: VpnConfig, private readonly log: OpenFortiVpnLog) {
    this.resolvConf = new VpnResolvConf(host.resolvConf, log);
  }

  onEnd(listener: (exitCode: number) => void): void { this.endListeners.add(listener); }

  async run(): Promise<boolean> {
    if (await this.establish()) return true;
    this.closeConnection();
    return false;
  }

  stop(signalled: boolean): void {
    if (this.stopping || this.pppd === null) return;
    this.stopping = true;
    this.log.info('Cancelling threads...');
    this.log.info('Cleanup, joining threads...');
    if (this.isUp) this.interfaceDown();
    const status = this.pppd.hangUp();
    this.reportPppdExit(status, signalled);
    this.log.info('Terminated pppd.');
    this.stream?.close();
    this.closeConnection();
    for (const listener of this.endListeners) listener(signalled || status === PPPD_EXIT.success ? 0 : 1);
  }

  private async establish(): Promise<boolean> {
    this.log.debug('Resolving gateway host ip');
    this.gateway = IPAddress.tryParse(this.config.host) ?? await this.host.resolve(this.config.host);
    if (this.gateway === null) {
      this.log.error('getaddrinfo: Name or service not known');
      return false;
    }
    this.log.debug('Establishing ssl connection');
    if (!this.connect()) return false;
    this.log.info('Connected to gateway.');

    const refusal = await this.logIn();
    if (refusal !== null) {
      this.log.error('Could not authenticate to gateway. Please check the password, client certificate, etc.');
      this.log.debug(`${HTTP_FAILURE_TEXT[refusal].text} (${HTTP_FAILURE_TEXT[refusal].code})`);
      return false;
    }
    this.log.info('Authenticated.');
    this.log.debug(`Cookie: ${this.cookie}`);

    for (const page of ['/remote/index', '/remote/fortisslvpn']) {
      const answer = await this.request('GET', page);
      if (answer.ok === false) {
        this.log.error(`VPN allocation request failed (${HTTP_FAILURE_TEXT[answer.why].text}).`);
        return false;
      }
    }
    this.log.info('Remote gateway has allocated a VPN.');
    if (!this.connect()) return false;

    this.log.debug('Retrieving configuration');
    const configuration = await this.request('GET', '/remote/fortisslvpn_xml');
    if (configuration.ok === false || configuration.response.statusCode !== 200) {
      this.log.error(`Could not get VPN configuration (${configuration.ok === false ? HTTP_FAILURE_TEXT[configuration.why].text : HTTP_FAILURE_TEXT.status.text}).`);
      return false;
    }
    this.settings = this.readConfiguration(configuration.body);
    return this.openTunnel();
  }

  private connect(): boolean {
    this.http?.close();
    const session = new HttpsClientSession(this.host.tcp(), this.gateway!.toString(), this.config.port, this.tlsConfig());
    if (!session.connect()) {
      const failure = session.connectFailure;
      if (failure === 'tls') {
        this.log.error('SSL_connect: error:0A000086:SSL routines::certificate verify failed\nYou might want to try --insecure-ssl or specify a different --cipher-list');
      } else {
        this.log.error(`connect: ${CONNECT_FAILURES[failure ?? 'timeout'] ?? CONNECT_FAILURES.timeout}`);
      }
      return false;
    }
    this.http = session;
    if (this.verifyGateway(session)) return true;
    session.close();
    return false;
  }

  private tlsConfig(): HttpsClientConfig {
    const { caFile, host, cipherList, securityLevelOne, minimumTls, insecureSsl } = this.config;
    const anchors = caFile === null ? this.host.trustAnchors() : pemToCertChain(this.host.readFile(caFile) ?? '');
    const lowest = TLS_VERSIONS.indexOf(insecureSsl ? '1.0' : minimumTls);
    return {
      verifier: new CertificateVerifier({ trustAnchors: anchors, clock: () => this.host.tcp().nowMs() }),
      allowUntrustedPeer: true, verifyHostname: false,
      versions: TLS_VERSIONS.slice(lowest).reverse(),
      ...(IPAddress.tryParse(host) === null ? { serverName: host } : {}),
      ...(cipherList === null ? {} : { cipherList }),
      ...(securityLevelOne ? { securityLevel: 1 } : {}),
      ...this.clientCredential(),
    };
  }

  private clientCredential(): Partial<HttpsClientConfig> {
    const { userCertificate, userKey, pemPassphrase } = this.config;
    if (userCertificate === null) return {};
    const [certificate, ...chain] = pemToCertChain(this.host.readFile(userCertificate) ?? '');
    const keyText = this.host.readFile(userKey ?? userCertificate) ?? '';
    const key = pemPassphrase === null ? pemToPrivateKey(keyText) : pemToEncryptedPrivateKey(keyText, pemPassphrase);
    return certificate === undefined || key === null ? {} : { clientCert: certificate, clientChain: chain, clientPrivateKey: key };
  }

  private verifyGateway(session: HttpsClientSession): boolean {
    const certificate = session.peerCertificate;
    if (certificate === null) {
      this.log.error('Unable to get gateway certificate.');
      return false;
    }
    if (session.handshake?.peerVerified === true && certificateMatchesHostname(certificate, this.config.host)) {
      this.log.debug('Gateway certificate validation succeeded.');
      return true;
    }
    this.log.debug('Gateway certificate validation failed.');
    const digest = bytesToHex(sha256(encodeCertificate(certificate)));
    if (this.config.trustedCertificates.includes(digest)) {
      this.log.debug('Gateway certificate digest found in white list.');
      return true;
    }
    const nameLines = (name: string): readonly string[] => strongswanDn(name).split(', ').map((part) => `        ${part}`);
    for (const line of [
      'Gateway certificate validation failed, and the certificate digest is not in the local whitelist. If you trust it, rerun with:',
      `    --trusted-cert ${digest}`,
      'or add this line to your configuration file:',
      `    trusted-cert = ${digest}`,
      'Gateway certificate:',
      '    subject:', ...nameLines(certificate.subject),
      '    issuer:', ...nameLines(certificate.issuer),
      '    sha256 digest:', `        ${digest}`,
    ]) this.log.error(line);
    return false;
  }

  private async request(method: HttpMethod, path: string, data = ''): Promise<HttpAnswer> {
    const request = createRequest(method, path);
    const headers: readonly (readonly [string, string])[] = [
      ['Host', `${this.config.host}:${this.config.port}`], ['User-Agent', this.config.userAgent], ['Accept', '*/*'],
      ['Pragma', 'no-cache'], ['Cache-Control', 'no-store, no-cache, must-revalidate'],
      ['If-Modified-Since', 'Sat, 1 Jan 2000 00:00:00 GMT'], ['Content-Type', 'application/x-www-form-urlencoded'],
      ['Cookie', this.cookie], ['Content-Length', String(data.length)],
    ];
    for (const [name, value] of headers) request.headers.set(name, value);
    request.body = binaryStringToBytes(data);
    const outcome = await this.http!.sendAsync(request);
    if (!outcome.ok || outcome.response === undefined) return { ok: false, why: 'ssl' };
    const body = bytesToBinaryString(outcome.response.body ?? new Uint8Array(0));
    if (DENIED_MARKERS.some((marker) => body.includes(marker))) return { ok: false, why: 'permission' };
    return { ok: true, response: outcome.response, body };
  }

  private async logIn(): Promise<HttpFailure | null> {
    const { username, realm } = this.config;
    const password = this.config.password ?? '';
    const answer = username === '' && password === ''
      ? await this.request('GET', '/remote/login', 'cert=&nup=1')
      : await this.request('POST', '/remote/logincheck', password === ''
        ? `username=${encoded(username)}&realm=${encoded(realm)}&ajax=1&redir=%2Fremote%2Findex&just_logged_in=1`
        : `username=${encoded(username)}&credential=${encoded(password)}&realm=${encoded(realm)}&ajax=1`);
    if (answer.ok === false) return answer.why;
    if (answer.response.statusCode !== 200) return 'status';
    if (this.keepCookie(answer.response)) return null;
    const token = this.responseValue(answer.body, 'tokeninfo');
    return token === null ? 'no-cookie' : this.sendToken(answer.body, token);
  }

  private async sendToken(challenge: string, token: string): Promise<HttpFailure | null> {
    const pushed = this.config.otp === '' && token.startsWith('ftm_push') && !this.config.noFtmPush;
    const code = pushed ? '' : this.config.otp || await this.host.askSecret('Two-factor authentication token: ');
    if (!pushed && code === '') {
      this.log.error('No token specified');
      return 'refused';
    }
    if (this.config.otpDelay > 0) {
      this.log.info(`Delaying OTP by ${this.config.otpDelay} seconds...`);
      await this.host.wait(this.config.otpDelay);
    }
    const echoed = ['reqid', 'polid', 'grp', 'portal', 'peer'].map((name) => `${name}=${this.responseValue(challenge, name) ?? ''}`).join('&');
    const answer = await this.request('POST', '/remote/logincheck',
      `username=${encoded(this.config.username)}&realm=${encoded(this.config.realm)}&${echoed}&`
      + (pushed ? 'ftmpush=1' : `code=${encoded(code)}&code2=&magic=${this.responseValue(challenge, 'magic') ?? ''}`));
    if (answer.ok === false) return answer.why;
    if (answer.response.statusCode !== 200) return 'status';
    return this.keepCookie(answer.response) ? null : 'no-cookie';
  }

  private responseValue(body: string, name: string): string | null {
    return new RegExp(`(?:^|[,&])${name}=([^,&\\r\\n]*)`).exec(body)?.[1] ?? null;
  }

  private keepCookie(response: HttpMessage): boolean {
    const cookie = /^SVPNCOOKIE=[^;]+/.exec(response.headers.get('Set-Cookie') ?? '')?.[0];
    if (cookie === undefined) return false;
    this.cookie = cookie;
    return true;
  }

  private readConfiguration(document: string): TunnelSettings {
    const servers = [...document.matchAll(/<dns\b[^>]*>/g)].map(([element]) => element);
    const suffix = servers.map((element) => attributeOf(element, 'domain')).find((domain) => domain !== null) ?? null;
    if (suffix !== null) this.log.debug(`found dns suffix ${suffix} in xml config`);
    const nameServers = servers.flatMap((element) => attributeOf(element, 'ip') ?? []);
    for (const server of nameServers) this.log.debug(`found dns server ${server} in xml config`);
    const splits = [...document.slice(Math.max(0, document.indexOf('<split-tunnel-info'))).matchAll(/<addr\b[^>]*>/g)].flatMap(([element]) => {
      const network = attributeOf(element, 'ip');
      const mask = attributeOf(element, 'mask');
      if (network === null) this.log.warn('No ip address for a route');
      else if (mask === null) this.log.warn('No mask for a route');
      return network === null || mask === null ? [] : [{ network, mask }];
    });
    if (!document.includes('<assigned-addr')) this.log.warn('No gateway address, using interface for routing');
    return { nameServers: nameServers.slice(0, 2), suffix, splits };
  }

  private openTunnel(): boolean {
    this.log.debug('Establishing the tunnel');
    const { pppdInterface, usePeerDns } = this.config;
    const pppd = new PppdProcess(
      { ...this.host.pppd, write: (line) => this.log.raw(line), remoteAddress: new IPAddress(PPPD_REMOTE_ADDRESS) },
      { arguments: this.pppdArguments(), interfaceName: pppdInterface, asksPeerDns: usePeerDns },
      (frame) => this.sendFrame(frame),
      { up: () => this.interfaceUp(), peerClosed: () => this.stop(false) },
    );
    this.pppd = pppd;
    this.log.debug('Switch to tunneling mode');
    const request = createRequest('GET', '/remote/sslvpn-tunnel');
    request.headers.set('Host', 'sslvpn');
    request.headers.set('Cookie', this.cookie);
    const reader = new FortinetFrameReader();
    this.stream = this.http!.takeOver(request, (bytes) => this.receive(reader, bytes));
    if (this.stream === null) {
      this.log.error('Could not start tunnel (SSL error).');
      this.stop(false);
      return false;
    }
    this.log.debug('Starting IO through the tunnel');
    this.stream.onClose(() => this.stop(false));
    for (const frame of this.heldFrames.splice(0)) this.sendFrame(frame);
    if (!this.stopping) pppd.start();
    return !this.stopping;
  }

  private readonly heldFrames: Uint8Array[] = [];

  private sendFrame(frame: Uint8Array): void {
    if (this.stream === null) this.heldFrames.push(frame);
    else this.stream.write(encodeFortinetFrame(frame));
  }

  private pppdArguments(): readonly string[] {
    const { pppdCall, usePeerDns, pppdLog, pppdPlugin, pppdIpParam, pppdInterface } = this.config;
    return [
      ...(pppdCall === null ? [
        '230400', `:${PPPD_REMOTE_ADDRESS}`, 'noipdefault', 'noaccomp', 'noauth', 'default-asyncmap', 'nopcomp', 'receive-all',
        'nodefaultroute', 'nodetach', 'lcp-max-configure', '40', 'mru', String(PPPD_MRU),
      ] : ['call', pppdCall]),
      ...(usePeerDns ? ['usepeerdns'] : []),
      ...(pppdLog === null ? ['logfd', '2'] : ['debug', 'logfile', pppdLog]),
      ...(pppdPlugin === null ? [] : ['plugin', pppdPlugin]),
      ...(pppdIpParam === null ? [] : ['ipparam', pppdIpParam]),
      ...(pppdInterface === null ? [] : ['ifname', pppdInterface]),
    ];
  }

  private receive(reader: FortinetFrameReader, bytes: Uint8Array): void {
    if (this.stopping) return;
    if (!this.isUp && bytesToBinaryString(bytes.subarray(0, 6)) === 'HTTP/1') {
      this.log.error('Could not authenticate to the gateway. Please make sure tunnel mode is allowed by the gateway, check the realm, etc.');
      this.stop(false);
      return;
    }
    let frames: readonly Uint8Array[];
    try {
      frames = reader.push(bytes);
    } catch {
      this.log.error('Received bad header from gateway:');
      this.stop(false);
      return;
    }
    for (const frame of frames) {
      if (!this.isUp) this.followNegotiation(frame);
      this.pppd?.receive(frame);
    }
  }

  private followNegotiation(frame: Uint8Array): void {
    if (((frame[0] << 8) | frame[1]) !== PPP_PROTOCOL.ipcp) return;
    const acknowledged = frame[2] === PPP_CODE.configureAck && frame.length >= 12;
    if (acknowledged && frame[6] === 3) {
      const server = (index: number): string => this.settings.nameServers[index] ?? '0.0.0.0';
      const suffix = this.settings.suffix === null ? '' : `, ns_suffix [${this.settings.suffix}]`;
      this.log.info(`Got addresses: [${[...frame.subarray(8, 12)].join('.')}], ns [${server(0)}, ${server(1)}]${suffix}`);
    }
    const empty = frame[2] === PPP_CODE.configureRequest && frame.length === 6;
    if (acknowledged || empty) this.log.info('Negotiation complete.');
  }

  private interfaceUp(): void {
    const iface = this.pppd!.interfaceName;
    this.isUp = true;
    this.log.info(`Interface ${iface} is UP.`);
    if (this.config.setRoutes) {
      this.log.info('Setting new routes...');
      this.routes = new VpnRoutes(this.host.routes, this.log, iface, this.gateway!);
      if (!this.routes.install(this.settings.splits, this.config.halfInternetRoutes)) {
        this.log.warn('Adding route table is incomplete. Please check route table.');
      }
    }
    if (this.config.setDns) {
      this.log.info('Adding VPN nameservers...');
      this.resolvConf.add(this.settings.nameServers, this.settings.suffix);
    }
    this.log.info('Tunnel is up and running.');
  }

  private interfaceDown(): void {
    this.isUp = false;
    this.log.info(`Setting ${this.pppd!.interfaceName} interface down.`);
    if (this.config.setRoutes) {
      this.log.info('Restoring routes...');
      this.routes?.restore();
    }
    if (this.config.setDns) {
      this.log.info('Removing VPN nameservers...');
      this.resolvConf.restore();
    }
  }

  private reportPppdExit(status: number, signalled: boolean): void {
    this.log.debug(`waitpid: pppd exit status code ${status}`);
    const text = `pppd: ${PPPD_EXIT_MESSAGES[status]}`;
    if (status === PPPD_EXIT.success) this.log.debug(text);
    else if (status === PPPD_EXIT.hangup && signalled) this.log.info(text);
    else this.log.error(text);
  }

  private closeConnection(): void {
    this.log.info('Closed connection to gateway.');
    if (this.gateway === null) this.log.error(`connect: ${CONNECT_FAILURES.refused}`);
    if (this.gateway === null || !this.connect()) {
      this.log.info('Could not log out.');
      return;
    }
    const request = createRequest('GET', '/remote/logout');
    request.headers.set('Host', `${this.config.host}:${this.config.port}`);
    request.headers.set('Cookie', this.cookie);
    this.http!.send(request);
    this.http!.close();
    this.log.info('Logged out.');
  }
}

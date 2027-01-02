import type { IpPacket } from '@/network/ipsec/packetCodec';
import type { ControlPlaneUdpEndpoint } from '@/network/devices/udp/ControlPlaneUdpEndpoint';
import type { TcpListener, TcpStack } from '@/network/tcp/TcpStack';
import type { Http1Peer } from '@/network/http/http1/Http1ServerSession';
import { HttpsServerSession, type HttpsByteStream, type HttpsServerConfig } from '@/network/http/https/HttpsServerSession';
import { createResponse, type HttpMessage } from '@/network/http/semantics/types';
import { encodeResponse } from '@/network/http/http1/Http1Wire';
import { binaryStringToBytes, bytesToBinaryString } from '@/crypto/encoding';
import { ANYCONNECT_COOKIE, ANYCONNECT_TUNNEL_PATH, readAnyConnectRequest, xmlEscaped, type AnyConnectRequest } from '@/network/sslvpn/AnyConnectMessages';
import type { CertificateVerifier } from '@/network/pki/CertificateVerifier';
import type { AsaVpnConfiguration } from '../vpn/AsaVpnConfiguration';
import type { AsaRemoteAccess, RemoteClient } from '../vpn/AsaRemoteAccess';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { userInCertificate } from '../vpn/CertificateUser';
import { certificateRequestDocument, LOGIN_PATH, loginFormPage, loginDocument, completeDocument, refusalDocument, type LoginOffer } from './AsaWebvpnPages';
import { negotiatedMtu, tunnelHeaders, type DatagramChannelOffer } from './AsaTunnelHeaders';
import { agreedSecrets, AsaDatagramGate } from './AsaDatagramGate';
import { AsaPortal, answered, LOGOUT_PATH, redirection, webPage, type AsaPortalHost } from './portal/AsaPortal';
import { ClientlessSession } from './portal/ClientlessSession';
import type { WebSessionReplica } from './WebSessionReplica';
import { AsaSslSession } from './AsaSslSession';
import { DEFAULT_WEBVPN_GROUP, type AsaWebvpnSettings } from './AsaWebvpnSettings';

const TOKEN_BYTES = 16;
const LOGIN_FAILED = 'Login failed.';
const CERTIFICATE_REFUSED = 'Certificate Validation Failure';
const SERVICE_REFUSED = 'AnyConnect is not enabled on the VPN server';

export interface AsaSslHeadendHost {
  tcp(): TcpStack;
  udp(): ControlPlaneUdpEndpoint;
  after(milliseconds: number, run: () => void): () => void;
  datagramsUp(session: AsaSslSession, first: boolean): void;
  datagramsDown(session: AsaSslSession): void;
  datagramsRefused(session: AsaSslSession): void;
  now(): number;
  every(milliseconds: number, run: () => void): () => void;
  settings(): AsaWebvpnSettings;
  configuration(): AsaVpnConfiguration;
  remoteAccess(): AsaRemoteAccess;
  nameifOwning(address: string): string | undefined;
  identityOn(nameif: string): Pick<HttpsServerConfig, 'serverCert' | 'serverPrivateKey' | 'serverChain'>;
  clientVerifier(): CertificateVerifier;
  groupOfCertificate(certificate: X509Certificate): string | undefined;
  certificateSeen(certificate: X509Certificate, refusal: string | undefined): void;
  nextIndex(): number;
  networksOf(accessList: string): readonly string[];
  ipv6NetworksOf(accessList: string): readonly string[];
  opened(session: AsaSslSession): void;
  closed(session: AsaSslSession | ClientlessSession, reason: string): void;
  browserOpened(session: ClientlessSession): void;
  notEntitled(group: string, user: string, from: string): void;
  webAccess(session: ClientlessSession, url: string, granted: boolean): void;
  portal(): Pick<AsaPortalHost, 'lists' | 'browse' | 'addressOf' | 'admitsWeb'>;
  connected(session: AsaSslSession, first: boolean): void;
  disconnected(session: AsaSslSession): void;
  refused(group: string, user: string, from: string): void;
  received(session: AsaSslSession, packet: IpPacket): void;
  routesChanged(): void;
}

interface Caller { readonly from: string; readonly agent: string; readonly cipherSuite: string; readonly certificate?: X509Certificate }

const token = (): string => Array.from({ length: TOKEN_BYTES }, () => Math.floor(Math.random() * 256).toString(16).padStart(2, '0').toUpperCase()).join('');

const xml = (document: string): HttpMessage => answered(200, 'OK', 'text/xml; charset=utf-8', document);

export class AsaSslHeadend {
  private listener: TcpListener | null = null;
  private server: HttpsServerSession | null = null;
  private readonly held = new Map<string, AsaSslSession | ClientlessSession>();
  private openedPortal?: AsaPortal;
  private stopWatching?: () => void;

  private readonly datagrams = new AsaDatagramGate(() => this.host.udp(), () => this.sessions());

  constructor(private readonly host: AsaSslHeadendHost) {}

  sessions(): readonly AsaSslSession[] { return [...this.held.values()].filter((session) => session instanceof AsaSslSession); }

  get portal(): AsaPortal {
    return (this.openedPortal ??= new AsaPortal({ ...this.host.portal(), granted: (session, url) => { this.host.webAccess(session, url, true); }, denied: (session, url) => { this.host.webAccess(session, url, false); } }));
  }

  clientless(): readonly ClientlessSession[] { return [...this.held.values()].filter((session) => session instanceof ClientlessSession); }

  sessionHolding(address: string): AsaSslSession | undefined { return this.sessions().find((session) => session.isConnected && session.holds(address)); }

  serves(nameif: string, port: number): boolean { return this.listener !== null && port === this.listener.localPort && this.host.settings().interfaces.has(nameif); }

  apply(): void {
    const { interfaces, port, dtlsPort } = this.host.settings();
    this.datagrams.listenOn(interfaces.size === 0 ? undefined : dtlsPort);
    const wanted = interfaces.size === 0 ? undefined : port;
    if (this.listener?.localPort === wanted) return;
    if (this.listener !== null) this.host.tcp().closeListener(this.listener.localPort);
    this.listener = this.server = null;
    if (wanted === undefined) return;
    this.server = new HttpsServerSession(this.host.tcp(), wanted, (address) => ({
      ...this.tlsOn(this.host.nameifOwning(address ?? '') ?? ''), takeover: (request, peer, stream) => this.takeOver(request, peer, stream),
    }), (request, peer) => this.respond(request, peer));
    this.listener = this.host.tcp().listen(wanted, { onAccept: (socket) => { this.server?.adopt(socket); }, identity: { processName: 'webvpn', pid: 0 } });
  }

  private tlsOn(nameif: string): HttpsServerConfig {
    const settings = this.host.settings();
    const strict = settings.certificateInterfaces.has(nameif);
    return {
      ...this.host.identityOn(nameif),
      ...(strict || settings.wantsCertificates() ? { requestClientCert: true, verifier: this.host.clientVerifier(), clientCertPolicy: strict ? 'strict' : 'lenient' } : {}),
    };
  }

  private respond(request: HttpMessage, peer?: Http1Peer): HttpMessage | Promise<HttpMessage> {
    const asked = request.method === 'POST' ? readAnyConnectRequest(bytesToBinaryString(request.body ?? new Uint8Array(0))) : undefined;
    const target = `https://${request.headers.get('Host') ?? ''}${(request.target ?? '/').split('?')[0]}`;
    const certificate = this.validCertificate(peer);
    const caller = { from: peer?.ip ?? '', agent: request.headers.get('User-Agent') ?? '', certificate, cipherSuite: peer?.tls?.cipherSuite ?? '' };
    if (asked === undefined) return this.browser(request, target, caller);
    if (asked.type === 'auth-reply') return this.logIn(asked, this.offerFor(target, certificate, asked.groupSelect), caller);
    if (asked.type !== 'init') return answered(400, 'Bad Request', 'text/html', '');
    const offer = this.offerFor(asked.groupAccess ?? target, certificate, asked.groupSelect);
    if (offer.aliases.length > 1 && asked.groupSelect === undefined) return xml(loginDocument(offer));
    if (certificate === undefined && this.host.settings().proofsOf(offer.group).includes('certificate')) return xml(asked.certificateFailed ? refusalDocument(CERTIFICATE_REFUSED) : certificateRequestDocument());
    return offer.asksUser || offer.asksPassword ? xml(loginDocument(offer)) : this.logIn(asked, offer, caller);
  }

  private browser(request: HttpMessage, target: string, caller: Caller): HttpMessage | Promise<HttpMessage> {
    const session = this.sessionNamedBy(request);
    const path = (request.target ?? '/').split('?')[0];
    if (session instanceof ClientlessSession) {
      if (path === LOGOUT_PATH) { this.close(session, 'User Requested'); return this.leaving(); }
      session.lastActivityMs = this.host.now();
      session.bytesReceived += request.body?.length ?? 0;
      return this.portal.serve(session, request);
    }
    if (request.method === 'POST' && path === LOGIN_PATH) return this.logBrowserIn(new URLSearchParams(bytesToBinaryString(request.body ?? new Uint8Array(0))), target, caller);
    return path === LOGOUT_PATH ? this.leaving() : loginFormPage(this.offerFor(target, caller.certificate));
  }

  private leaving(): HttpMessage {
    const response = webPage('SSL VPN Service', 'Logout');
    response.headers.append('Set-Cookie', `${ANYCONNECT_COOKIE}=; expires=Thu, 01 Jan 1970 22:00:00 GMT; path=/; secure`);
    return response;
  }

  private async logBrowserIn(typed: URLSearchParams, target: string, { from, agent, certificate, cipherSuite }: Caller): Promise<HttpMessage> {
    const offer = this.offerFor(target, certificate, typed.get('group_list') ?? undefined);
    const byCertificate = this.host.settings().proofsOf(offer.group).includes('certificate');
    if (byCertificate && certificate === undefined) return loginFormPage(offer, CERTIFICATE_REFUSED);
    const user = (offer.asksUser ? typed.get('username') : this.userOf(offer.group, certificate)) ?? '';
    const index = this.host.nextIndex();
    const client = await this.host.remoteAccess().admitClientless({ key: `ssl ${index}`, from, group: offer.group, user, byCertificate, ...(offer.asksPassword ? { password: typed.get('password') ?? '' } : {}) });
    if (typeof client === 'string') { this.host.refused(offer.group, user, from); return loginFormPage(offer, LOGIN_FAILED); }
    if ('message' in client) { this.host.notEntitled(offer.group, user, from); return webPage('SSL VPN Service', xmlEscaped(client.message)); }
    const session = new ClientlessSession(index, token(), client, from, agent, cipherSuite, this.host.now(), () => this.host.now());
    this.held.set(session.cookie, session);
    this.watchTimeouts();
    this.host.browserOpened(session);
    const response = redirection(this.portal.entrance(session));
    response.headers.append('Set-Cookie', `${ANYCONNECT_COOKIE}=${session.cookie}; path=/; secure`);
    return response;
  }

  private userOf(group: string, certificate: X509Certificate | undefined): string | undefined {
    return userInCertificate(certificate?.subject ?? '', this.host.configuration().tunnelGroups.get(group)?.userFromCertificate);
  }

  private validCertificate(peer: Http1Peer | undefined): X509Certificate | undefined {
    const certificate = peer?.tls?.clientCertificate ?? undefined;
    if (certificate === undefined) return undefined;
    const refusal = peer?.tls?.clientVerified === true ? undefined : peer?.tls?.clientVerifyReason ?? 'unknown';
    this.host.certificateSeen(certificate, refusal);
    return refusal === undefined ? certificate : undefined;
  }

  private offerFor(url: string, certificate: X509Certificate | undefined, alias?: string): LoginOffer {
    const { group, aliases, chosen } = this.profileFor(url, certificate, alias);
    const settings = this.host.settings();
    const asksPassword = settings.proofsOf(group).includes('aaa');
    return { group, aliases, chosen, asksPassword, asksUser: asksPassword && !(certificate !== undefined && settings.groups.get(group)?.prefillsUser === true) };
  }

  private profileFor(url: string, certificate: X509Certificate | undefined, alias?: string): Pick<LoginOffer, 'group' | 'aliases' | 'chosen'> {
    const settings = this.host.settings();
    const byCertificate = certificate === undefined ? undefined : this.host.groupOfCertificate(certificate);
    if (byCertificate !== undefined) return { group: byCertificate, aliases: [] };
    const byUrl = settings.groupServing(url.replace(/\/$/, '')) ?? settings.groupServing(url);
    if (byUrl !== undefined) return { group: byUrl, aliases: [] };
    const aliases = settings.offeredAliases();
    const chosen = alias !== undefined && aliases.includes(alias) ? alias : aliases[0];
    return { group: (chosen === undefined ? undefined : settings.groupCalled(chosen)) ?? DEFAULT_WEBVPN_GROUP, aliases, chosen };
  }

  private async logIn(asked: AnyConnectRequest, offer: LoginOffer, { from, agent, certificate }: Caller): Promise<HttpMessage> {
    const byCertificate = this.host.settings().proofsOf(offer.group).includes('certificate');
    if (byCertificate && certificate === undefined) return xml(refusalDocument(CERTIFICATE_REFUSED));
    const named = offer.asksUser ? asked.credentials.get('username') : this.userOf(offer.group, certificate);
    const user = named ?? '';
    const index = this.host.nextIndex();
    const client = await this.host.remoteAccess().admitSsl({ key: `ssl ${index}`, from, group: offer.group, user, byCertificate, ...(offer.asksPassword ? { password: asked.credentials.get('password') ?? '' } : {}) });
    if (typeof client === 'string') {
      this.host.refused(offer.group, user, from);
      return xml(loginDocument(offer, LOGIN_FAILED));
    }
    const session = this.open(index, client, from, agent);
    const response = xml(completeDocument(session.index, session.cookie, client.policy.banner));
    response.headers.append('Set-Cookie', `${ANYCONNECT_COOKIE}=${session.cookie}; path=/; secure`);
    return response;
  }

  private made(index: number, cookie: string, client: RemoteClient, from: string, agent: string): AsaSslSession {
    return new AsaSslSession(index, cookie, client, from, agent, {
      now: () => this.host.now(), every: (milliseconds, run) => this.host.every(milliseconds, run), after: (milliseconds, run) => this.host.after(milliseconds, run),
      datagramsUp: (opened, first) => { this.host.datagramsUp(opened, first); }, datagramsDown: (gone) => { this.host.datagramsDown(gone); }, received: (opened, packet) => { this.host.received(opened, packet); },
      lost: (gone) => { this.host.routesChanged(); this.host.disconnected(gone); }, left: (gone) => { this.close(gone, 'User Requested'); },
    });
  }

  private open(index: number, client: RemoteClient, from: string, agent: string): AsaSslSession {
    const session = this.made(index, token(), client, from, agent);
    this.held.set(session.cookie, session);
    this.watchTimeouts();
    this.host.opened(session);
    return session;
  }

  close(session: AsaSslSession | ClientlessSession, reason: string): void {
    if (!this.held.delete(session.cookie)) return;
    if (session instanceof AsaSslSession && session.isConnected) this.host.disconnected(session);
    session.end();
    this.host.remoteAccess().release(session.client.peer);
    this.host.routesChanged();
    this.host.closed(session, reason);
    this.watchTimeouts();
  }

  closeAll(reason: string): void { for (const session of [...this.held.values()]) this.close(session, reason); }

  replicas(): readonly WebSessionReplica[] {
    const now = this.host.now();
    return [...this.held.values()].map(({ index, cookie, client, publicAddress, agent, cipherSuite, startedMs, lastActivityMs, ...session }) => ({
      browser: !('overTls' in session), index, cookie, user: client.user, group: client.group, from: publicAddress, agent, cipherSuite, ageMs: now - startedMs, idleMs: now - lastActivityMs, byCertificate: client.byCertificate === true,
      address: client.address, netmask: client.netmask, nameif: client.nameif, pool: client.pool, ipv6: client.ipv6,
    }));
  }

  adopt(replica: WebSessionReplica): void {
    const { browser, index, cookie, from, agent, cipherSuite, ageMs, idleMs } = replica;
    const now = this.host.now();
    const held = this.held.get(cookie);
    if (held !== undefined) { held.lastActivityMs = now - idleMs; return; }
    const client = this.host.remoteAccess().adopt(replica);
    const session = browser ? new ClientlessSession(index, cookie, client, from, agent, cipherSuite, now - ageMs, () => this.host.now()) : this.made(index, cookie, client, from, agent);
    if (session instanceof AsaSslSession) { session.startedMs = now - ageMs; session.cipherSuite = cipherSuite; }
    session.lastActivityMs = now - idleMs;
    this.held.set(cookie, session);
  }

  withdraw(cookie: string): void {
    const session = this.held.get(cookie);
    if (session === undefined) return;
    this.held.delete(cookie);
    session.abandon();
    this.host.remoteAccess().release(session.client.peer);
  }

  standBy(): void {
    for (const cookie of [...this.held.keys()]) this.withdraw(cookie);
    this.watchTimeouts();
    this.host.routesChanged();
  }

  becomeActive(): void { this.watchTimeouts(); }

  private watchTimeouts(): void {
    if (this.held.size === 0) { this.stopWatching?.(); this.stopWatching = undefined; return; }
    this.stopWatching ??= this.host.every(60_000, () => {
      const now = this.host.now();
      for (const session of [...this.held.values()]) {
        const { sessionMinutes } = session.client.policy;
        if (sessionMinutes !== 'none' && now - session.startedMs >= sessionMinutes * 60_000) this.close(session, 'Max time exceeded');
        else if (now - session.lastActivityMs >= this.idleSecondsOf(session) * 1000) this.close(session, 'Idle Timeout');
      }
    });
  }

  idleSecondsOf({ client }: Pick<AsaSslSession, 'client'>): number { return client.policy.idleMinutes === 'none' ? this.host.settings().idleSeconds : client.policy.idleMinutes * 60; }

  forget(): void {
    for (const session of this.held.values()) { session.end(); this.host.remoteAccess().release(session.client.peer); }
    this.held.clear();
    this.watchTimeouts();
    this.host.routesChanged();
  }

  private sessionNamedBy(request: HttpMessage): AsaSslSession | ClientlessSession | undefined {
    return this.held.get(new RegExp(`(?:^|;\\s*)${ANYCONNECT_COOKIE}=([^;]+)`).exec(request.headers.get('Cookie') ?? '')?.[1] ?? '');
  }

  private takeOver(request: HttpMessage, peer: Http1Peer, stream: HttpsByteStream): ((bytes: Uint8Array) => void) | null {
    if (request.method !== 'CONNECT' || request.target !== ANYCONNECT_TUNNEL_PATH) return null;
    const refuse = (status: number, text: string, reason?: string): (() => void) => {
      const response = createResponse(status, text);
      if (reason !== undefined) response.headers.set('X-Reason', reason);
      stream.write(binaryStringToBytes(encodeResponse(response)));
      stream.close();
      return () => undefined;
    };
    const session = this.sessionNamedBy(request);
    if (!(session instanceof AsaSslSession)) return refuse(401, 'Unauthorized');
    if (!this.host.settings().servesClient) return refuse(503, 'Service Unavailable', SERVICE_REFUSED);
    const response = createResponse(200, 'OK');
    const { client } = session;
    const baseMtu = Number(request.headers.get('X-CSTP-Base-MTU') ?? 0);
    const datagrams = this.datagramOffer(session, request);
    for (const [name, value] of tunnelHeaders(client, { baseMtu, ...(datagrams === undefined ? {} : { datagrams }), idleSeconds: this.idleSecondsOf(session), remainingSeconds: this.remainingSeconds(session), networks: (list) => this.host.networksOf(list), ipv6Networks: (list) => this.host.ipv6NetworksOf(list),
      speaksIpv6: (request.headers.get('X-CSTP-Address-Type') ?? '').includes('IPv6') })) response.headers.append(name, value);
    const first = session.cipherSuite === '';
    const receive = session.connect(stream, peer.tls?.cipherSuite ?? '', negotiatedMtu(client.policy.mtu, baseMtu, datagrams !== undefined));
    stream.write(binaryStringToBytes(encodeResponse(response)));
    this.host.routesChanged();
    this.host.connected(session, first);
    return receive;
  }

  private datagramOffer(session: AsaSslSession, { headers }: HttpMessage): DatagramChannelOffer | undefined {
    const settings = this.host.settings();
    const master = headers.get('X-DTLS-Master-Secret');
    if (master === undefined || settings.withoutDtls.has(session.client.nameif ?? '')) return undefined;
    session.datagramSecrets = agreedSecrets(headers.get('X-DTLS12-CipherSuite') ?? '', master, session.datagramSecrets?.sessionId);
    if (session.datagramSecrets === undefined) { this.host.datagramsRefused(session); return undefined; }
    return { sessionId: session.datagramSecrets.sessionId, port: settings.dtlsPort, suite: session.datagramSecrets.suite.opensslName };
  }

  private remainingSeconds(session: AsaSslSession): number | undefined {
    const { sessionMinutes } = session.client.policy;
    return sessionMinutes === 'none' ? undefined : Math.max(0, Math.floor(sessionMinutes * 60 - (this.host.now() - session.startedMs) / 1000));
  }
}

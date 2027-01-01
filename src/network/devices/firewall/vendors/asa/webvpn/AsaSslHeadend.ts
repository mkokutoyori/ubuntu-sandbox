import type { IPv4Packet } from '@/network/core/types';
import type { TcpListener, TcpStack } from '@/network/tcp/TcpStack';
import type { Http1Peer } from '@/network/http/http1/Http1ServerSession';
import { HttpsServerSession, type HttpsByteStream, type HttpsServerConfig } from '@/network/http/https/HttpsServerSession';
import { createResponse, type HttpMessage } from '@/network/http/semantics/types';
import { encodeResponse } from '@/network/http/http1/Http1Wire';
import { binaryStringToBytes, bytesToBinaryString } from '@/crypto/encoding';
import { ANYCONNECT_COOKIE, ANYCONNECT_TUNNEL_PATH, readAnyConnectRequest, type AnyConnectRequest } from '@/network/sslvpn/AnyConnectMessages';
import type { AsaVpnConfiguration } from '../vpn/AsaVpnConfiguration';
import type { AsaRemoteAccess, RemoteClient } from '../vpn/AsaRemoteAccess';
import { loginFormPage, loginDocument, completeDocument, type LoginOffer } from './AsaWebvpnPages';
import { negotiatedMtu, tunnelHeaders } from './AsaTunnelHeaders';
import { AsaSslSession } from './AsaSslSession';
import { DEFAULT_WEBVPN_GROUP, type AsaWebvpnSettings } from './AsaWebvpnSettings';

const TOKEN_BYTES = 16;
const LOGIN_FAILED = 'Login failed.';
const SERVICE_REFUSED = 'AnyConnect is not enabled on the VPN server';

export interface AsaSslHeadendHost {
  tcp(): TcpStack;
  now(): number;
  every(milliseconds: number, run: () => void): () => void;
  settings(): AsaWebvpnSettings;
  configuration(): AsaVpnConfiguration;
  remoteAccess(): AsaRemoteAccess;
  nameifOwning(address: string): string | undefined;
  identityOn(nameif: string): Pick<HttpsServerConfig, 'serverCert' | 'serverPrivateKey' | 'serverChain'>;
  nextIndex(): number;
  networksOf(accessList: string): readonly string[];
  opened(session: AsaSslSession): void;
  closed(session: AsaSslSession, reason: string): void;
  connected(session: AsaSslSession, first: boolean): void;
  disconnected(session: AsaSslSession): void;
  refused(group: string, user: string, from: string): void;
  received(session: AsaSslSession, packet: IPv4Packet): void;
  routesChanged(): void;
}

const token = (): string => Array.from({ length: TOKEN_BYTES }, () => Math.floor(Math.random() * 256).toString(16).padStart(2, '0').toUpperCase()).join('');

const answer = (statusCode: number, reason: string, type: string, body: string): HttpMessage => {
  const response = createResponse(statusCode, reason);
  response.body = binaryStringToBytes(body);
  response.headers.set('Content-Type', type);
  response.headers.set('Content-Length', String(body.length));
  response.headers.set('Cache-Control', 'no-store');
  return response;
};
const xml = (document: string): HttpMessage => answer(200, 'OK', 'text/xml; charset=utf-8', document);

export class AsaSslHeadend {
  private listener: TcpListener | null = null;
  private server: HttpsServerSession | null = null;
  private readonly held = new Map<string, AsaSslSession>();
  private stopWatching?: () => void;

  constructor(private readonly host: AsaSslHeadendHost) {}

  sessions(): readonly AsaSslSession[] { return [...this.held.values()]; }

  sessionHolding(address: string): AsaSslSession | undefined { return this.sessions().find(({ client, isConnected }) => isConnected && client.address === address); }

  serves(nameif: string, port: number): boolean { return this.listener !== null && port === this.listener.localPort && this.host.settings().interfaces.has(nameif); }

  apply(): void {
    const { interfaces, port } = this.host.settings();
    const wanted = interfaces.size === 0 ? undefined : port;
    if (this.listener?.localPort === wanted) return;
    if (this.listener !== null) this.host.tcp().closeListener(this.listener.localPort);
    this.listener = this.server = null;
    if (wanted === undefined) return;
    this.server = new HttpsServerSession(this.host.tcp(), wanted, (address) => ({
      ...this.host.identityOn(this.host.nameifOwning(address ?? '') ?? ''), takeover: (request, peer, stream) => this.takeOver(request, peer, stream),
    }), (request, peer) => this.respond(request, peer));
    this.listener = this.host.tcp().listen(wanted, { onAccept: (socket) => { this.server?.adopt(socket); }, identity: { processName: 'webvpn', pid: 0 } });
  }

  private respond(request: HttpMessage, peer?: Http1Peer): HttpMessage | Promise<HttpMessage> {
    const asked = request.method === 'POST' ? readAnyConnectRequest(bytesToBinaryString(request.body ?? new Uint8Array(0))) : undefined;
    const target = `https://${request.headers.get('Host') ?? ''}${(request.target ?? '/').split('?')[0]}`;
    if (asked === undefined) return answer(200, 'OK', 'text/html; charset=utf-8', loginFormPage(this.offerFor(target)));
    if (asked.type === 'init') return xml(loginDocument(this.offerFor(asked.groupAccess ?? target, asked.groupSelect)));
    return asked.type === 'auth-reply' ? this.logIn(asked, target, peer?.ip ?? '', request.headers.get('User-Agent') ?? '') : answer(400, 'Bad Request', 'text/html', '');
  }

  private offerFor(url: string, alias?: string): LoginOffer {
    const settings = this.host.settings();
    const byUrl = settings.groupServing(url.replace(/\/$/, '')) ?? settings.groupServing(url);
    if (byUrl !== undefined) return { group: byUrl, aliases: [] };
    const aliases = settings.offeredAliases();
    const chosen = alias !== undefined && aliases.includes(alias) ? alias : aliases[0];
    return { group: (chosen === undefined ? undefined : settings.groupCalled(chosen)) ?? DEFAULT_WEBVPN_GROUP, aliases, chosen };
  }

  private async logIn(asked: AnyConnectRequest, url: string, from: string, agent: string): Promise<HttpMessage> {
    const offer = this.offerFor(url, asked.groupSelect);
    const user = asked.credentials.get('username') ?? '';
    const index = this.host.nextIndex();
    const client = await this.host.remoteAccess().admitSsl({ key: `ssl ${index}`, from, group: offer.group, user, password: asked.credentials.get('password') ?? '' });
    if (typeof client === 'string') {
      this.host.refused(offer.group, user, from);
      return xml(loginDocument(offer, LOGIN_FAILED));
    }
    const session = this.open(index, client, from, agent);
    const response = xml(completeDocument(session.index, session.cookie, client.policy.banner));
    response.headers.append('Set-Cookie', `${ANYCONNECT_COOKIE}=${session.cookie}; path=/; secure`);
    return response;
  }

  private open(index: number, client: RemoteClient, from: string, agent: string): AsaSslSession {
    const session = new AsaSslSession(index, token(), client, from, agent, {
      now: () => this.host.now(), every: (milliseconds, run) => this.host.every(milliseconds, run), received: (opened, packet) => { this.host.received(opened, packet); },
      lost: (gone) => { this.host.routesChanged(); this.host.disconnected(gone); }, left: (gone) => { this.close(gone, 'User Requested'); },
    });
    this.held.set(session.cookie, session);
    this.watchTimeouts();
    this.host.opened(session);
    return session;
  }

  close(session: AsaSslSession, reason: string): void {
    if (!this.held.delete(session.cookie)) return;
    if (session.isConnected) this.host.disconnected(session);
    session.end();
    this.host.remoteAccess().release(session.client.peer);
    this.host.routesChanged();
    this.host.closed(session, reason);
    this.watchTimeouts();
  }

  closeAll(reason: string): void { for (const session of this.sessions()) this.close(session, reason); }

  private watchTimeouts(): void {
    if (this.held.size === 0) { this.stopWatching?.(); this.stopWatching = undefined; return; }
    this.stopWatching ??= this.host.every(60_000, () => {
      const now = this.host.now();
      for (const session of this.sessions()) {
        const { sessionMinutes } = session.client.policy;
        if (sessionMinutes !== 'none' && now - session.startedMs >= sessionMinutes * 60_000) this.close(session, 'Max time exceeded');
        else if (now - session.lastActivityMs >= this.idleSecondsOf(session) * 1000) this.close(session, 'Idle Timeout');
      }
    });
  }

  idleSecondsOf({ client }: AsaSslSession): number { return client.policy.idleMinutes === 'none' ? this.host.settings().idleSeconds : client.policy.idleMinutes * 60; }

  forget(): void {
    for (const session of this.sessions()) { session.end(); this.host.remoteAccess().release(session.client.peer); }
    this.held.clear();
    this.watchTimeouts();
    this.host.routesChanged();
  }

  private sessionNamedBy(request: HttpMessage): AsaSslSession | undefined {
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
    if (session === undefined) return refuse(401, 'Unauthorized');
    if (!this.host.settings().servesClient) return refuse(503, 'Service Unavailable', SERVICE_REFUSED);
    const response = createResponse(200, 'OK');
    const { client } = session;
    const baseMtu = Number(request.headers.get('X-CSTP-Base-MTU') ?? 0);
    for (const [name, value] of tunnelHeaders(client, { baseMtu, idleSeconds: this.idleSecondsOf(session), remainingSeconds: this.remainingSeconds(session), networks: (list) => this.host.networksOf(list) })) response.headers.append(name, value);
    const first = session.cipherSuite === '';
    const receive = session.connect(stream, peer.tls?.cipherSuite ?? '', negotiatedMtu(client.policy.mtu, baseMtu));
    stream.write(binaryStringToBytes(encodeResponse(response)));
    this.host.routesChanged();
    this.host.connected(session, first);
    return receive;
  }

  private remainingSeconds(session: AsaSslSession): number | undefined {
    const { sessionMinutes } = session.client.policy;
    return sessionMinutes === 'none' ? undefined : Math.max(0, Math.floor(sessionMinutes * 60 - (this.host.now() - session.startedMs) / 1000));
  }
}

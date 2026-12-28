import { HttpsServerSession, type HttpsByteStream } from '../../../http/https/HttpsServerSession';
import type { HttpMessage } from '../../../http/semantics/types';
import type { Http1Peer } from '../../../http/http1/Http1ServerSession';
import type { TcpListener, TcpSocket, TcpStack } from '../../../tcp/TcpStack';
import type { X509Certificate } from '../../../pki/X509Certificate';
import type { PkiPrivateKey } from '../../../pki/PkiKeyPair';
import type { IScheduler, TimerHandle } from '@/events/Scheduler';
import type { FirewallLogDraft } from '../logging/FirewallLogStore';
import { htmlResponse, submittedForm, tokenPage, type PortalCredentials, type PortalOutcome } from '../auth/AuthPortal';
import { SslVpnSessionTable, SSL_VPN_DEFAULT_AUTH_TIMEOUT, type SslVpnSession } from './SslVpnSessionTable';
import { SslVpnTunnels, type AddressAssignment, type SslVpnTunnelHost } from './SslVpnTunnels';
import { SSL_VPN_MESSAGES, sslVpnLog, type SslVpnLogFacts } from './SslVpnEventLog';
import { SslVpnLoginGuard } from './SslVpnLoginGuard';
import { deniedPage, loginPage, portalPage, tunnelConfiguration, welcomePage, type SplitRoute } from './SslVpnPages';

export const SSL_VPN_DEFAULT_PORT = 443;
const COOKIE_NAME = 'SVPNCOOKIE';
const NO_ADDRESS = '0.0.0.0';

export interface SslVpnAuthenticationRule {
  readonly id: string;
  readonly groups: readonly string[];
  readonly users: readonly string[];
  readonly portal: string;
}

export interface SslVpnServerCertificate {
  readonly certificate: X509Certificate;
  readonly privateKey: PkiPrivateKey;
}

export interface SslVpnPortalProfile {
  readonly name: string;
  readonly tunnelMode: boolean;
  readonly limitUserLogins: boolean;
  readonly ipMode: string;
  readonly ipPools: readonly string[];
  readonly splitTunneling: boolean;
  readonly splitNegate: boolean;
  readonly splitAddresses: readonly string[];
  readonly dnsServers: readonly string[];
  readonly dnsSuffix: string;
  readonly keepAlive: boolean;
  readonly autoConnect: boolean;
  readonly savePassword: boolean;
}

export interface SslVpnPolicyReach {
  readonly groups: readonly string[];
  readonly users: readonly string[];
  readonly destinations: readonly string[];
}

export interface SslVpnPortNeighbour {
  claimPort(port: number): void;
  releasePort(port: number): void;
  interfaceOwning(address: string): string | undefined;
  servesAdministration(iface: string, port: number): boolean;
  onUnclaimed(socket: TcpSocket): void;
}

export interface SslVpnPortalDeps {
  readonly tcp: TcpStack;
  readonly authenticate: (
    address: string, credentials: PortalCredentials) => Promise<PortalOutcome>;
  readonly groupsOf: (user: string, address: string) => readonly string[];
  readonly certificate: (name: string) => SslVpnServerCertificate | undefined;
  readonly now?: () => number;
  readonly scheduler?: () => IScheduler;
  readonly policies?: (vdom: string) => readonly SslVpnPolicyReach[];
  readonly addressRanges?: (vdom: string, names: readonly string[]) => readonly string[];
  readonly tunnelHost?: (vdom: string) => Omit<SslVpnTunnelHost, 'random'>;
  readonly log?: (vdom: string, draft: FirewallLogDraft) => void;
  readonly neighbour?: SslVpnPortNeighbour;
}

export interface SslVpnSettings {
  readonly enabled: boolean;
  readonly port: number;
  readonly serverCertificate: string;
  readonly sourceInterfaces: readonly string[];
  readonly rules: readonly SslVpnAuthenticationRule[];
  readonly idleTimeout?: number;
  readonly authTimeout?: number;
  readonly vdom?: string;
  readonly sourceAddresses?: readonly string[];
  readonly sourceAddressNegated?: boolean;
  readonly defaultPortal?: string;
  readonly tunnelIpPools?: readonly string[];
  readonly dnsServers?: readonly string[];
  readonly dnsSuffix?: string;
  readonly addressAssignment?: AddressAssignment;
  readonly checksSourceIp?: boolean;
  readonly loginAttemptLimit?: number;
  readonly loginBlockTime?: number;
  readonly httpOnlyCookie?: boolean;
  readonly createsClientRoutes?: boolean;
  readonly precedesAdministration?: boolean;
}

export const SSL_VPN_DEFAULTS: SslVpnSettings = Object.freeze({
  enabled: false,
  port: SSL_VPN_DEFAULT_PORT,
  serverCertificate: '',
  sourceInterfaces: Object.freeze([]),
  rules: Object.freeze([]),
  idleTimeout: 300,
});

interface Login {
  readonly cookie: string;
  readonly user: string;
  readonly groups: readonly string[];
  readonly group: string;
  readonly portal: string;
  readonly sourceIp: string;
  readonly tunnelId: number;
  readonly session: SslVpnSession;
  address: string | null;
}

interface PendingChallenge {
  readonly credentials: PortalCredentials;
  readonly sourceIp: string;
}

interface Admission {
  readonly outcome: PortalOutcome;
  readonly group: string;
  readonly portal: string;
}

function sessionToken(bytes: number): string {
  return Array.from({ length: bytes }, () => Math.floor(Math.random() * 256).toString(16).padStart(2, '0')).join('');
}

function randomUint32(): number { return Math.floor(Math.random() * 2 ** 32); }

export class SslVpnPortal {
  private session: HttpsServerSession | null = null;
  private listener: TcpListener | null = null;
  private settings: SslVpnSettings = SSL_VPN_DEFAULTS;
  private readonly sessions: SslVpnSessionTable;
  private readonly tunnels: SslVpnTunnels;
  private readonly guard: SslVpnLoginGuard;
  private readonly profiles = new Map<string, SslVpnPortalProfile>();
  private readonly logins = new Map<string, Login>();
  private readonly challenges = new Map<string, PendingChallenge>();
  private expiry: TimerHandle | null = null;

  constructor(private readonly deps: SslVpnPortalDeps) {
    this.sessions = new SslVpnSessionTable(deps.now);
    this.guard = new SslVpnLoginGuard(() => this.now());
    const host = (): Omit<SslVpnTunnelHost, 'random'> | undefined => deps.tunnelHost?.(this.vdom());
    this.tunnels = new SslVpnTunnels(this.sessions, {
      attach: (client) => host()?.attach(client),
      detach: (client) => host()?.detach(client),
      receive: (packet) => host()?.receive(packet),
      random: randomUint32,
    });
    this.sessions.onClosed((session) => {
      if (session.mode === 'web') this.forgetLoginOf(session);
    });
  }

  sessionTable(): SslVpnSessionTable { return this.sessions; }

  tunnelTable(): SslVpnTunnels { return this.tunnels; }

  setProfile(profile: SslVpnPortalProfile): void { this.profiles.set(profile.name, profile); }

  removeProfile(name: string): void { this.profiles.delete(name); }

  apply(settings: SslVpnSettings): string | undefined {
    this.stop();
    this.settings = settings;
    this.sessions.setIdleTimeout(settings.idleTimeout ?? 300);
    this.sessions.setAuthTimeout(settings.authTimeout ?? SSL_VPN_DEFAULT_AUTH_TIMEOUT);
    this.guard.configure(settings.loginAttemptLimit ?? 2, settings.loginBlockTime ?? 60);
    this.armExpiry();
    if (!settings.enabled) {
      this.closeEverything();
      return undefined;
    }

    const material = this.deps.certificate(settings.serverCertificate);
    if (!material) {
      return 'SSL-VPN needs `set servercert <local-certificate>` before it can listen.';
    }

    const session = new HttpsServerSession(
      this.deps.tcp, settings.port,
      {
        serverCert: material.certificate, serverPrivateKey: material.privateKey,
        takeover: (request, peer, stream) => this.takeOver(request, peer, stream),
        onConnection: (peer) => this.log(SSL_VPN_MESSAGES.newConnection, { remoteIp: peer.ip }),
      },
      (request, peer) => this.respond(request, peer));
    this.deps.neighbour?.claimPort(settings.port);
    try {
      this.listener = this.deps.tcp.listen(settings.port, {
        onAccept: (socket) => { this.dispatch(session, socket); },
        identity: { processName: 'sslvpnd', pid: 0 },
      });
      this.session = session;
    } catch {
      this.deps.neighbour?.releasePort(settings.port);
      return `SSL-VPN cannot listen on port ${settings.port}.`;
    }
    return undefined;
  }

  stop(): void {
    this.session = null;
    if (this.listener === null) return;
    this.deps.tcp.closeListener(this.listener.localPort);
    this.deps.neighbour?.releasePort(this.listener.localPort);
    this.listener = null;
  }

  private dispatch(session: HttpsServerSession, socket: TcpSocket): void {
    const { neighbour } = this.deps;
    const iface = neighbour?.interfaceOwning(socket.localIp);
    if (neighbour === undefined || iface === undefined || this.claims(iface)) session.adopt(socket);
    else neighbour.onUnclaimed(socket);
  }

  private listensOn(iface: string): boolean {
    const { sourceInterfaces } = this.settings;
    return sourceInterfaces.includes('any') || sourceInterfaces.includes(iface);
  }

  claims(iface: string): boolean {
    const { port, precedesAdministration = true } = this.settings;
    if (!this.listensOn(iface)) return false;
    return precedesAdministration || this.deps.neighbour?.servesAdministration(iface, port) !== true;
  }

  closeEverything(): void {
    this.sessions.closeAll();
    this.tunnels.closeAll();
    this.logins.clear();
    this.challenges.clear();
  }

  isListening(): boolean { return this.session !== null; }

  port(): number { return this.settings.port; }

  vdom(): string { return this.settings.vdom ?? 'root'; }

  rules(): readonly SslVpnAuthenticationRule[] { return this.settings.rules; }

  admitsSource(iface: string, matchesAddress: (names: readonly string[]) => boolean): boolean {
    const { sourceAddresses = [], sourceAddressNegated = false } = this.settings;
    if (!this.listensOn(iface)) return false;
    return sourceAddresses.length === 0 || matchesAddress(sourceAddresses) !== sourceAddressNegated;
  }

  async authenticate(address: string, credentials: PortalCredentials): Promise<PortalOutcome> {
    return (await this.admit(address, credentials)).outcome;
  }

  private async admit(address: string, credentials: PortalCredentials): Promise<Admission> {
    const user = credentials.username;
    const local = this.deps.groupsOf(user, address);
    const declared = this.entitlementOf(user, local);
    const refused: Admission = { outcome: { ok: false, reason: 'no-such-user' }, group: '', portal: '' };
    if (declared === null && local.length > 0) return refused;
    if (this.settings.rules.length === 0 && this.policyReach().length === 0) return refused;
    const outcome = await this.deps.authenticate(address, credentials);
    if (!outcome.ok) return { ...refused, outcome };
    const granted = declared ?? this.entitlementOf(user, outcome.groups);
    return granted === null ? refused : { outcome, ...granted };
  }

  private entitlementOf(user: string, groups: readonly string[]): { group: string; portal: string } | null {
    for (const rule of this.settings.rules) {
      const group = rule.groups.find((name) => groups.includes(name));
      if (group !== undefined || rule.users.includes(user)) return { group: group ?? groups[0] ?? '', portal: rule.portal };
    }
    for (const policy of this.policyReach()) {
      const group = policy.groups.find((name) => groups.includes(name));
      if (group !== undefined || policy.users.includes(user)) return { group: group ?? groups[0] ?? '', portal: this.settings.defaultPortal ?? '' };
    }
    return null;
  }

  private policyReach(): readonly SslVpnPolicyReach[] { return this.deps.policies?.(this.vdom()) ?? []; }

  private respond(request: HttpMessage, peer?: Http1Peer): HttpMessage | Promise<HttpMessage> {
    const path = (request.target ?? '/').split('?')[0];
    if (request.kind !== 'request' || request.method === 'GET') return this.page(path, request, peer);
    return this.logIn(submittedForm(request), peer?.ip ?? NO_ADDRESS);
  }

  private page(path: string, request: HttpMessage, peer?: Http1Peer): HttpMessage {
    const login = this.loginOf(request, peer);
    if (path === '/remote/logout') {
      if (login !== null) this.sessions.end(login.session);
      const response = htmlResponse(200, 'OK', loginPage());
      response.headers.append('Set-Cookie', `${COOKIE_NAME}=; path=/; expires=Sun, 11 Mar 1984 12:00:00 GMT; secure`);
      return response;
    }
    if (path === '/remote/fortisslvpn_xml') return this.configurationFor(login);
    if (path === '/remote/index' || path === '/remote/fortisslvpn') {
      return login === null ? htmlResponse(403, 'Forbidden', deniedPage()) : htmlResponse(200, 'OK', portalPage());
    }
    return htmlResponse(200, 'OK', loginPage());
  }

  private async logIn(form: ReadonlyMap<string, string>, address: string): Promise<HttpMessage> {
    const username = form.get('username') ?? '';
    const scripted = form.get('ajax') === '1' || form.has('code');
    const challenge = this.takeChallenge(form.get('magic'), address);
    const credentials: PortalCredentials = challenge === undefined
      ? {
        username, password: form.get('credential') ?? form.get('password') ?? '',
        ...(form.has('token_code') ? { token: form.get('token_code') } : {}),
      }
      : { ...challenge.credentials, token: form.get('code') ?? '' };
    if (this.guard.blocks(address)) return this.deny(username, address);
    const { outcome, group, portal } = await this.admit(address, credentials);
    if ('reason' in outcome && outcome.reason === 'token-required') {
      return scripted
        ? this.askForToken(credentials, address)
        : htmlResponse(200, 'OK', tokenPage(credentials.username, credentials.password));
    }
    if (!outcome.ok || !this.mayOpenAnother(outcome.user, portal)) {
      if (!outcome.ok) this.guard.noteFailure(address);
      return this.deny(username, address);
    }
    this.guard.noteSuccess(address);
    const login = this.openLogin(outcome.user, outcome.groups, group, portal, address);
    const response = htmlResponse(200, 'OK', welcomePage(outcome.user));
    response.headers.append('Set-Cookie',
      `${COOKIE_NAME}=${login.cookie}; path=/; secure${this.settings.httpOnlyCookie === false ? '' : '; httponly'}`);
    return response;
  }

  private deny(user: string, remoteIp: string): HttpMessage {
    this.log(SSL_VPN_MESSAGES.loginFailed, { remoteIp, user });
    return htmlResponse(401, 'Authorization Required', deniedPage());
  }

  private mayOpenAnother(user: string, portal: string): boolean {
    return this.profiles.get(portal)?.limitUserLogins !== true
      || !this.sessions.list().some((session) => session.user === user);
  }

  private askForToken(credentials: PortalCredentials, sourceIp: string): HttpMessage {
    const magic = sessionToken(4);
    this.challenges.set(magic, { credentials, sourceIp });
    return htmlResponse(200, 'OK',
      `ret=2,reqid=${randomUint32()},polid=0,grp=,portal=,magic=${magic},peer=,tokeninfo=,chal_msg=`);
  }

  private takeChallenge(magic: string | undefined, address: string): PendingChallenge | undefined {
    if (magic === undefined) return undefined;
    const pending = this.challenges.get(magic);
    this.challenges.delete(magic);
    return pending?.sourceIp === address ? pending : undefined;
  }

  private openLogin(user: string, groups: readonly string[], group: string, portal: string, sourceIp: string): Login {
    const session = this.sessions.open({ user, group, sourceIp, mode: 'web' });
    const login: Login = {
      cookie: sessionToken(32), user, groups, group, portal, sourceIp, tunnelId: randomUint32(), session, address: null,
    };
    this.logins.set(login.cookie, login);
    this.log(SSL_VPN_MESSAGES.userUp, this.factsOf(login));
    this.armExpiry();
    return login;
  }

  private loginOf(request: HttpMessage, peer?: Http1Peer): Login | null {
    this.sessions.prune();
    const cookie = new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]+)`).exec(request.headers.get('Cookie') ?? '')?.[1];
    const login = cookie === undefined ? undefined : this.logins.get(cookie);
    if (login === undefined) return null;
    if (this.settings.checksSourceIp !== false && peer?.ip !== login.sourceIp) return null;
    this.sessions.noteActivity(login.session);
    return login;
  }

  private forgetLoginOf(session: SslVpnSession): void {
    const login = [...this.logins.values()].find((held) => held.session === session);
    if (login === undefined) return;
    this.logins.delete(login.cookie);
    if (login.address !== null) this.tunnels.release(login.address);
    this.log(SSL_VPN_MESSAGES.userDown, { ...this.factsOf(login), duration: this.sessions.durationOf(session) });
  }

  private tunnelProfileOf(login: Login | null): SslVpnPortalProfile | null {
    const profile = login === null ? undefined : this.profiles.get(login.portal);
    return profile?.tunnelMode === true && profile.ipMode === 'range' ? profile : null;
  }

  private addressFor(login: Login, profile: SslVpnPortalProfile): string | null {
    const pools = profile.ipPools.length > 0 ? profile.ipPools : this.settings.tunnelIpPools ?? [];
    const ranges = this.deps.addressRanges?.(this.vdom(), pools) ?? [];
    login.address ??= this.tunnels.lease(ranges, this.settings.addressAssignment ?? 'first-available');
    return login.address;
  }

  private configurationFor(login: Login | null): HttpMessage {
    const profile = this.tunnelProfileOf(login);
    const address = login === null || profile === null ? null : this.addressFor(login, profile);
    if (login === null || profile === null || address === null) return htmlResponse(403, 'Forbidden', deniedPage());
    const response = htmlResponse(200, 'OK', tunnelConfiguration({
      checksSourceIp: this.settings.checksSourceIp !== false,
      profile,
      address,
      dnsServers: this.dnsServersOf(profile),
      dnsSuffix: profile.dnsSuffix || this.settings.dnsSuffix || '',
      splitRoutes: this.splitRoutesOf(login, profile),
      idleTimeout: this.sessions.getIdleTimeout(),
      authTimeout: this.sessions.getAuthTimeout(),
    }));
    response.headers.set('Content-Type', 'application/xml');
    return response;
  }

  private dnsServersOf(profile: SslVpnPortalProfile): readonly string[] {
    const chosen = (servers: readonly string[]): readonly string[] => servers.filter((server) => server !== NO_ADDRESS);
    const own = chosen(profile.dnsServers);
    return own.length > 0 ? own : chosen(this.settings.dnsServers ?? []);
  }

  private splitRoutesOf(login: Login, profile: SslVpnPortalProfile): readonly SplitRoute[] {
    if (!profile.splitTunneling) return [];
    const names = profile.splitAddresses.length > 0 ? profile.splitAddresses
      : this.policyReach().filter((policy) => this.concerns(policy, login)).flatMap((policy) => policy.destinations);
    const ranges = [...new Set(this.deps.addressRanges?.(this.vdom(), names) ?? [])];
    return ranges.map((range) => {
      const [first, last = first] = range.split('-');
      return { first, last };
    }).filter(({ first, last }) => !(first === NO_ADDRESS && last === '255.255.255.255'));
  }

  private concerns(policy: SslVpnPolicyReach, login: Login): boolean {
    return policy.users.includes(login.user) || policy.groups.some((group) => login.groups.includes(group));
  }

  private takeOver(request: HttpMessage, peer: Http1Peer, stream: HttpsByteStream): ((bytes: Uint8Array) => void) | null {
    if ((request.target ?? '').split('?')[0] !== '/remote/sslvpn-tunnel') return null;
    const login = this.loginOf(request, peer);
    const profile = this.tunnelProfileOf(login);
    const address = login === null || profile === null ? null : this.addressFor(login, profile);
    if (login === null || profile === null || address === null) return null;
    return this.tunnels.open(
      { user: login.user, groups: login.groups, group: login.group, sourceIp: login.sourceIp, address, routed: this.settings.createsClientRoutes !== false },
      stream, this.dnsServersOf(profile), login.session, {
        up: () => {
          this.log(SSL_VPN_MESSAGES.sessionUp, { ...this.factsOf(login), tunnelIp: address });
          this.armExpiry();
        },
        down: (session) => this.log(SSL_VPN_MESSAGES.sessionDown, {
          ...this.factsOf(login), tunnelIp: address, duration: this.sessions.durationOf(session),
          bytesSent: session.bytesSent, bytesReceived: session.bytesReceived,
        }),
      });
  }

  private factsOf(login: Login): SslVpnLogFacts {
    return { remoteIp: login.sourceIp, user: login.user, group: login.group === '' ? undefined : login.group, tunnelId: login.tunnelId };
  }

  private log(message: (typeof SSL_VPN_MESSAGES)[keyof typeof SSL_VPN_MESSAGES], facts: SslVpnLogFacts): void {
    this.deps.log?.(this.vdom(), sslVpnLog(this.now(), message, facts));
  }

  private now(): number { return this.deps.now?.() ?? 0; }

  private armExpiry(): void {
    const scheduler = this.deps.scheduler?.();
    if (scheduler === undefined) return;
    if (this.expiry !== null) scheduler.clear(this.expiry);
    this.expiry = null;
    const delay = this.sessions.nextExpiryInMs();
    if (delay === null) return;
    this.expiry = scheduler.setTimeout(() => {
      this.expiry = null;
      this.sessions.prune();
      this.armExpiry();
    }, delay + 1000);
  }
}

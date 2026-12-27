import { Http1ServerSession, type Http1Peer } from '../../../http/http1/Http1ServerSession';
import { createResponse, type HttpMessage } from '../../../http/semantics/types';
import type { TcpStack } from '../../../tcp/TcpStack';
import type { FirewallLogDraft } from '../logging/FirewallLogStore';
import type { IdentityTable, IdentitySource } from '../identity/IdentityTable';
import { DEFAULT_AUTH_TIMEOUT_SEC } from '../identity/IdentityTable';
import type { RemoteIdentity, UserDirectory } from '../identity/UserDirectory';

export const AUTH_PORTAL_PORT = 1000;
export const AUTH_PORTAL_HTTPS_PORT = 1003;
export const DISCLAIMER_USER = '(disclaimer)';

export interface RemoteAuthOutcome {
  readonly accepted: boolean;
  readonly server?: string;
  readonly source?: IdentitySource;
  readonly groups?: readonly string[];
}

export interface AuthenticationAttempt {
  readonly address: string;
  readonly user: string;
  readonly succeeded: boolean;
  readonly groups: readonly string[];
  readonly reason?: string;
}

export interface AuthPortalDeps {
  readonly tcp: TcpStack;
  readonly now: () => number;
  readonly directory: (vdom?: string) => UserDirectory;
  readonly identities: (vdom?: string) => IdentityTable;
  readonly vdomOfAddress: (address: string) => string;
  readonly remoteAuthenticate: (
    vdom: string, server: string, user: string, password: string,
  ) => Promise<RemoteAuthOutcome>;
  readonly deliverSecondFactorCode?: (vdom: string, recipient: string, code: string) => Promise<boolean>;
  readonly onAuthentication?: (vdom: string, attempt: AuthenticationAttempt) => void;
}

export interface PortalCredentials {
  readonly username: string;
  readonly password: string;
  readonly token?: string;
}

export type PortalOutcome =
  | { readonly ok: true; readonly user: string; readonly groups: readonly string[] }
  | { readonly ok: false; readonly reason: 'no-such-user' | 'bad-password' | 'no-server' | 'token-required' | 'bad-token' | 'no-second-factor-channel' };

export interface VerifiedUser {
  readonly source: IdentitySource;
  readonly groups: readonly string[];
  readonly remote?: RemoteIdentity;
}

export class AuthPortal {
  private session: Http1ServerSession | null = null;
  private timeoutSec = DEFAULT_AUTH_TIMEOUT_SEC;

  constructor(private readonly deps: AuthPortalDeps) {}

  start(port: number = AUTH_PORTAL_PORT): boolean {
    if (this.session) return true;

    this.session = new Http1ServerSession(
      this.deps.tcp, port, (request, peer) => this.respond(request, peer));
    try {
      this.session.start({ processName: 'httpsd', pid: 0 });
    } catch {
      this.session = null;
      return false;
    }
    return true;
  }

  stop(): void {
    this.session?.stop();
    this.session = null;
  }

  isListening(): boolean { return this.session !== null; }

  setTimeoutSeconds(seconds: number): void { this.timeoutSec = seconds; }

  getTimeoutSeconds(): number { return this.timeoutSec; }

  async authenticate(
    address: string, credentials: PortalCredentials, policyId?: string,
  ): Promise<PortalOutcome> {
    const verified = await this.verify(address, credentials);
    if ('refusal' in verified) return verified.refusal;
    return this.admit(address, credentials.username, verified.source, verified.remote, policyId);
  }

  async verify(address: string, credentials: PortalCredentials): Promise<VerifiedUser | { readonly refusal: PortalOutcome }> {
    const vdom = this.deps.vdomOfAddress(address);
    const directory = this.deps.directory(vdom);
    const route = directory.authenticationRouteOf(credentials.username);
    if (!route) return this.verifyUndeclared(address, vdom, directory, credentials);

    if (route.source === 'local') {
      if (directory.requiresSecondFactor(credentials.username)) {
        const second = await this.secondFactor(vdom, address, directory, credentials);
        if (second !== null) return { refusal: second };
      } else if (!directory.authenticateLocal(credentials.username, credentials.password)) {
        this.reportFailure(vdom, address, credentials.username);
        return { refusal: { ok: false, reason: 'bad-password' } };
      }
      return { source: 'local', groups: directory.groupsOf(credentials.username) };
    }

    if (route.server === undefined) return { refusal: { ok: false, reason: 'no-server' } };

    const outcome = await this.deps.remoteAuthenticate(
      vdom, route.server, credentials.username, credentials.password);
    if (!outcome.accepted) {
      this.reportFailure(vdom, address, credentials.username);
      return { refusal: { ok: false, reason: 'bad-password' } };
    }

    return this.verifiedRemotely(directory, credentials.username, route.source, { server: route.server, groups: outcome.groups ?? [] });
  }

  private verifiedRemotely(directory: UserDirectory, user: string, source: IdentitySource, remote: RemoteIdentity): VerifiedUser {
    return { source, remote, groups: directory.groupsOf(user, remote) };
  }

  private async verifyUndeclared(
    address: string, vdom: string, directory: UserDirectory, credentials: PortalCredentials,
  ): Promise<VerifiedUser | { readonly refusal: PortalOutcome }> {
    if (directory.getUser(credentials.username) !== undefined) return { refusal: { ok: false, reason: 'no-such-user' } };
    const servers = directory.groupServers();
    if (servers.length === 0) return { refusal: { ok: false, reason: 'no-such-user' } };
    for (const server of servers) {
      const outcome = await this.deps.remoteAuthenticate(vdom, server, credentials.username, credentials.password);
      if (!outcome.accepted || outcome.source === undefined) continue;
      return this.verifiedRemotely(directory, credentials.username, outcome.source, { server, groups: outcome.groups ?? [] });
    }
    this.reportFailure(vdom, address, credentials.username);
    return { refusal: { ok: false, reason: 'bad-password' } };
  }

  private async secondFactor(
    vdom: string, address: string, directory: UserDirectory, credentials: PortalCredentials,
  ): Promise<PortalOutcome | null> {
    const { username, password, token } = credentials;
    if (token !== undefined && token !== '') {
      if (directory.authenticateLocal(username, password, token)) return null;
      this.reportFailure(vdom, address, username);
      return { ok: false, reason: 'bad-token' };
    }
    if (!directory.passwordMatches(username, password)) {
      this.reportFailure(vdom, address, username);
      return { ok: false, reason: 'bad-password' };
    }
    const challenge = directory.challengeFor(username);
    if (challenge.kind === 'token') return { ok: false, reason: 'token-required' };
    if (challenge.kind === 'email') {
      const sent = await (this.deps.deliverSecondFactorCode?.(vdom, challenge.recipient, challenge.code) ?? Promise.resolve(false));
      if (!sent) {
        this.reportFailure(vdom, address, username, `the authentication code could not be mailed to ${challenge.recipient}`);
        return { ok: false, reason: 'no-second-factor-channel' };
      }
      return { ok: false, reason: 'token-required' };
    }
    this.reportFailure(vdom, address, username, 'two-factor unavailable');
    return { ok: false, reason: 'no-second-factor-channel' };
  }

  private admit(
    address: string, user: string, source: IdentitySource,
    remote: RemoteIdentity | undefined, policyId?: string,
  ): PortalOutcome {
    const vdom = this.deps.vdomOfAddress(address);
    const directory = this.deps.directory(vdom);
    const groups = directory.groupsOf(user, remote);
    const timeout = directory.authTimeoutSecondsFor(groups, this.timeoutSec);

    this.deps.identities(vdom).bind({
      address, user, source, server: remote?.server, groups,
      groupIds: directory.groupIdsOf(groups),
      policyId,
      timeoutSec: timeout,
    });

    this.deps.onAuthentication?.(vdom, { address, user, succeeded: true, groups });
    return { ok: true, user, groups };
  }

  acceptDisclaimer(address: string): void {
    const vdom = this.deps.vdomOfAddress(address);
    this.deps.identities(vdom).bind({
      address, user: DISCLAIMER_USER, source: 'local', groups: [], timeoutSec: this.timeoutSec,
    });
    this.deps.onAuthentication?.(vdom, { address, user: DISCLAIMER_USER, succeeded: true, groups: [] });
  }

  private reportFailure(vdom: string, address: string, user: string, reason?: string): void {
    this.deps.onAuthentication?.(vdom, { address, user, succeeded: false, groups: [], reason });
  }

  private async respond(request: HttpMessage, peer?: Http1Peer): Promise<HttpMessage> {
    const address = peer?.ip ?? '0.0.0.0';

    if (request.kind !== 'request' || request.method === 'GET') {
      return htmlResponse(200, 'OK', loginPage());
    }

    const submitted = submittedForm(request);
    if (submitted.get('action') === 'accept') {
      this.acceptDisclaimer(address);
      return htmlResponse(200, 'OK', welcomePage('(disclaimer)'));
    }
    const username = submitted.get('username') ?? '';
    const password = submitted.get('password') ?? '';
    const token = submitted.get('token_code');
    const outcome = await this.authenticate(address, { username, password, ...(token !== undefined ? { token } : {}) });

    if ('reason' in outcome && outcome.reason === 'token-required') return htmlResponse(200, 'OK', tokenPage(username, password));
    if (!outcome.ok) return htmlResponse(401, 'Authorization Required', deniedPage());
    return htmlResponse(200, 'OK', welcomePage(outcome.user));
  }
}

function bodyText(message: HttpMessage): string {
  if (!message.body) return '';
  return Array.from(message.body).map(byte => String.fromCharCode(byte)).join('');
}

export function submittedForm(request: HttpMessage): Map<string, string> {
  return parseForm(bodyText(request));
}

export function parseForm(body: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const pair of body.split('&')) {
    if (pair.length === 0) continue;
    const at = pair.indexOf('=');
    if (at < 0) continue;
    out.set(decodeURIComponent(pair.slice(0, at)), decodeURIComponent(pair.slice(at + 1)));
  }
  return out;
}

export function htmlResponse(status: number, reason: string, html: string): HttpMessage {
  const response = createResponse(status, reason);
  response.headers.set('Content-Type', 'text/html');
  response.headers.set('Content-Length', String(html.length));
  response.body = new Uint8Array([...html].map(character => character.charCodeAt(0)));
  return response;
}

export function loginPage(): string {
  return '<html><head><title>Firewall Authentication</title></head>'
    + '<body><h1>Firewall Authentication</h1>'
    + '<form method="POST" action="/">'
    + '<p>Username: <input type="text" name="username"></p>'
    + '<p>Password: <input type="password" name="password"></p>'
    + '<p><input type="submit" value="Continue"></p>'
    + '</form>'
    + '<form method="POST" action="/"><input type="hidden" name="action" value="accept">'
    + '<p><input type="submit" value="I accept the disclaimer"></p>'
    + '</form></body></html>';
}

export function tokenPage(username: string, password: string): string {
  return '<html><head><title>Firewall Authentication</title></head>'
    + '<body><h1>Firewall Authentication</h1><p>Enter the authentication code.</p>'
    + '<form method="POST" action="/">'
    + `<input type="hidden" name="username" value="${username}">`
    + `<input type="hidden" name="password" value="${password}">`
    + '<p>Token Code: <input type="text" name="token_code"></p>'
    + '<p><input type="submit" value="Continue"></p></form></body></html>';
}

export function welcomePage(user: string): string {
  return '<html><head><title>Firewall Authentication</title></head>'
    + `<body><h1>Authentication successful</h1><p>Welcome, ${user}.</p>`
    + '</body></html>';
}

export function deniedPage(): string {
  return '<html><head><title>Firewall Authentication</title></head>'
    + '<body><h1>Authentication failed</h1>'
    + '<p>Firewall authentication failed. Please try again.</p>'
    + '</body></html>';
}

export interface AuthPortalBuild {
  readonly tcp: TcpStack;
  readonly now: () => number;
  readonly vdom: (name?: string) => {
    users: UserDirectory;
    identities: IdentityTable;
    logs: { append(draft: unknown): unknown };
  };
  readonly vdomOfClient: (address: string) => string;
  readonly remoteAuthenticate: (
    vdom: string, server: string, user: string, password: string,
  ) => Promise<RemoteAuthOutcome>;
  readonly deliverSecondFactorCode?: (vdom: string, recipient: string, code: string) => Promise<boolean>;
}

function authenticationLog(attempt: AuthenticationAttempt, at: number): FirewallLogDraft {
  const { address, user, succeeded, groups, reason } = attempt;
  return {
    at, type: 'event', subtype: 'user', level: 'notice',
    id: succeeded ? '0102043008' : '0102043009',
    fields: {
      logdesc: succeeded ? 'Authentication success' : 'Authentication failed',
      srcip: address, user, group: groups.length === 0 ? 'N/A' : groups.join(','),
      authproto: `HTTP(${address})`, action: 'authentication',
      status: succeeded ? 'success' : 'failure', reason: reason ?? 'N/A',
      msg: `User ${user} ${succeeded ? 'succeeded' : 'failed'} in authentication`,
    },
  };
}

export function buildAuthPortal(build: AuthPortalBuild): AuthPortal {
  return new AuthPortal({
    tcp: build.tcp,
    now: build.now,
    directory: (vdom) => build.vdom(vdom).users,
    identities: (vdom) => build.vdom(vdom).identities,
    vdomOfAddress: build.vdomOfClient,
    remoteAuthenticate: build.remoteAuthenticate,
    ...(build.deliverSecondFactorCode ? { deliverSecondFactorCode: build.deliverSecondFactorCode } : {}),
    onAuthentication: (vdom, attempt) => build.vdom(vdom).logs.append(authenticationLog(attempt, build.now())),
  });
}

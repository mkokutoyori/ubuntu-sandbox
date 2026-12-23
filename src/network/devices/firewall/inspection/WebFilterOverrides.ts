import { Http1ServerSession, type Http1Peer } from '../../../http/http1/Http1ServerSession';
import { HttpsServerSession } from '../../../http/https/HttpsServerSession';
import { createResponse, type HttpMessage } from '../../../http/semantics/types';
import type { TcpStack } from '../../../tcp/TcpStack';
import { randomHex } from '../../../tls/legacy/LegacyHandshake';
import { deniedPage, htmlResponse, submittedForm, type PortalCredentials, type PortalOutcome } from '../auth/AuthPortal';
import type { SslVpnServerCertificate } from '../vpn/SslVpnPortal';
import type { CategoryRemedy, UtmVerdict } from './ContentInspector';

export interface WebFilterOverrideSettings {
  readonly warningPort: number;
  readonly httpPort: number;
  readonly httpsPort: number;
  readonly secure: boolean;
  readonly closed: boolean;
}

export const WEB_FILTER_OVERRIDE_DEFAULTS: WebFilterOverrideSettings = Object.freeze({
  warningPort: 8020, httpPort: 8008, httpsPort: 8010, secure: true, closed: false,
});

export interface WebFilterOverrideDeps {
  readonly tcp: () => TcpStack;
  readonly now: () => number;
  readonly certificate: () => SslVpnServerCertificate | undefined;
  readonly authenticate: (address: string, credentials: PortalCredentials) => Promise<PortalOutcome>;
}

interface PendingOverride {
  readonly client: string;
  readonly grant: string;
  readonly target: string;
  readonly remedy: CategoryRemedy;
}

interface OverrideListener {
  readonly port: number;
  readonly secure: boolean;
  stop(): void;
}

const TOKEN_BYTES = 8;

export class WebFilterOverrides {
  private settings = WEB_FILTER_OVERRIDE_DEFAULTS;
  private readonly granted = new Map<string, number>();
  private readonly pending = new Map<string, PendingOverride>();
  private listeners: OverrideListener[] = [];

  constructor(private readonly deps: WebFilterOverrideDeps) {}

  configure(settings: WebFilterOverrideSettings): void {
    this.settings = settings;
    this.listeners.forEach(listener => listener.stop());
    this.listeners = [];
  }

  settle(verdict: UtmVerdict, client: string, portalAddress: string | undefined, scheme: 'http' | 'https'): UtmVerdict {
    const { remedy } = verdict;
    if (remedy === undefined) return verdict;
    const grant = [client, verdict.profile, remedy.action, remedy.prompt === 'per-domain' ? verdict.host : verdict.category].join('|');
    if ((this.granted.get(grant) ?? 0) > this.deps.now()) return Object.freeze({ ...verdict, blocked: false });
    if (this.settings.closed || portalAddress === undefined) return verdict;

    const port = this.portFor(remedy);
    if (!this.listen(port)) return verdict;
    const token = randomHex(TOKEN_BYTES);
    this.pending.set(token, { client, grant, remedy, target: `${scheme}://${verdict.url ?? verdict.host}` });
    return Object.freeze({ ...verdict, proceedLink: `${this.settings.secure ? 'https' : 'http'}://${portalAddress}:${port}/${token}` });
  }

  private portFor(remedy: CategoryRemedy): number {
    if (remedy.action === 'warning') return this.settings.warningPort;
    return this.settings.secure ? this.settings.httpsPort : this.settings.httpPort;
  }

  private listen(port: number): boolean {
    const { secure } = this.settings;
    if (this.listeners.some(listener => listener.port === port)) return true;
    const material = secure ? this.deps.certificate() : undefined;
    if (secure && material === undefined) return false;
    const handler = (request: HttpMessage, peer?: Http1Peer) => this.respond(request, peer);
    const session = material === undefined
      ? new Http1ServerSession(this.deps.tcp(), port, handler)
      : new HttpsServerSession(this.deps.tcp(), port, { serverCert: material.certificate, serverPrivateKey: material.privateKey }, handler);
    try {
      session.start({ processName: 'wad', pid: 0 });
    } catch {
      return false;
    }
    this.listeners.push({ port, secure, stop: () => { session.stop(); } });
    return true;
  }

  private async respond(request: HttpMessage, peer?: Http1Peer): Promise<HttpMessage> {
    const token = request.kind === 'request' ? request.target.replace(/^\//, '') : '';
    const override = this.pending.get(token);
    if (request.kind !== 'request' || override === undefined || override.client !== peer?.ip) return htmlResponse(403, 'Forbidden', deniedPage());
    if (override.remedy.action === 'warning') return this.grant(token, override);
    if (request.method !== 'POST') return htmlResponse(200, 'OK', authenticationPage(token));

    const submitted = submittedForm(request);
    const outcome = await this.deps.authenticate(override.client, {
      username: submitted.get('username') ?? '', password: submitted.get('password') ?? '',
    });
    const admitted = outcome.ok && override.remedy.groups.some(group => outcome.groups.includes(group));
    return admitted ? this.grant(token, override) : htmlResponse(401, 'Authorization Required', deniedPage());
  }

  private grant(token: string, override: PendingOverride): HttpMessage {
    this.pending.delete(token);
    this.granted.set(override.grant, this.deps.now() + override.remedy.durationSec * 1000);
    const response = createResponse(303, 'See Other');
    response.headers.set('Location', override.target);
    response.headers.set('Content-Type', 'text/html');
    response.headers.set('Content-Length', '0');
    response.headers.set('Connection', 'close');
    return response;
  }
}

function authenticationPage(token: string): string {
  return '<html><head><title>Web Filter Block Override</title></head><body><h1>Web Filter Block Override</h1>'
    + `<form method="POST" action="/${token}">`
    + '<p>Username: <input type="text" name="username"></p>'
    + '<p>Password: <input type="password" name="password"></p>'
    + '<p><input type="submit" value="Continue"></p>'
    + '</form></body></html>';
}

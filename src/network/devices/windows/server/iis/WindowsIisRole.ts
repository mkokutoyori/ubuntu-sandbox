/**
 * WindowsIisRole — the "Web Server (IIS)" Windows role, minimal scope
 * (PRD-Windows-Server.md §5 P11): `W3SVC` + a "Default Web Site" (and any
 * additional `New-Website` sites) each listening on their own real TCP
 * port, serving files from a physical path (`C:\inetpub\wwwroot` by
 * default) with real HTTP status/header semantics (200/404, `Server:
 * Microsoft-IIS/10.0`, `Content-Type`). No app pools, no HTTPS/TLS, no
 * ASP.NET — PRD §2.2 explicitly scopes "IIS avancé" out.
 *
 * Wire convention: migrated by `PRD-HTTP.md` §5 P12 from a JSON-PDU stand-in
 * onto real RFC 9112 framing (`Http1ServerSession`) — one server instance
 * per started site, matching that site's own listening port.
 */

import type { EndHost } from '@/network/devices/EndHost';
import type { ListenerIdentity } from '@/network/tcp/ListenerSocketSink';
import type { WindowsFileSystem } from '@/network/devices/windows/WindowsFileSystem';
import type { StoredCertEntry, WindowsCertStore } from '@/network/devices/windows/CertStore';
import { contentTypeForPath } from '@/network/http/HttpTypes';
import { Http1ServerSession, type Http1Peer } from '@/network/http/http1/Http1ServerSession';
import { HttpsServerSession, type HttpsServerConfig } from '@/network/http/https/HttpsServerSession';
import { buildHttpsServerConfig } from './IisHttpsBinding';
import { createResponse, type HttpMessage } from '@/network/http/semantics/types';
import {
  bindingInfo, bindingInformation, defaultBinding, mostSpecific, parseBinding, sameEndpoint,
  type IisBinding, type IisBindingInfo, type IisProtocol,
} from './IisBindings';
import { httpSysError } from '@/network/http/semantics/httpSys';
import { binaryStringToBytes } from '@/crypto/encoding';

export interface IisOpResult { ok: boolean; message: string }
export interface WebsiteInfo {
  id: number; name: string; physicalPath: string; port: number; state: 'Started' | 'Stopped';
  bindings: IisBindingInfo[]; applicationPool: string;
  authentication?: Record<string, IisAuthSettings>;
}

export type SavedWebsite = Omit<WebsiteInfo, 'id' | 'bindings'> & {
  id?: number; bindings?: IisBindingInfo[]; httpsPort?: number; certificateThumbprint?: string;
};

/**
 * App pool (PRD-Windows-Server-Advanced.md §5 P15, §2.1.14) — purely
 * process/isolation metadata (identity, recycling, worker count): this
 * simulator never executes real .NET application code in any app pool,
 * matching the already-established convention for simulated Oracle
 * PL/SQL.
 */
export type AppPoolIdentityType = 'ApplicationPoolIdentity' | 'NetworkService' | 'LocalService' | 'LocalSystem';
export interface AppPoolInfo {
  name: string;
  state: 'Started' | 'Stopped';
  managedRuntimeVersion: string;
  identityType: AppPoolIdentityType;
  periodicRestartMinutes: number;
  workerProcessCount: number;
  recycleCount: number;
}
export interface NewAppPoolOptions {
  managedRuntimeVersion?: string;
  identityType?: AppPoolIdentityType;
  periodicRestartMinutes?: number;
  workerProcessCount?: number;
}

/** A static registry of the IIS modules already relevant to this role's own request pipeline — no dynamic third-party module loading. */
export interface WebModuleInfo { name: string; type: string }
const GLOBAL_MODULES: readonly WebModuleInfo[] = [
  { name: 'StaticFileModule', type: 'IIS.WebServer.StaticContent' },
  { name: 'DefaultDocumentModule', type: 'IIS.WebServer.Common' },
  { name: 'HttpErrorsModule', type: 'IIS.WebServer.HttpErrors' },
] as const;

const DEFAULT_APP_POOL = 'DefaultAppPool';

const IIS_SERVER_HEADER = 'Microsoft-IIS/10.0';
const STATIC_ALLOWED_METHODS = 'GET, HEAD, OPTIONS, TRACE';
const DEFAULT_SITE_NAME = 'Default Web Site';
const DEFAULT_PHYSICAL_PATH = 'C:\\inetpub\\wwwroot';
const DEFAULT_DOCUMENT = 'iisstart.htm';
const DEFAULT_PAGE = '<html><head><title>IIS Windows Server</title></head><body><h1>IIS Windows Server</h1><p>This is the default web site.</p></body></html>';


export type IisAuthScheme = 'anonymous' | 'basic';
export type IisAuthSettings = { anonymous?: boolean; basic?: boolean };

interface SiteState {
  readonly id: number;
  readonly name: string;
  readonly physicalPath: string;
  readonly applicationPool: string;
  state: 'Started' | 'Stopped';
  bindings: IisBinding[];
  authentication?: Map<string, IisAuthSettings>;
}

const DEFAULT_DOCUMENTS: readonly string[] = ['Default.htm', 'index.htm', 'index.html', 'iisstart.htm'];

function normalizeAuthPath(path: string): string {
  const trimmed = path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  return trimmed === '' ? '/' : `/${trimmed}`;
}

export interface IisStateDelta {
  sites: SavedWebsite[];
  removedSites: string[];
  appPools: AppPoolInfo[];
  removedAppPools: string[];
}

interface Endpoint { stop(): void }
interface BoundSite { readonly site: SiteState; readonly binding: IisBinding }

const siteMissing = (cmdlet: string, name: string): IisOpResult => ({ ok: false, message: `${cmdlet} : A website named "${name}" does not exist.` });
const DONE: IisOpResult = { ok: true, message: '' };
const NAME_IN_USE = 'Cannot create a file when that file already exists. (Exception from HRESULT: 0x800700B7)';
const NO_SUCH_CERTIFICATE = 'A specified logon session does not exist. It may already have been terminated. (Exception from HRESULT: 0x80070520)';

function savedBindings(saved: SavedWebsite): IisBinding[] {
  if (saved.bindings !== undefined) return saved.bindings.flatMap(info => parseBinding(info) ?? []);
  const plain = defaultBinding('http', saved.port);
  if (saved.httpsPort === undefined) return [plain];
  return [plain, { ...defaultBinding('https', saved.httpsPort), certificateHash: saved.certificateThumbprint ?? '' }];
}

const HTTP_SYS_URL_SEGMENT_MAX_LENGTH = 260;
const HTTP_SYS_MAX_REQUEST_BYTES = 16384;

export class WindowsIisRole {
  private readonly sites = new Map<string, SiteState>();
  private readonly appPools = new Map<string, AppPoolInfo>();
  private readonly endpoints = new Map<string, Endpoint>();
  private listening = false;
  private identity: ListenerIdentity = {};

  constructor(
    private readonly host: EndHost,
    private readonly fs: WindowsFileSystem,
    private readonly certStore: WindowsCertStore,
    private readonly httpParameters: () => Readonly<Record<string, unknown>> = () => ({}),
  ) {
    this.fs.mkdirp(DEFAULT_PHYSICAL_PATH);
    const indexPath = `${DEFAULT_PHYSICAL_PATH}\\${DEFAULT_DOCUMENT}`;
    if (!this.fs.exists(indexPath)) this.fs.createFile(indexPath, DEFAULT_PAGE);
    this.appPools.set(DEFAULT_APP_POOL, this.makeAppPool(DEFAULT_APP_POOL, {}));
    this.sites.set(DEFAULT_SITE_NAME, {
      id: 1, name: DEFAULT_SITE_NAME, physicalPath: DEFAULT_PHYSICAL_PATH, state: 'Started',
      applicationPool: DEFAULT_APP_POOL, bindings: [defaultBinding('http')],
    });
  }

  start(identity: ListenerIdentity = {}): void {
    this.identity = identity;
    this.listening = true;
    this.openEndpoints();
  }

  stop(): void {
    this.listening = false;
    this.openEndpoints();
  }

  isRunning(): boolean { return [...this.sites.values()].some(s => s.state === 'Started'); }

  // ─── Sites (New-Website / Get-Website / Start-Website / Stop-Website) ──

  newWebsite(
    name: string, physicalPath: string, port: number, applicationPool: string = DEFAULT_APP_POOL, binding: IisBinding = defaultBinding('http', port),
  ): IisOpResult {
    if (this.sites.has(name)) return { ok: false, message: `New-Website : A website named "${name}" already exists.` };
    this.fs.mkdirp(physicalPath);
    this.sites.set(name, { id: this.nextId(), name, physicalPath, state: 'Stopped', applicationPool, bindings: [binding] });
    this.startSite(name);
    return DONE;
  }

  private nextId(): number {
    return Math.max(0, ...[...this.sites.values()].map(site => site.id)) + 1;
  }

  removeWebsite(name: string): IisOpResult {
    if (!this.sites.delete(name)) return siteMissing('Remove-Website', name);
    this.openEndpoints();
    return DONE;
  }

  newBinding(siteName: string, binding: IisBinding): IisOpResult {
    const site = this.sites.get(siteName);
    if (!site) return siteMissing('New-WebBinding', siteName);
    if (site.bindings.some(existing => sameEndpoint(existing, binding))) {
      return {
        ok: false,
        message: `New-WebBinding : Cannot add duplicate collection entry of type 'binding' with combined key attributes 'protocol, bindingInformation' respectively set to '${binding.protocol}, ${bindingInformation(binding)}'`,
      };
    }
    this.replaceBindings(site, [...site.bindings, binding]);
    return DONE;
  }

  removeBinding(siteName: string, binding: IisBinding): void {
    const site = this.sites.get(siteName);
    if (site) this.replaceBindings(site, site.bindings.filter(existing => !sameEndpoint(existing, binding)));
  }

  assignCertificate(siteName: string, binding: IisBinding, thumbprint: string): IisOpResult {
    const site = this.sites.get(siteName);
    if (!site) return siteMissing('Get-WebBinding', siteName);
    if (thumbprint !== '' && this.certStore.get(thumbprint) === null) return { ok: false, message: NO_SUCH_CERTIFICATE };
    this.replaceBindings(site, site.bindings.map(existing => (
      sameEndpoint(existing, binding) ? { ...existing, certificateHash: thumbprint.toUpperCase() } : existing)));
    return DONE;
  }

  private replaceBindings(site: SiteState, bindings: IisBinding[]): void {
    site.bindings = bindings;
    this.openEndpoints();
  }

  certificateBindings(): IisBinding[] {
    return [...this.sites.values()].flatMap(site => site.bindings.filter(binding => binding.certificateHash !== ''));
  }

  tlsPolicy: () => Partial<HttpsServerConfig> = () => ({});

  startSite(name: string): IisOpResult {
    const site = this.sites.get(name);
    if (!site) return siteMissing('Start-Website', name);
    if (site.state === 'Started') return DONE;
    const taken = this.boundSites().some(({ binding }) => site.bindings.some(own => sameEndpoint(own, binding)));
    if (taken) return { ok: false, message: `Start-Website : ${NAME_IN_USE}` };
    site.state = 'Started';
    this.openEndpoints();
    return DONE;
  }

  stopSite(name: string): IisOpResult {
    const site = this.sites.get(name);
    if (!site) return siteMissing('Stop-Website', name);
    site.state = 'Stopped';
    this.openEndpoints();
    return DONE;
  }

  private boundSites(): BoundSite[] {
    return [...this.sites.values()].filter(site => site.state === 'Started')
      .flatMap(site => site.bindings.map(binding => ({ site, binding })));
  }

  private boundTo(protocol: IisProtocol, port: number): BoundSite[] {
    return this.boundSites().filter(({ binding }) => binding.protocol === protocol && binding.port.value === port);
  }

  private certificateFor(port: number, localAddress?: string): StoredCertEntry | null {
    const certified = this.boundTo('https', port).filter(({ binding }) => this.certStore.get(binding.certificateHash) !== null);
    const chosen = mostSpecific(certified, localAddress, '') ?? certified[0] ?? null;
    return chosen === null ? null : this.certStore.get(chosen.binding.certificateHash);
  }

  private httpsConfig(entry: StoredCertEntry, policy: Partial<HttpsServerConfig>): HttpsServerConfig {
    return buildHttpsServerConfig(entry, policy, this.certStore.chainOf(entry.cert));
  }

  private openEndpoints(): void {
    const wanted = new Map<string, () => Endpoint>();
    for (const { binding } of this.listening ? this.boundSites() : []) {
      const { protocol, port: { value: port } } = binding;
      const answering = protocol === 'http' || this.certificateFor(port) !== null;
      wanted.set(`${protocol}:${port}:${answering}`, () => (answering ? this.serve(protocol, port) : this.refuseHandshakes(port)));
    }
    for (const [key, endpoint] of this.endpoints) {
      if (wanted.has(key)) continue;
      endpoint.stop();
      this.endpoints.delete(key);
    }
    for (const [key, open] of wanted) if (!this.endpoints.has(key)) this.endpoints.set(key, open());
  }

  private serve(protocol: IisProtocol, port: number): Endpoint {
    const stack = this.host.getTcpStack();
    const handler = (request: HttpMessage, peer?: Http1Peer): HttpMessage => this.route(protocol, port, request, peer);
    if (protocol === 'http') {
      const session = new Http1ServerSession(stack, port, handler);
      session.start(this.identity);
      return session;
    }
    const policy = this.tlsPolicy();
    const opening = this.certificateFor(port) as StoredCertEntry;
    const session = new HttpsServerSession(
      stack, port, localAddress => this.httpsConfig(this.certificateFor(port, localAddress) ?? opening, policy), handler,
    );
    session.start(this.identity);
    return session;
  }

  private refuseHandshakes(port: number): Endpoint {
    const stack = this.host.getTcpStack();
    stack.listen(port, { onAccept: socket => { socket.onData(() => socket.abort()); }, identity: this.identity });
    return { stop: () => stack.closeListener(port) };
  }

  private route(protocol: IisProtocol, port: number, request: HttpMessage, peer?: Http1Peer): HttpMessage {
    const hostName = (request.headers.get('Host') ?? '').replace(/:\d+$/, '');
    const bound = mostSpecific(this.boundTo(protocol, port), peer?.localIp, hostName);
    if (bound === null) return httpSysError(400, 'Bad Request', 'Bad Request - Invalid Hostname', 'The request hostname is invalid.');
    return this.buildResponse(bound.site, request);
  }

  /** `iisreset` — restarts every currently-running site (a site explicitly stopped via `Stop-Website` stays stopped, matching real IIS's per-site state surviving a W3SVC restart). */
  iisreset(): void {
    const running = [...this.sites.values()].filter(s => s.state === 'Started').map(s => s.name);
    for (const name of running) this.stopSite(name);
    for (const name of running) this.startSite(name);
  }

  private toInfo(s: SiteState): WebsiteInfo {
    return {
      id: s.id, name: s.name, physicalPath: s.physicalPath, port: s.bindings[0]?.port.value ?? 0, state: s.state,
      bindings: s.bindings.map(bindingInfo), applicationPool: s.applicationPool,
      ...(s.authentication === undefined ? {} : { authentication: Object.fromEntries(s.authentication) }),
    };
  }

  getWebsite(name: string): WebsiteInfo | null {
    const site = this.sites.get(name);
    return site ? this.toInfo(site) : null;
  }

  listWebsites(): WebsiteInfo[] {
    return [...this.sites.values()].map(s => this.toInfo(s));
  }

  // ─── App pools (New-WebAppPool / Get-IISAppPool) — PRD §5 P15 ─────────

  private makeAppPool(name: string, opts: NewAppPoolOptions): AppPoolInfo {
    return {
      name, state: 'Started',
      managedRuntimeVersion: opts.managedRuntimeVersion ?? 'v4.0',
      identityType: opts.identityType ?? 'ApplicationPoolIdentity',
      periodicRestartMinutes: opts.periodicRestartMinutes ?? 1740,
      workerProcessCount: opts.workerProcessCount ?? 1,
      recycleCount: 0,
    };
  }

  newAppPool(name: string, opts: NewAppPoolOptions = {}): IisOpResult {
    if (this.appPools.has(name)) return { ok: false, message: `New-WebAppPool : An application pool named "${name}" already exists.` };
    this.appPools.set(name, this.makeAppPool(name, opts));
    return { ok: true, message: '' };
  }

  removeAppPool(name: string): IisOpResult {
    if (name === DEFAULT_APP_POOL) return { ok: false, message: 'Remove-WebAppPool : The default application pool cannot be removed.' };
    if (!this.appPools.has(name)) return { ok: false, message: `Remove-WebAppPool : An application pool named "${name}" does not exist.` };
    this.appPools.delete(name);
    return { ok: true, message: '' };
  }

  startAppPool(name: string): IisOpResult {
    const pool = this.appPools.get(name);
    if (!pool) return { ok: false, message: `Start-WebAppPool : An application pool named "${name}" does not exist.` };
    pool.state = 'Started';
    return { ok: true, message: '' };
  }

  stopAppPool(name: string): IisOpResult {
    const pool = this.appPools.get(name);
    if (!pool) return { ok: false, message: `Stop-WebAppPool : An application pool named "${name}" does not exist.` };
    pool.state = 'Stopped';
    return { ok: true, message: '' };
  }

  /** `Restart-WebAppPool` — a purely cosmetic recycle: bumps `recycleCount`, no process/state actually restarts (this simulator runs no real worker process). */
  recycleAppPool(name: string): IisOpResult {
    const pool = this.appPools.get(name);
    if (!pool) return { ok: false, message: `Restart-WebAppPool : An application pool named "${name}" does not exist.` };
    pool.recycleCount += 1;
    return { ok: true, message: '' };
  }

  getAppPool(name: string): AppPoolInfo | null {
    const pool = this.appPools.get(name);
    return pool ? { ...pool } : null;
  }

  listAppPools(): AppPoolInfo[] {
    return [...this.appPools.values()].map(p => ({ ...p }));
  }

  restoreState(state: IisStateDelta): void {
    for (const name of state.removedSites) this.removeWebsite(name);
    for (const name of state.removedAppPools) this.appPools.delete(name);
    for (const pool of state.appPools) this.appPools.set(pool.name, { ...pool });
    for (const saved of state.sites) {
      this.fs.mkdirp(saved.physicalPath);
      this.sites.set(saved.name, {
        id: saved.id ?? this.sites.get(saved.name)?.id ?? this.nextId(), name: saved.name, physicalPath: saved.physicalPath,
        state: saved.state, applicationPool: saved.applicationPool, bindings: savedBindings(saved),
        ...(saved.authentication === undefined ? {} : { authentication: new Map(Object.entries(saved.authentication)) }),
      });
    }
    this.openEndpoints();
  }

  verifyCredentials: (user: string, password: string) => boolean = () => false;

  setAuthentication(siteName: string, path: string, scheme: IisAuthScheme, enabled: boolean): IisOpResult {
    const site = this.sites.get(siteName);
    if (!site) return { ok: false, message: `Set-WebConfigurationProperty : A website named "${siteName}" does not exist.` };
    const table = site.authentication ?? new Map<string, IisAuthSettings>();
    const key = normalizeAuthPath(path);
    table.set(key, { ...table.get(key), [scheme]: enabled });
    site.authentication = table;
    return { ok: true, message: '' };
  }

  getAuthentication(siteName: string, path: string, scheme: IisAuthScheme): boolean | null {
    const site = this.sites.get(siteName);
    return site ? this.effectiveAuthentication(site, normalizeAuthPath(path))[scheme] : null;
  }

  private effectiveAuthentication(site: SiteState, path: string): { anonymous: boolean; basic: boolean } {
    const effective = { anonymous: true, basic: false };
    const table = site.authentication;
    if (!table) return effective;
    const candidates = [...table.keys()]
      .filter((key) => key === '/' || path === key || path.startsWith(`${key}/`))
      .sort((a, b) => a.length - b.length);
    for (const key of candidates) {
      const settings = table.get(key) as IisAuthSettings;
      if (settings.anonymous !== undefined) effective.anonymous = settings.anonymous;
      if (settings.basic !== undefined) effective.basic = settings.basic;
    }
    return effective;
  }

  private challenge(req: HttpMessage, basic: boolean): HttpMessage {
    const res = createResponse(401, 'Unauthorized');
    res.headers.set('Server', IIS_SERVER_HEADER);
    res.headers.set('Content-Type', 'text/html');
    if (basic) res.headers.set('WWW-Authenticate', `Basic realm="${(req.headers.get('Host') ?? '').split(':')[0]}"`);
    res.body = binaryStringToBytes('<html><body><h2>401 - Unauthorized: Access is denied due to invalid credentials.</h2><h3>You do not have permission to view this directory or page using the credentials that you supplied.</h3></body></html>');
    return res;
  }

  private authorized(site: SiteState, req: HttpMessage): boolean {
    const path = normalizeAuthPath((req.target ?? '/').split('?')[0]);
    const effective = this.effectiveAuthentication(site, path);
    if (effective.anonymous) return true;
    if (!effective.basic) return false;
    const header = req.headers.get('Authorization') ?? '';
    if (!/^basic /i.test(header)) return false;
    let decoded: string;
    try {
      decoded = atob(header.slice(6).trim());
    } catch {
      return false;
    }
    const colon = decoded.indexOf(':');
    return colon > 0 && this.verifyCredentials(decoded.slice(0, colon), decoded.slice(colon + 1));
  }

  // ─── Global modules (Get-WebGlobalModule) — PRD §5 P15 ─────────────────

  listGlobalModules(): WebModuleInfo[] {
    return [...GLOBAL_MODULES];
  }

  // ─── Request handling ────────────────────────────────────────────────

  private httpSysLimit(name: string, fallback: number): number {
    const value = Number(this.httpParameters()[name]);
    return Number.isFinite(value) && value > 0 ? value : fallback;
  }

  private httpSysRefusal(req: HttpMessage): HttpMessage | null {
    const target = (req.target ?? '/').split('?')[0];
    const segmentLimit = this.httpSysLimit('UrlSegmentMaxLength', HTTP_SYS_URL_SEGMENT_MAX_LENGTH);
    if (target.split('/').some((segment) => segment.length > segmentLimit)) {
      return httpSysError(400, 'Bad Request', 'Bad Request - Invalid URL', 'The request URL is invalid.');
    }
    const requestBytes = (req.target ?? '/').length + [...req.headers.entries()].reduce((sum, [name, value]) => sum + name.length + value.length + 4, 0);
    if (requestBytes > this.httpSysLimit('MaxRequestBytes', HTTP_SYS_MAX_REQUEST_BYTES)) {
      return httpSysError(400, 'Bad Request', 'Bad Request - Request Too Long', 'The size of the request headers is too long.');
    }
    return null;
  }

  private buildResponse(site: SiteState, req: HttpMessage): HttpMessage {
    const refusal = this.httpSysRefusal(req);
    if (refusal) return refusal;
    if (!this.authorized(site, req)) {
      const path = normalizeAuthPath((req.target ?? '/').split('?')[0]);
      return this.challenge(req, this.effectiveAuthentication(site, path).basic);
    }
    const method = req.method ?? 'GET';
    if (method === 'OPTIONS') {
      const res = createResponse(200, 'OK');
      res.headers.set('Server', IIS_SERVER_HEADER);
      res.headers.set('Allow', STATIC_ALLOWED_METHODS);
      res.headers.set('Content-Length', '0');
      return res;
    }
    if (method !== 'GET' && method !== 'HEAD') {
      const res = createResponse(405, 'Method Not Allowed');
      res.headers.set('Server', IIS_SERVER_HEADER);
      res.headers.set('Allow', STATIC_ALLOWED_METHODS);
      res.headers.set('Content-Type', 'text/html');
      res.body = binaryStringToBytes('<html><body><h1>405 - HTTP verb used to access this page is not allowed.</h1></body></html>');
      return res;
    }
    const requested = (req.target ?? '/').split('?')[0];
    const reqPath = !req.target || req.target === '/' ? `/${DEFAULT_DOCUMENT}` : req.target;
    const directory = requested.endsWith('/') ? `${site.physicalPath}${requested.replace(/\//g, '\\')}` : null;
    const documents = directory === null ? [] : DEFAULT_DOCUMENTS.map((name) => `${directory}${name}`).filter((candidate) => this.fs.readFile(candidate).ok);
    const fsPath = documents[0] ?? `${site.physicalPath}${reqPath.replace(/\//g, '\\')}`;
    const file = this.fs.readFile(fsPath);
    if (!file.ok) {
      const res = createResponse(404, 'Not Found');
      res.headers.set('Server', IIS_SERVER_HEADER);
      res.headers.set('Content-Type', 'text/html');
      res.body = binaryStringToBytes('<html><body><h1>404 - File or directory not found.</h1></body></html>');
      return res;
    }
    const res = createResponse(200, 'OK');
    res.headers.set('Server', IIS_SERVER_HEADER);
    res.headers.set('Content-Type', contentTypeForPath(fsPath));
    res.body = binaryStringToBytes(file.content ?? '');
    return res;
  }
}

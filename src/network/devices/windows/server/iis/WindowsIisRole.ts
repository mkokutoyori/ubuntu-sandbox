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
import type { WindowsCertStore } from '@/network/devices/windows/CertStore';
import { contentTypeForPath } from '@/network/http/HttpTypes';
import { Http1ServerSession } from '@/network/http/http1/Http1ServerSession';
import { HttpsServerSession } from '@/network/http/https/HttpsServerSession';
import { buildHttpsServerConfig } from './IisHttpsBinding';
import { createResponse, type HttpMessage } from '@/network/http/semantics/types';
import { binaryStringToBytes } from '@/crypto/encoding';

export interface IisOpResult { ok: boolean; message: string }
export interface WebsiteInfo {
  name: string; physicalPath: string; port: number; state: 'Started' | 'Stopped';
  httpsPort?: number; certificateThumbprint?: string; applicationPool: string;
}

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

interface SiteState extends WebsiteInfo {
  server: Http1ServerSession | null;
  httpsServer: HttpsServerSession | null;
  authentication?: Map<string, IisAuthSettings>;
}

const DEFAULT_DOCUMENTS: readonly string[] = ['Default.htm', 'index.htm', 'index.html', 'iisstart.htm'];

function normalizeAuthPath(path: string): string {
  const trimmed = path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  return trimmed === '' ? '/' : `/${trimmed}`;
}

export interface IisStateDelta {
  sites: WebsiteInfo[];
  removedSites: string[];
  appPools: AppPoolInfo[];
  removedAppPools: string[];
}

const HTTP_SYS_URL_SEGMENT_MAX_LENGTH = 260;
const HTTP_SYS_MAX_REQUEST_BYTES = 16384;

export class WindowsIisRole {
  private readonly sites = new Map<string, SiteState>();
  private readonly appPools = new Map<string, AppPoolInfo>();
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
      name: DEFAULT_SITE_NAME, physicalPath: DEFAULT_PHYSICAL_PATH, port: 80, state: 'Started',
      applicationPool: DEFAULT_APP_POOL, server: null, httpsServer: null,
    });
  }

  start(identity: ListenerIdentity = {}): void {
    this.identity = identity;
    this.listening = true;
    for (const site of this.sites.values()) this.listen(site);
  }

  stop(): void {
    this.listening = false;
    for (const site of this.sites.values()) this.unlisten(site);
  }

  isRunning(): boolean { return [...this.sites.values()].some(s => s.state === 'Started'); }

  // ─── Sites (New-Website / Get-Website / Start-Website / Stop-Website) ──

  newWebsite(name: string, physicalPath: string, port: number, applicationPool: string = DEFAULT_APP_POOL): IisOpResult {
    if (this.sites.has(name)) return { ok: false, message: `New-Website : A website named "${name}" already exists.` };
    this.fs.mkdirp(physicalPath);
    this.sites.set(name, {
      name, physicalPath, port, state: 'Stopped', applicationPool, server: null, httpsServer: null,
    });
    this.startSite(name);
    return { ok: true, message: '' };
  }

  removeWebsite(name: string): IisOpResult {
    const site = this.sites.get(name);
    if (!site) return { ok: false, message: `Remove-Website : A website named "${name}" does not exist.` };
    this.stopSite(name);
    site.httpsServer?.stop();
    this.sites.delete(name);
    return { ok: true, message: '' };
  }

  /**
   * `New-WebBinding -Name <site> -Protocol https -Port <port> -CertificateHash
   * <thumbprint>` (PRD-Windows-Server-Advanced.md §5 P14) — binds a second,
   * real TLS 1.3 listener to an existing site, serving the exact same
   * content as its HTTP binding. The certificate must already be in the
   * device's `WindowsCertStore` (issued by AD CS §5 P13, or self-signed) —
   * zero new TLS primitive, `HttpsServerSession`/`TlsServerSession` do all
   * the actual work.
   */
  newBinding(siteName: string, protocol: 'http' | 'https', port: number, certificateThumbprint?: string): IisOpResult {
    const site = this.sites.get(siteName);
    if (!site) return { ok: false, message: `New-WebBinding : A website named "${siteName}" does not exist.` };
    if (protocol === 'http') {
      return { ok: false, message: 'New-WebBinding : A binding for this protocol already exists (use New-Website to create additional sites).' };
    }
    if (!certificateThumbprint) {
      return { ok: false, message: 'New-WebBinding : Cannot process command because of one or more missing mandatory parameters: CertificateHash.' };
    }
    const entry = this.certStore.get(certificateThumbprint);
    if (!entry) {
      return { ok: false, message: `New-WebBinding : Cannot find the certificate hash specified: ${certificateThumbprint}.` };
    }
    site.httpsServer?.stop();
    site.httpsServer = null;
    site.httpsPort = port;
    site.certificateThumbprint = certificateThumbprint;
    if (this.listening && site.state === 'Started') this.listenHttps(site);
    return { ok: true, message: '' };
  }

  startSite(name: string): IisOpResult {
    const site = this.sites.get(name);
    if (!site) return { ok: false, message: `Start-Website : A website named "${name}" does not exist.` };
    if (site.state === 'Started') return { ok: true, message: '' };
    site.state = 'Started';
    if (this.listening) this.listen(site);
    return { ok: true, message: '' };
  }

  stopSite(name: string): IisOpResult {
    const site = this.sites.get(name);
    if (!site) return { ok: false, message: `Stop-Website : A website named "${name}" does not exist.` };
    if (site.state === 'Stopped') return { ok: true, message: '' };
    this.unlisten(site);
    site.state = 'Stopped';
    return { ok: true, message: '' };
  }

  private listen(site: SiteState): void {
    if (site.state !== 'Started') return;
    if (!site.server) {
      const server = new Http1ServerSession(this.host.getTcpStack(), site.port, (req) => this.buildResponse(site, req));
      server.start(this.identity);
      site.server = server;
    }
    this.listenHttps(site);
  }

  private listenHttps(site: SiteState): void {
    if (site.httpsServer || site.httpsPort === undefined || site.certificateThumbprint === undefined) return;
    const entry = this.certStore.get(site.certificateThumbprint);
    if (!entry) return;
    const httpsServer = new HttpsServerSession(
      this.host.getTcpStack(), site.httpsPort, buildHttpsServerConfig(entry), (req) => this.buildResponse(site, req),
    );
    httpsServer.start(this.identity);
    site.httpsServer = httpsServer;
  }

  private unlisten(site: SiteState): void {
    site.server?.stop();
    site.server = null;
    site.httpsServer?.stop();
    site.httpsServer = null;
  }

  /** `iisreset` — restarts every currently-running site (a site explicitly stopped via `Stop-Website` stays stopped, matching real IIS's per-site state surviving a W3SVC restart). */
  iisreset(): void {
    const running = [...this.sites.values()].filter(s => s.state === 'Started').map(s => s.name);
    for (const name of running) this.stopSite(name);
    for (const name of running) this.startSite(name);
  }

  private toInfo(s: SiteState): WebsiteInfo {
    return {
      name: s.name, physicalPath: s.physicalPath, port: s.port, state: s.state,
      httpsPort: s.httpsPort, certificateThumbprint: s.certificateThumbprint, applicationPool: s.applicationPool,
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
    for (const info of state.sites) {
      const existing = this.sites.get(info.name);
      if (existing) this.unlisten(existing);
      this.fs.mkdirp(info.physicalPath);
      const site: SiteState = { ...info, server: null, httpsServer: null };
      this.sites.set(info.name, site);
      if (this.listening) this.listen(site);
    }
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
      return this.httpSysError('Invalid URL', 'The request URL is invalid.');
    }
    const requestBytes = (req.target ?? '/').length + [...req.headers.entries()].reduce((sum, [name, value]) => sum + name.length + value.length + 4, 0);
    if (requestBytes > this.httpSysLimit('MaxRequestBytes', HTTP_SYS_MAX_REQUEST_BYTES)) {
      return this.httpSysError('Request Too Long', 'The size of the request headers is too long.');
    }
    return null;
  }

  private httpSysError(title: string, detail: string): HttpMessage {
    const res = createResponse(400, 'Bad Request');
    res.headers.set('Server', 'Microsoft-HTTPAPI/2.0');
    res.headers.set('Content-Type', 'text/html; charset=us-ascii');
    res.headers.set('Connection', 'close');
    res.body = binaryStringToBytes(`<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01//EN""http://www.w3.org/TR/html4/strict.dtd">\r\n<HTML><HEAD><TITLE>Bad Request</TITLE>\r\n<META HTTP-EQUIV="Content-Type" Content="text/html; charset=us-ascii"></HEAD>\r\n<BODY><h2>Bad Request - ${title}</h2>\r\n<hr><p>HTTP Error 400. ${detail}</p>\r\n</BODY></HTML>\r\n`);
    return res;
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

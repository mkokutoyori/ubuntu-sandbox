import { binaryStringToBytes, bytesToBinaryString } from '@/crypto/encoding';
import { createResponse, type HttpMessage } from '@/network/http/semantics/types';
import { serializeCookieHeader } from '@/network/http/cookies/SetCookie';
import { xmlEscaped } from '@/network/sslvpn/AnyConnectMessages';
import type { UrlBrowse, UrlPage } from '../../files/AsaUrlTransfer';
import type { AsaUrlLists } from './AsaUrlLists';
import { demangledUrl, mangledUrl, PageRewriter, webUrl } from './PortalUrls';
import type { ClientlessSession } from './ClientlessSession';

export const PORTAL_PATH = '/+CSCOE+/portal.html';
export const LOGOUT_PATH = '/+webvpn+/webvpn_logout.html';
const DEFAULT_PORTS: Readonly<Record<string, number>> = { 'http:': 80, 'https:': 443 };
const FORWARDED_REQUEST = ['Accept', 'Accept-Language', 'Content-Type', 'User-Agent', 'Authorization', 'If-Modified-Since'];
const KEPT_RESPONSE = ['Content-Type', 'Last-Modified', 'WWW-Authenticate', 'Cache-Control', 'Content-Disposition'];
const KINDS: readonly (readonly [RegExp, keyof PortalStatistics])[] = [[/html/, 'html'], [/javascript|ecmascript/, 'js'], [/css/, 'css'], [/vbscript/, 'vb'], [/java-archive/, 'javaArchive'], [/java-vm|java-class/, 'javaClass'], [/^image\//, 'image']];

export interface PortalStatistics { html: number; js: number; css: number; vb: number; javaArchive: number; javaClass: number; image: number; undetermined: number }

export interface AsaPortalHost {
  lists(): AsaUrlLists;
  browse(request: UrlBrowse): Promise<UrlPage>;
  addressOf(name: string): Promise<string | null>;
  admitsWeb(accessList: string, url: string, address: string | null, port: number): boolean;
  granted(session: ClientlessSession, url: string): void;
  denied(session: ClientlessSession, url: string): void;
}

export const webPage = (title: string, body: string, statusCode = 200, reason = 'OK'): HttpMessage => answered(statusCode, reason, 'text/html; charset=utf-8',
  `<html><head><title>${title}</title></head><body>${body}</body></html>\n`);

export function answered(statusCode: number, reason: string, type: string, body: string): HttpMessage {
  const response = createResponse(statusCode, reason);
  response.body = binaryStringToBytes(body);
  response.headers.set('Content-Type', type);
  response.headers.set('Content-Length', String(body.length));
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

export function redirection(location: string): HttpMessage {
  const response = answered(302, 'Temporarily Moved', 'text/html', '');
  response.headers.set('Location', location);
  return response;
}

const link = (address: string, text: string): string => `<a href="${xmlEscaped(address)}">${xmlEscaped(text)}</a>`;

export class AsaPortal {
  readonly statistics: PortalStatistics = { html: 0, js: 0, css: 0, vb: 0, javaArchive: 0, javaClass: 0, image: 0, undetermined: 0 };

  constructor(private readonly host: AsaPortalHost) {}

  entrance({ client }: ClientlessSession): string {
    const home = client.policy.homepage === null ? undefined : webUrl(client.policy.homepage);
    return home === undefined ? PORTAL_PATH : mangledUrl(home);
  }

  async serve(session: ClientlessSession, request: HttpMessage): Promise<HttpMessage> {
    const target = request.target ?? '/';
    const asked = demangledUrl(target);
    if (asked !== undefined) return this.relayed(session, request, asked);
    const typed = new URLSearchParams(target.split('?')[1] ?? '').get('url');
    if (typed === null || typed === '') return target.split('?')[0] === PORTAL_PATH ? this.home(session) : redirection(this.entrance(session));
    const url = webUrl(typed.includes('://') ? typed : `http://${typed}`);
    return url === undefined ? webPage('SSL VPN Service', 'Invalid URL', 400, 'Bad Request') : redirection(mangledUrl(url));
  }

  private home({ client }: ClientlessSession): HttpMessage {
    const lists = this.host.lists();
    const list = client.policy.urlList;
    const entries = list === null ? [] : lists.bookmarks(list);
    const shown = entries.map(({ title, url }) => { const address = webUrl(url); return address === undefined ? '' : `<li>${link(mangledUrl(address), title)}</li>`; }).join('');
    return webPage('SSL VPN Service', `<h1>SSL VPN Service</h1><p>Welcome ${xmlEscaped(client.user)} ${link(LOGOUT_PATH, 'Logout')}</p>`
      + `<form action="${PORTAL_PATH}" method="get">Address <input type="text" name="url"><input type="submit" value="Browse"></form>`
      + (list === null ? '' : `<h2>${xmlEscaped(lists.title(list))}</h2><ul>${shown}</ul>`));
  }

  private async relayed(session: ClientlessSession, request: HttpMessage, url: URL): Promise<HttpMessage> {
    const { webFilter: filter } = session.client.policy;
    const port = url.port === '' ? DEFAULT_PORTS[url.protocol] : Number(url.port);
    const shown = `${url.protocol}//${url.host}${url.pathname}`;
    if (filter !== null && !this.host.admitsWeb(filter, shown, await this.host.addressOf(url.hostname), port)) {
      this.host.denied(session, shown);
      return webPage('SSL VPN Service', `Access to ${xmlEscaped(shown)} is denied.`, 403, 'Forbidden');
    }
    this.host.granted(session, shown);
    const filters = session.client.policy.contentFilter ?? [];
    const cookies = filters.includes('cookies') ? '' : serializeCookieHeader(session.cookies.cookiesFor(url.hostname, url.pathname, { secure: url.protocol === 'https:' }));
    const body = (request.body?.length ?? 0) === 0 ? undefined : bytesToBinaryString(request.body!);
    const headers = FORWARDED_REQUEST.flatMap((name) => { const value = request.headers.get(name); return value === undefined ? [] : [[name, value] as const]; });
    const page = await this.host.browse({ method: request.method ?? 'GET', url: url.href.replace(/#.*$/, ''), headers: [...headers, ...(cookies === '' ? [] : [['Cookie', cookies] as const])], body });
    if ('failure' in page) return webPage('SSL VPN Service', `Connection to ${xmlEscaped(url.host)} failed: ${xmlEscaped(page.failure)}.`, 502, 'Bad Gateway');
    for (const [name, value] of page.headers) if (name.toLowerCase() === 'set-cookie') session.cookies.setFromHeader(value, url.hostname, url.pathname);
    return this.rewritten(session, page, url);
  }

  private rewritten(session: ClientlessSession, page: Exclude<UrlPage, { failure: string }>, url: URL): HttpMessage {
    const rewriter = new PageRewriter(url);
    const valueOf = (wanted: string): string | undefined => page.headers.find(([name]) => name.toLowerCase() === wanted.toLowerCase())?.[1];
    const type = valueOf('Content-Type') ?? '';
    const kind = KINDS.find(([pattern]) => pattern.test(type))?.[1] ?? 'undetermined';
    this.statistics[kind]++;
    const text = kind === 'html' ? rewriter.html(page.body, session.client.policy.contentFilter ?? []) : kind === 'css' ? rewriter.styles(page.body) : page.body;
    const response = answered(page.status, page.reason, type, text);
    for (const name of KEPT_RESPONSE) { const value = valueOf(name); if (value !== undefined) response.headers.set(name, value); }
    const location = valueOf('Location');
    if (location !== undefined) response.headers.set('Location', rewriter.address(location));
    session.bytesSent += text.length;
    return response;
  }
}

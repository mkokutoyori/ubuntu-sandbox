import {
  type AntivirusProfile, type CategoryFilterEntry, type DnsFilterProfile,
  type ApplicationList, type FileFilterProfile, type ProtocolOptions,
  type SslSshProfile, type IpsCustomSignature, type IpsSensor,
  type UrlFilterEntry, type UtmAction, type WebFilterProfile, type SearchEngine, type WarningPrompt,
} from './UtmProfiles';
import { categoryName, categoryOfDomain } from './UrlCategories';
import { parseRequest, parseResponse } from '../../../http/http1/Http1Wire';
import { identifyApplication } from './ApplicationSignatures';
import { signatureMatches } from './IpsEngine';
import { decodeDnsMessage } from '../../../dns/wire/DnsMessageCodec';
import { unframeDnsMessage } from '../../../dns/transport/DnsStreamFraming';
import { decodeRecords } from '../../../http/https/TlsRecordWire';
import { decodeMessages } from '../../../tls/messages';
import { binaryStringToBytes, bytesToBinaryString } from '@/crypto/encoding';
import { zipEntries } from './ZipEntries';

export const EICAR_SIGNATURE =
  'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

export const EICAR_VIRUS_NAME = 'EICAR_TEST_FILE';

export type InspectedProtocol = 'http' | 'https' | 'ftp' | 'dns' | 'other';

export interface InspectedFlow {
  readonly oversize?: boolean;
  readonly protocol: InspectedProtocol;
  readonly sourcePort: number;
  readonly destinationPort: number;
  readonly payload: string;
  readonly bytes?: Uint8Array;
}

export type UtmVerdictKind =
  | 'clean'
  | 'virus'
  | 'url-blocked'
  | 'category-blocked'
  | 'dns-blocked'
  | 'file-type-blocked'
  | 'application-blocked'
  | 'ips-blocked';

export interface CategoryRemedy {
  readonly action: 'warning' | 'authenticate';
  readonly durationSec: number;
  readonly prompt: WarningPrompt;
  readonly groups: readonly string[];
}

export interface UtmVerdict {
  readonly exempt?: boolean;
  readonly remedy?: CategoryRemedy;
  readonly proceedLink?: string;
  readonly kind: UtmVerdictKind;
  readonly blocked: boolean;
  readonly detail: string;
  readonly profile?: string;
  readonly category?: number;
  readonly categoryLabel?: string;
  readonly host?: string;
  readonly url?: string;
  readonly fileType?: string;
  readonly application?: string;
  readonly rewrittenRequest?: string;
  readonly logged?: boolean;
  readonly severity?: string;
  readonly quarantineSec?: number;
}

export const CLEAN: UtmVerdict = Object.freeze({
  kind: 'clean' as const, blocked: false, detail: 'clean',
});

export const EXEMPT: UtmVerdict = Object.freeze({
  kind: 'clean' as const, blocked: false, detail: 'exempt', exempt: true,
});

const MAGIC_NUMBERS: ReadonlyArray<readonly [string, string]> = Object.freeze([
  ['MZ', 'exe'],
  ['PK', 'zip'],
  ['%PDF-', 'pdf'],
  ['ELF', 'elf'],
  ['', 'gzip'],
  ['GIF8', 'gif'],
  ['PNG', 'png'],
  ['ÿØÿ', 'jpeg'],
  ['ÐÏ\u0011à', 'msi'],
]);

export function protocolOfFlow(
  sourcePort: number, destinationPort: number, options: ProtocolOptions,
): InspectedProtocol {
  const ports = [sourcePort, destinationPort];
  if (ports.some(port => options.httpPorts.includes(port))) return 'http';
  if (ports.some(port => options.httpsPorts.includes(port))) return 'https';
  if (ports.some(port => options.ftpPorts.includes(port))) return 'ftp';
  if (ports.some(port => options.dnsPorts.includes(port))) return 'dns';
  return 'other';
}

export { identifyApplication };

export function detectFileType(payload: string): string | undefined {
  return fileTypeOf(httpBody(payload) ?? payload);
}

function fileTypeOf(body: string): string | undefined {
  return MAGIC_NUMBERS.find(([magic]) => body.startsWith(magic))?.[1];
}

export function containsEicar(payload: string): boolean {
  return payload.includes(EICAR_SIGNATURE);
}

export function scanAntivirus(
  flow: InspectedFlow, profile: AntivirusProfile,
): UtmVerdict {
  const action = actionForProtocol(flow.protocol, profile);
  if (action === 'allow') return CLEAN;
  if (!containsEicar(flow.payload)) return CLEAN;

  return Object.freeze({
    kind: 'virus' as const,
    blocked: action === 'block',
    detail: EICAR_VIRUS_NAME,
    profile: profile.name,
    quarantineSec: profile.quarantineSec,
  });
}

export interface HttpRequestLine {
  readonly method: string;
  readonly path: string;
  readonly host: string;
  readonly url: string;
}

export function parseHttpRequest(payload: string): HttpRequestLine | undefined {
  const parsed = parseRequest(payload);
  if (!parsed.ok || parsed.message.kind !== 'request') return undefined;

  const host = parsed.message.headers.get('Host') ?? '';
  return Object.freeze({
    method: parsed.message.method,
    path: parsed.message.target,
    host,
    url: `${host}${parsed.message.target}`,
  });
}

const YOUTUBE_HOSTS = /^(www\.youtube\.com|m\.youtube\.com|youtubei\.googleapis\.com|youtube\.googleapis\.com|www\.youtube-nocookie\.com)$/i;
const VIMEO_HOSTS = /(^|\.)vimeo\.com$/i;

export function safeSearchRewrite(
  payload: string, web: WebFilterProfile, engines: readonly SearchEngine[],
): string | undefined {
  const request = parseHttpRequest(payload);
  if (request === undefined || request.method !== 'GET') return undefined;
  const searched = engineRewrite(payload, request, web, engines) ?? payload;
  const restricted = contentRestrictionRewrite(searched, request.host, web);
  return restricted === payload ? undefined : restricted;
}

export function translatedRequest(payload: string, engines: readonly SearchEngine[]): string | undefined {
  const request = parseHttpRequest(payload);
  if (request === undefined) return undefined;
  for (const engine of engines) {
    if (engine.safesearch !== 'translate' || !regexTest(engine.hostname, request.host) || !regexTest(engine.url, request.path)) continue;
    if (engine.query !== '' && !request.path.includes(engine.query)) continue;
    const translated = translateTarget(engine.safesearchStr, request);
    if (translated === undefined) continue;
    const slash = translated.indexOf('/');
    const host = slash < 0 ? translated : translated.slice(0, slash);
    const path = slash < 0 ? '/' : translated.slice(slash);
    return `GET ${path} HTTP/1.1\r\nHost: ${host}\r\n\r\n`;
  }
  return undefined;
}

function translateTarget(rule: string, request: HttpRequestLine): string | undefined {
  const regex = /^regex::(.*)::([^:]*)$/s.exec(rule);
  if (regex !== null) {
    let matched: RegExpExecArray | null;
    try { matched = new RegExp(regex[1]).exec(request.path); } catch { return undefined; }
    if (matched === null) return undefined;
    let result = regex[2].replace(/\\(\d)/g, (_, group: string) => matched?.[Number(group)] ?? '');
    try { result = decodeURIComponent(result); } catch { return undefined; }
    return result.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  }
  if (rule === 'case::google-translate') {
    const label = /^(.*)\.translate\.goog$/i.exec(request.host)?.[1];
    if (label === undefined) return undefined;
    return `${label.replace(/--/g, '\u0000').replace(/-/g, '.').replace(/\u0000/g, '-')}${request.path}`;
  }
  return undefined;
}

function contentRestrictionRewrite(payload: string, host: string, web: WebFilterProfile): string {
  const lineEnd = payload.indexOf('\r\n');
  if (web.youtubeRestrict !== undefined && web.youtubeRestrict !== 'none' && YOUTUBE_HOSTS.test(host)) {
    const level = web.youtubeRestrict === 'strict' ? 'Strict' : 'Moderate';
    return `${payload.slice(0, lineEnd)}\r\nYouTube-Restrict: ${level}${payload.slice(lineEnd)}`;
  }
  if (web.vimeoRestrict !== undefined && web.vimeoRestrict !== '' && VIMEO_HOSTS.test(host)) {
    const cookie = `content_rating=${web.vimeoRestrict}`;
    if (/^Cookie:/im.test(payload)) return payload.replace(/^(Cookie:[^\r\n]*)/im, `$1; ${cookie}`);
    return `${payload.slice(0, lineEnd)}\r\nCookie: ${cookie}${payload.slice(lineEnd)}`;
  }
  return payload;
}

function engineRewrite(
  payload: string, request: HttpRequestLine, web: WebFilterProfile, engines: readonly SearchEngine[],
): string | undefined {
  const modes = web.safeSearch ?? [];
  if (modes.length === 0) return undefined;
  for (const engine of engines) {
    if ((engine.safesearch !== 'url' && engine.safesearch !== 'header') || !modes.includes(engine.safesearch) || engine.safesearchStr === '') continue;
    if (!regexTest(engine.hostname, request.host) || !regexTest(engine.url, request.path)) continue;
    if (engine.query === '' || !request.path.includes(engine.query)) continue;
    if (engine.safesearch === 'url') {
      if (request.path.includes(engine.safesearchStr)) continue;
      return payload.replace(`${request.method} ${request.path} `, `${request.method} ${request.path}${engine.safesearchStr} `);
    }
    const lineEnd = payload.indexOf('\r\n');
    return `${payload.slice(0, lineEnd)}\r\n${engine.safesearchStr}${payload.slice(lineEnd)}`;
  }
  return undefined;
}

function regexTest(pattern: string, subject: string): boolean {
  try { return new RegExp(pattern).test(subject); } catch { return false; }
}

export function withHostHeader(payload: string, host: string): string {
  return payload.replace(/^Host:[^\r\n]*/im, `Host: ${host}`);
}

export function scanWebFilter(
  flow: InspectedFlow, profile: WebFilterProfile,
  urlFilters: readonly UrlFilterEntry[],
): UtmVerdict {
  const request = parseHttpRequest(flow.payload);
  if (!request) return CLEAN;
  return judgeWeb(profile, urlFilters, request.host, request.url);
}

export function scanWebFilterHost(
  host: string, profile: WebFilterProfile,
  urlFilters: readonly UrlFilterEntry[],
): UtmVerdict {
  return judgeWeb(profile, urlFilters, host, host);
}

function judgeWeb(
  profile: WebFilterProfile, urlFilters: readonly UrlFilterEntry[],
  host: string, url: string,
): UtmVerdict {
  const explicit = matchUrlFilter(urlFilters, url, host);
  if (explicit?.action === 'exempt') return EXEMPT;
  const listed = explicit === undefined || explicit.action === 'allow' ? undefined : Object.freeze({
    kind: 'url-blocked' as const,
    blocked: explicit.action === 'block',
    detail: explicit.pattern,
    profile: profile.name,
    host,
    url,
  });
  if (listed?.blocked === true) return listed;

  const rated = rateCategory(profile.name, profile.categoryFilters, host, 'category-blocked');
  if (rated?.blocked === true) return Object.freeze({ ...rated, url });
  return listed ?? (rated === undefined ? CLEAN : Object.freeze({ ...rated, url }));
}

function rateCategory(
  profile: string, filters: readonly CategoryFilterEntry[], host: string, kind: 'category-blocked' | 'dns-blocked',
): UtmVerdict | undefined {
  const category = categoryOfDomain(host);
  const filter = filters.find(entry => entry.category === category);
  if (filter === undefined) return undefined;
  return Object.freeze({
    kind,
    blocked: filter.action !== 'monitor',
    detail: categoryName(category),
    profile,
    category,
    categoryLabel: categoryName(category),
    host,
    ...(filter.logged ? {} : { logged: false }),
    ...(filter.action === 'warning' || filter.action === 'authenticate' ? {
      remedy: { action: filter.action, durationSec: filter.warnSec, prompt: filter.prompt, groups: filter.groups },
    } : {}),
  });
}

export function parseDnsQuestion(flow: InspectedFlow): string | undefined {
  const bytes = flow.bytes ?? binaryStringToBytes(flow.payload);
  try {
    return decodeDnsMessage(bytes).questions[0]?.qname;
  } catch {
    const unframed = unframeDnsMessage(bytes);
    if (!unframed) return undefined;
    try {
      return decodeDnsMessage(unframed).questions[0]?.qname;
    } catch {
      return undefined;
    }
  }
}

export function scanDnsFilter(
  flow: InspectedFlow, profile: DnsFilterProfile,
  domainFilters: readonly UrlFilterEntry[],
): UtmVerdict {
  const name = parseDnsQuestion(flow);
  if (name === undefined) return CLEAN;

  const explicit = matchUrlFilter(domainFilters, name, name);
  if (explicit?.action === 'allow') return CLEAN;
  if (explicit) {
    return Object.freeze({
      kind: 'dns-blocked' as const,
      blocked: explicit.action === 'block',
      detail: explicit.pattern,
      profile: profile.name,
      host: name,
    });
  }

  return rateCategory(profile.name, profile.categoryFilters, name, 'dns-blocked') ?? CLEAN;
}

export function scanFileFilter(
  flow: InspectedFlow, profile: FileFilterProfile, fromClient: boolean,
): UtmVerdict {
  const body = httpBody(flow.payload) ?? flow.payload;
  const type = fileTypeOf(body);
  if (type === undefined) return CLEAN;
  const files = [
    { type, protected: isPasswordProtected(type, body) },
    ...(profile.scanArchiveContents && type === 'zip' ? archivedFiles(body) : []),
  ];
  const direction = fromClient ? 'outgoing' : 'incoming';

  for (const entry of profile.entries) {
    if (!entry.protocols.includes(flow.protocol)) continue;
    if (entry.direction !== 'any' && entry.direction !== direction) continue;
    const matched = files.find(file => entry.fileTypes.includes(file.type)
      && (!entry.passwordProtectedOnly || file.protected));
    if (matched === undefined) continue;

    return Object.freeze({
      kind: 'file-type-blocked' as const,
      blocked: entry.action === 'block',
      detail: matched.type,
      profile: profile.name,
      fileType: matched.type,
      logged: profile.log,
    });
  }
  return CLEAN;
}

function isPasswordProtected(type: string, body: string): boolean {
  if (type === 'zip') return zipEntries(binaryStringToBytes(body)).some(entry => entry.encrypted);
  return type === 'pdf' && body.includes('/Encrypt');
}

function archivedFiles(body: string): { type: string; protected: boolean }[] {
  return zipEntries(binaryStringToBytes(body)).flatMap((entry) => {
    const content = entry.encrypted ? undefined : entry.content();
    const type = content === undefined ? undefined : fileTypeOf(bytesToBinaryString(content));
    return type === undefined ? [] : [{ type, protected: false }];
  });
}

export interface IpsFlowContext {
  readonly protocol: 'tcp' | 'udp';
  readonly fromClient: boolean;
}

export function scanIps(
  flow: InspectedFlow, context: IpsFlowContext, sensor: IpsSensor,
  signatures: readonly IpsCustomSignature[],
): UtmVerdict {
  const facts = {
    protocol: context.protocol, payload: flow.payload, sourcePort: flow.sourcePort,
    destinationPort: flow.destinationPort, fromClient: context.fromClient,
  };
  const accepts = (list: readonly string[], value: string | undefined): boolean =>
    list.length === 0 || list.includes('all') || (value !== undefined && list.includes(value));

  for (const entry of sensor.entries) {
    for (const signature of signatures) {
      const selected = entry.rules.length > 0
        ? entry.rules.includes(signature.ruleId)
        : accepts(entry.severities, signature.severity)
          && accepts(entry.locations, signature.location)
          && accepts(entry.protocols, signature.protocol)
          && accepts(entry.oses, signature.os)
          && accepts(entry.applications, signature.application)
          && accepts(entry.defaultActions, signature.action === 'block' ? 'block' : 'pass')
          && accepts(entry.defaultStatuses, signature.enabled ? 'enable' : 'disable');
      if (!selected) continue;
      const active = entry.status === 'default' ? signature.enabled : entry.status === 'enable';
      if (!active || !signatureMatches(signature.body, facts)) continue;

      const action = entry.action === 'default' ? signature.action : entry.action;
      return Object.freeze({
        kind: 'ips-blocked' as const,
        blocked: action !== 'pass',
        detail: signature.tag,
        severity: signature.severity,
        profile: sensor.name,
        quarantineSec: entry.quarantineSec,
      });
    }
  }
  return CLEAN;
}

export function scanApplicationControl(
  flow: InspectedFlow, list: ApplicationList,
): UtmVerdict {
  const application = identifyApplication(flow.payload);
  if (application === undefined) return CLEAN;

  for (const entry of list.entries) {
    if (entry.application.toUpperCase() !== application) continue;
    const logged = entry.log !== false;
    if (entry.action === 'allow' && !logged) return CLEAN;

    return Object.freeze({
      kind: 'application-blocked' as const,
      blocked: entry.action === 'block',
      detail: application,
      profile: list.name,
      application,
      logged,
      quarantineSec: entry.quarantineSec,
    });
  }

  const fallback = list.otherApplicationAction;
  if (fallback === undefined || fallback === 'allow') return CLEAN;

  return Object.freeze({
    kind: 'application-blocked' as const,
    blocked: fallback === 'block',
    detail: application,
    profile: list.name,
    application,
  });
}

export function readSni(flow: InspectedFlow): string | undefined {
  const bytes = flow.bytes ?? binaryStringToBytes(flow.payload);
  try {
    for (const record of decodeRecords(bytes)) {
      if (record.contentType !== 'handshake') continue;
      for (const message of decodeMessages(record.fragment)) {
        if (message.kind === 'client_hello') return message.extensions.serverName;
      }
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function inspectTls(
  flow: InspectedFlow, profile: SslSshProfile,
): string | undefined {
  if (profile.httpsMode === 'disable') return undefined;
  if (!profile.httpsPorts.includes(flow.destinationPort)
    && !profile.httpsPorts.includes(flow.sourcePort)) {
    return undefined;
  }
  return readSni(flow);
}


function actionForProtocol(
  protocol: InspectedProtocol, profile: AntivirusProfile,
): UtmAction {
  if (protocol === 'http') return profile.httpScan;
  if (protocol === 'ftp') return profile.ftpScan;
  if (protocol === 'other') return profile.smtpScan;
  return 'allow';
}

function matchUrlFilter(
  filters: readonly UrlFilterEntry[], url: string, host: string,
): UrlFilterEntry | undefined {
  for (const entry of filters) {
    if (entry.type === 'regex') {
      if (safeRegex(entry.pattern)?.test(url) === true) return entry;
      continue;
    }
    if (entry.type === 'wildcard') {
      if (wildcardMatches(entry.pattern, url) || wildcardMatches(entry.pattern, host)) {
        return entry;
      }
      continue;
    }
    if (host === entry.pattern || url === entry.pattern || url.startsWith(`${entry.pattern}/`)) return entry;
  }
  return undefined;
}

function wildcardMatches(pattern: string, candidate: string): boolean {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`).test(candidate);
}

function safeRegex(pattern: string): RegExp | undefined {
  try {
    return new RegExp(pattern);
  } catch {
    return undefined;
  }
}

function httpBody(payload: string): string | undefined {
  for (const parse of [parseResponse, parseRequest]) {
    const parsed = parse(payload);
    if (!parsed.ok) continue;

    const body = parsed.message.body;
    if (body === null) return undefined;
    return Array.from(body).map(byte => String.fromCharCode(byte)).join('');
  }
  return undefined;
}

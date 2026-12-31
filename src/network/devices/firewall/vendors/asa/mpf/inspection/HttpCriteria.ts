import { selectBestMatch } from '@/network/http/semantics/contentNegotiation';
import { detectFileType } from '../../../../inspection/ContentInspector';
import type { WordCursor } from '../../acl/WordCursor';
import { renderPattern, type AsaPatterns, type PatternReference } from './AsaPatterns';
import {
  beyond, keywordOf, parsePattern, parseThreshold, type Criterion, type Decision, type Evidence,
} from './InspectCriteria';

export interface HttpField { readonly name: string; readonly value: string; readonly line: string }

export interface HttpMessage {
  readonly line: string;
  readonly method: string;
  readonly uri: string;
  readonly version: string;
  readonly status: number;
  readonly fields: HttpField[];
  headed: boolean;
  headerLength: number;
  body: string;
  opening: string;
  received: number;
  ended: boolean;
}

export interface HttpTransaction { request: HttpMessage; response: HttpMessage; readonly bodySearch: number }

type Side = 'request' | 'response';
type HttpCriterion = Criterion<HttpTransaction>;

const HTTP_METHODS = [
  'bcopy', 'bdelete', 'bmove', 'bpropfind', 'bproppatch', 'connect', 'copy', 'delete', 'edit', 'get', 'getattribute', 'getattributenames', 'getproperties', 'head', 'index',
  'lock', 'mkcol', 'mkdir', 'move', 'notify', 'options', 'poll', 'post', 'propfind', 'proppatch', 'put', 'revadd', 'revlabel', 'revlog', 'revnum', 'save', 'search', 'setattribute',
  'startrev', 'stoprev', 'subscribe', 'trace', 'unedit', 'unlock', 'unsubscribe',
] as const;

const FIELDS: Readonly<Record<Side, readonly string[]>> = {
  request: [
    'accept', 'accept-charset', 'accept-encoding', 'accept-language', 'allow', 'authorization', 'cache-control', 'connection', 'content-encoding', 'content-language', 'content-length',
    'content-location', 'content-md5', 'content-range', 'content-type', 'cookie', 'date', 'expect', 'expires', 'from', 'host', 'if-match', 'if-modified-since', 'if-none-match', 'if-range',
    'if-unmodified-since', 'last-modified', 'max-forwards', 'pragma', 'proxy-authorization', 'range', 'referer', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'user-agent', 'via', 'warning',
  ],
  response: [
    'accept-ranges', 'age', 'allow', 'cache-control', 'connection', 'content-encoding', 'content-language', 'content-length', 'content-location', 'content-md5', 'content-range', 'content-type',
    'date', 'etag', 'expires', 'last-modified', 'location', 'pragma', 'proxy-authenticate', 'retry-after', 'server', 'set-cookie', 'trailer', 'transfer-encoding', 'upgrade', 'vary', 'via',
    'warning', 'www-authenticate',
  ],
};

const SUPPORTED_CONTENT = new Set([
  'video/x-msvideo', 'application/octet-stream', 'application/pdf', 'application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint', 'application/postscript',
  'application/x-java-arching', 'application/x-msn-messenger', 'application/x-gzip', 'image', 'application/x-java-xm', 'application/zip', 'image/jpeg', 'image/cgf', 'image/gif', 'image/x-3ds',
  'image/png', 'image/tiff', 'image/x-portable-bitmap', 'image/x-bitmap', 'image/x-niff', 'image/x-portable-greymap', 'image/x-xpm', 'video/-flc',
]);
const SUPPORTED_FAMILIES = ['audio/', 'text/', 'video/'];
const MAGIC_OF: Readonly<Record<string, string>> = {
  'application/pdf': 'pdf', 'application/zip': 'zip', 'application/x-gzip': 'gzip', 'image/gif': 'gif', 'image/png': 'png', 'image/jpeg': 'jpeg',
};
export const LONGEST_MAGIC = 8;

const NON_ASCII = /[^\x00-\x7f]/;
const ELEMENT = { 'active-x': /<object[\s>]/i, 'java-applet': /<applet[\s>]/i } as const;
const RANK = { method: 0, uri: 1, args: 2, status: 3, header: 4, body: 5, exchange: 6 } as const;

const said = (id: string, phrase: string): (() => Evidence) => () => ({ id, phrase });

export const fieldsNamed = (message: HttpMessage, name: string): readonly HttpField[] => message.fields.filter((field) => field.name.toLowerCase() === name);

const mediaType = (message: HttpMessage): string => (fieldsNamed(message, 'content-type')[0]?.value ?? '').split(';')[0].trim().toLowerCase();

type ContentFault = 'unknown' | 'unverified' | 'unaccepted';

function contentFault({ request, response }: HttpTransaction): ContentFault | 'sound' | undefined {
  if (!response.headed) return undefined;
  const type = mediaType(response);
  if (type === '') return 'sound';
  if (!SUPPORTED_CONTENT.has(type) && !SUPPORTED_FAMILIES.some((family) => type.startsWith(family))) return 'unknown';
  const accepted = fieldsNamed(request, 'accept').map(({ value }) => value).join(',').toLowerCase();
  if (accepted !== '' && selectBestMatch(accepted, [type]) === null) return 'unaccepted';
  if (fieldsNamed(response, 'content-encoding').length > 0) return 'sound';
  if (response.opening.length < LONGEST_MAGIC && !response.ended) return undefined;
  if (response.opening === '') return 'sound';
  const found = detectFileType(response.opening);
  const expected = MAGIC_OF[type];
  return expected !== undefined && found !== expected || expected === undefined && found !== undefined && type.startsWith('text/') ? 'unverified' : 'sound';
}

const CONTENT_EVIDENCE: Readonly<Record<ContentFault, Evidence>> = {
  unknown: { id: '415012', phrase: 'content-type unknown' },
  unverified: { id: '415004', phrase: 'content-type verification failed' },
  unaccepted: { id: '415014', phrase: "Mime-type in response wasn't found in the accept-types of the request" },
};

const criterion = (
  words: string, kind: string, rank: number, evidence: (exchange: HttpTransaction) => Evidence, decide: (exchange: HttpTransaction) => Decision, patterns: readonly PatternReference[] = [],
): HttpCriterion => ({ words, kind, rank, patterns, decide, evidence });

const headerSelection = (words: WordCursor, side: Side, patterns: AsaPatterns): { readonly text: string; readonly used: readonly PatternReference[]; readonly select: (message: HttpMessage) => readonly HttpField[] } => {
  if (words.peek() === 'regex') {
    const reference = parsePattern(words, patterns);
    return { text: renderPattern(reference), used: [reference], select: (message) => message.fields.filter(({ name }) => patterns.matches(reference, name)) };
  }
  const name = words.require(keywordOf(FIELDS[side]));
  return { text: name, used: [], select: (message) => fieldsNamed(message, name) };
};

function parseHeader(words: WordCursor, side: Side, patterns: AsaPatterns): HttpCriterion {
  const at = (exchange: HttpTransaction): HttpMessage => exchange[side];
  if (words.accept('length')) {
    const limit = parseThreshold(words);
    return criterion(`${side} header length gt ${limit}`, 'header length', RANK.header, said('415018', 'Header length exceeded'), (exchange) => beyond(at(exchange).headerLength, limit, at(exchange).headed));
  }
  if (words.accept('count')) {
    const limit = parseThreshold(words);
    return criterion(`${side} header count gt ${limit}`, 'header count', RANK.header, said('415001', 'header field count exceeded'), (exchange) => beyond(at(exchange).fields.length, limit, at(exchange).headed));
  }
  if (words.accept('non-ascii')) {
    return criterion(`${side} header non-ascii`, 'header non-ascii', RANK.header, said('415020', 'a non-ASCII character was matched'),
      (exchange) => at(exchange).fields.some(({ line }) => NON_ASCII.test(line)) || (at(exchange).headed ? false : undefined));
  }
  const { text, used, select } = headerSelection(words, side, patterns);
  if (words.accept('length')) {
    const limit = parseThreshold(words);
    return criterion(`${side} header ${text} length gt ${limit}`, `header ${text} length`, RANK.header, said('415002', 'header field length exceeded'),
      (exchange) => select(at(exchange)).some(({ value }) => value.length > limit) || (at(exchange).headed ? false : undefined), used);
  }
  if (words.accept('count')) {
    const limit = parseThreshold(words);
    return criterion(`${side} header ${text} count gt ${limit}`, `header ${text} count`, RANK.header, said('415001', 'header field count exceeded'), (exchange) => beyond(select(at(exchange)).length, limit, at(exchange).headed), used);
  }
  const reference = parsePattern(words, patterns);
  return criterion(`${side} header ${text} ${renderPattern(reference)}`, `header ${text}`, RANK.header,
    text === 'transfer-encoding' ? said('415010', 'transfer encoding matched') : said('415008', 'header matched'),
    (exchange) => select(at(exchange)).some(({ value }) => patterns.matches(reference, value)) || (at(exchange).headed ? false : undefined), [...used, reference]);
}

const declaredLength = (message: HttpMessage): number => Number(fieldsNamed(message, 'content-length')[0]?.value ?? 0) || 0;

const bodySearched = (message: HttpMessage, limit: number, found: (text: string) => boolean): Decision => {
  const searched = message.body.slice(0, limit);
  return found(searched) ? true : message.ended || message.body.length >= limit ? false : undefined;
};

function parseBody(words: WordCursor, side: Side, patterns: AsaPatterns): HttpCriterion {
  if (words.accept('length')) {
    const limit = parseThreshold(words);
    return criterion(`${side} body length gt ${limit}`, 'body length', RANK.body, said('415003', 'body length exceeded'), (exchange) => {
      const message = exchange[side];
      return beyond(Math.max(message.received, message.headed ? declaredLength(message) : 0), limit, message.ended);
    });
  }
  const element = side === 'response' ? keywordOf(['active-x', 'java-applet'] as const)(words.peek() ?? '') : undefined;
  if (element !== undefined) {
    words.take();
    return criterion(`${side} body ${element}`, `body ${element}`, RANK.body, said('415007', 'Body matched'), (exchange) => bodySearched(exchange[side], exchange.bodySearch, (text) => ELEMENT[element].test(text)));
  }
  const reference = parsePattern(words, patterns);
  return criterion(`${side} body ${renderPattern(reference)}`, 'body', RANK.body, said('415007', 'Body matched'),
    (exchange) => bodySearched(exchange[side], exchange.bodySearch, (text) => patterns.matches(reference, text)), [reference]);
}

const started = (message: HttpMessage, read: (message: HttpMessage) => boolean): Decision => (message.line === '' ? undefined : read(message));

function parseMethod(words: WordCursor, patterns: AsaPatterns): HttpCriterion {
  const matched = said('415009', 'method matched');
  if (words.peek() === 'regex') {
    const reference = parsePattern(words, patterns);
    return criterion(`request method ${renderPattern(reference)}`, 'method', RANK.method, matched, ({ request }) => started(request, ({ method }) => patterns.matches(reference, method)), [reference]);
  }
  const wanted = words.require(keywordOf(HTTP_METHODS));
  return criterion(`request method ${wanted}`, 'method', RANK.method, matched, ({ request }) => started(request, ({ method }) => method.toLowerCase() === wanted));
}

function parseUri(words: WordCursor, patterns: AsaPatterns): HttpCriterion {
  if (words.accept('length')) {
    const limit = parseThreshold(words);
    return criterion(`request uri length gt ${limit}`, 'uri length', RANK.uri, said('415005', 'URI length exceeded'), ({ request }) => started(request, ({ uri }) => uri.length > limit));
  }
  const reference = parsePattern(words, patterns);
  return criterion(`request uri ${renderPattern(reference)}`, 'uri', RANK.uri, said('415006', 'URI matched'),
    ({ request }) => started(request, ({ uri, version }) => patterns.matches(reference, `${uri.replace(/\/{2,}/g, '/')} ${version}`)), [reference]);
}

function parseRequest(words: WordCursor, patterns: AsaPatterns): HttpCriterion {
  switch (words.require(keywordOf(['args', 'body', 'header', 'method', 'uri'] as const))) {
    case 'method': return parseMethod(words, patterns);
    case 'uri': return parseUri(words, patterns);
    case 'header': return parseHeader(words, 'request', patterns);
    case 'body': return parseBody(words, 'request', patterns);
    default: {
      const reference = parsePattern(words, patterns);
      return criterion(`request args ${renderPattern(reference)}`, 'args', RANK.args, said('415017', 'arguments matched'),
        ({ request }) => started(request, ({ uri }) => uri.includes('?') && patterns.matches(reference, uri.slice(uri.indexOf('?') + 1))), [reference]);
    }
  }
}

function parseResponse(words: WordCursor, patterns: AsaPatterns): HttpCriterion {
  switch (words.require(keywordOf(['body', 'header', 'status-line'] as const))) {
    case 'body': return parseBody(words, 'response', patterns);
    case 'header': return parseHeader(words, 'response', patterns);
    default: {
      const reference = parsePattern(words, patterns);
      return criterion(`response status-line ${renderPattern(reference)}`, 'status-line', RANK.status, said('415019', 'status line matched'),
        ({ response }) => started(response, ({ line }) => patterns.matches(reference, line)), [reference]);
    }
  }
}

export function parseHttpCriterion(words: WordCursor, patterns: AsaPatterns): Criterion {
  switch (words.require(keywordOf(['req-resp', 'request', 'response'] as const))) {
    case 'request': return parseRequest(words, patterns);
    case 'response': return parseResponse(words, patterns);
    default:
      words.expect('content-type');
      words.expect('mismatch');
      return criterion('req-resp content-type mismatch', 'content-type', RANK.exchange,
        (exchange) => CONTENT_EVIDENCE[contentFault(exchange) as ContentFault] ?? CONTENT_EVIDENCE.unverified,
        (exchange) => { const fault = contentFault(exchange); return fault === undefined ? undefined : fault !== 'sound'; });
  }
}

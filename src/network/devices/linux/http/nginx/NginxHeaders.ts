import type { HttpMessage } from '@/network/http/semantics/types';
import { OrderedMultimap } from '@/network/http/semantics/types';
import { httpDate } from './NginxConditional';

export interface NginxAddHeader {
  readonly name: string;
  readonly value: string;
  readonly always: boolean;
}

interface HeaderDirective { readonly name: string; readonly args: readonly string[] }

const ADD_HEADER_STATUSES: ReadonlySet<number> = new Set([200, 201, 204, 206, 301, 302, 303, 304, 307, 308]);

export function addHeadersOf(block: readonly HeaderDirective[]): readonly NginxAddHeader[] {
  return block
    .filter((directive) => directive.name === 'add_header' && directive.args.length >= 2)
    .map(({ args }) => ({ name: args[0], value: args[1], always: args[2] === 'always' }));
}

export function resolveAddHeaders(parent: readonly NginxAddHeader[], block: readonly HeaderDirective[]): readonly NginxAddHeader[] {
  const own = addHeadersOf(block);
  return own.length === 0 ? parent : own;
}

const LEADING = ['Server', 'Date', 'Content-Type', 'Content-Length', 'Last-Modified'];
const FOLLOWING = ['Transfer-Encoding', 'Connection', 'Vary'];
const TRAILING: ReadonlySet<string> = new Set(['accept-ranges', 'content-range', 'content-encoding']);
const REPLACED_HEADERS: ReadonlySet<string> = new Set(['etag', 'last-modified']);
const BODYLESS: ReadonlySet<number> = new Set([204, 304]);

export function addConfiguredHeaders(response: HttpMessage, added: readonly NginxAddHeader[], expand: (value: string) => string): void {
  const status = response.statusCode ?? 200;
  for (const { name, value, always } of added) {
    const text = always || ADD_HEADER_STATUSES.has(status) ? expand(value) : '';
    if (text === '') continue;
    if (REPLACED_HEADERS.has(name.toLowerCase())) response.headers.set(name, text);
    else response.headers.append(name, text);
  }
}

export function finishNginxHeaders(
  response: HttpMessage, request: HttpMessage, now: Date, relativeLocation: boolean,
): void {
  const status = response.statusCode ?? 200;
  const given = response.headers;
  given.set('Date', httpDate(Math.floor(now.getTime() / 1000)));
  if (status === 204) for (const name of ['Content-Type', 'Content-Length', 'Last-Modified']) given.delete(name);
  if (!BODYLESS.has(status) && !given.has('Transfer-Encoding') && !given.has('Content-Length')) {
    given.set('Content-Length', String(response.body?.length ?? 0));
  }
  if (request.httpVersion === '1.1') given.set('Connection', request.headers.get('Connection')?.toLowerCase() === 'close' ? 'close' : 'keep-alive');
  const ordered = new OrderedMultimap<string>();
  const placed = [...LEADING, ...(relativeLocation ? ['Location'] : []), ...FOLLOWING, ...(relativeLocation ? [] : ['Location']), 'ETag'];
  for (const name of placed) for (const value of given.getAll(name)) ordered.append(name, value);
  const others = given.entries().filter(([name]) => !placed.some((known) => known.toLowerCase() === name.toLowerCase()));
  for (const [name, value] of others) if (!TRAILING.has(name.toLowerCase())) ordered.append(name, value);
  for (const [name, value] of others) if (TRAILING.has(name.toLowerCase())) ordered.append(name, value);
  response.headers = ordered;
}

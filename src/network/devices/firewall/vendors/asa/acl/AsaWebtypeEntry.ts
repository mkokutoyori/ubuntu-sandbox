import type { AsaAddress } from './AsaAddress';
import { parseAclAddress, renderAddress, type AsaNameResolver } from './AsaAddress';
import { parsePortMatch, portRangesOf, renderPortMatch, type PortMatch } from './AsaService';
import { parseAclAction, parseLog, renderLog, type AsaLogSetting } from './AsaAccessEntry';
import type { WordCursor } from './WordCursor';

export type AsaWebtypeTarget = { readonly kind: 'url'; readonly pattern: string } | { readonly kind: 'tcp'; readonly destination: AsaAddress; readonly port?: PortMatch };

export interface AsaWebtypeEntry {
  readonly kind: 'webtype';
  readonly action: 'permit' | 'deny';
  readonly target: AsaWebtypeTarget;
  readonly log?: AsaLogSetting;
  readonly timeRange?: string;
  readonly inactive: boolean;
}

const ANY_URL = 'any';
const URL_SHAPE = /^[^:/]+:\/\/[^/]+\/?/;

export function parseWebtypeEntry(words: WordCursor, named: AsaNameResolver): AsaWebtypeEntry {
  const action = parseAclAction(words);
  const target = words.require((word) => (word === 'url' || word === 'tcp' ? word : undefined)) === 'url'
    ? { kind: 'url' as const, pattern: words.require((word) => (word === ANY_URL || word.includes('://') ? word : undefined)) }
    : { kind: 'tcp' as const, destination: words.demand(() => parseAclAddress(words, named)), port: parsePortMatch(words, 'tcp') };
  const log = parseLog(words);
  const timeRange = words.accept('time_range') || words.accept('time-range') ? words.take() : undefined;
  const inactive = words.accept('inactive');
  words.finish();
  return { kind: 'webtype', action, target, log, timeRange, inactive };
}

export function renderWebtypeEntry({ action, target, log, timeRange, inactive }: AsaWebtypeEntry): string {
  const subject = target.kind === 'url' ? `url ${target.pattern}` : `tcp ${renderAddress(target.destination)}${target.port === undefined ? '' : ` ${renderPortMatch(target.port, 'tcp')}`}`;
  return `webtype ${action} ${subject}${renderLog(log, 'configuration')}${timeRange === undefined ? '' : ` time_range ${timeRange}`}${inactive ? ' inactive' : ''}`;
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function urlPattern(pattern: string): RegExp {
  const pieces = [...pattern.matchAll(/\[[^\]]+\]|[*?]|[^*?[]+|\[/g)].map(([piece]) => (piece === '*' ? '.*' : piece === '?' ? '.' : /^\[.+\]$/.test(piece) ? `[${piece.slice(1, -1).replace(/[\\\]]/g, '\\$&')}]` : escaped(piece)));
  return new RegExp(`^${pieces.join('')}$`, 'i');
}

export interface WebDestination { readonly url: string; readonly port: number }

export function webtypeMatches({ target }: AsaWebtypeEntry, { url, port }: WebDestination, holds: (address: AsaAddress) => boolean): boolean {
  if (target.kind === 'tcp') return holds(target.destination) && (portRangesOf(target.port)?.some(({ from, to }) => port >= from && port <= to) ?? true);
  return target.pattern === ANY_URL ? URL_SHAPE.test(url) : urlPattern(target.pattern).test(url) || urlPattern(target.pattern).test(url.replace(/\/$/, ''));
}

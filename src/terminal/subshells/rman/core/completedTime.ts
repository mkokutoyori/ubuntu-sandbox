import { TimeZone } from '@/network/core/time/TimeZone';
import { utcMsForLocal } from '@/network/core/time/TimeZoneRegistry';
import { implicitToDate } from '@/database/oracle/functions/valueUtils';
import { parseDateText } from '@/database/oracle/functions/dateSupport';
import { tokenizeDateInputFormat } from '@/database/oracle/functions/dateFormatModel';

export const MS_PER_DAY = 86_400_000;

export interface CompletedWindow {
  readonly after: number;
  readonly before: number;
}

const QUOTED = `(?:'([^']*)'|"([^"]*)")`;
const ONE_BOUND = new RegExp(`^COMPLETED\\s+(AFTER|BEFORE)\\s+${QUOTED}$`, 'i');
const TWO_BOUNDS = new RegExp(`^COMPLETED\\s+BETWEEN\\s+${QUOTED}\\s+AND\\s+${QUOTED}$`, 'i');

const FACTOR = String.raw`\d+(?:\.\d+)?`;
const OFFSETS = String.raw`((?:\s*[+-]\s*${FACTOR}(?:\s*[*/]\s*${FACTOR})*)*)`;
const DATE_EXPRESSION = new RegExp(String.raw`^(SYSDATE|SYSTIMESTAMP|TO_DATE\s*\(\s*'([^']*)'\s*(?:,\s*'([^']*)'\s*)?\))${OFFSETS}$`, 'i');
const OFFSET = new RegExp(String.raw`([+-])\s*(${FACTOR}(?:\s*[*/]\s*${FACTOR})*)`, 'g');

function daysOf(product: string): number {
  const [first, ...rest] = product.split(/(?=[*/])/);
  return rest.reduce((total, part) => (part[0] === '*' ? total * Number(part.slice(1)) : total / Number(part.slice(1))), Number(first));
}

function dateOf(text: string, format: string | undefined, zone: string | undefined): number | null {
  try {
    const wall = implicitToDate(format === undefined ? text : parseDateText(text, tokenizeDateInputFormat(format)))?.getTime();
    if (wall === undefined) return null;
    return zone === undefined ? wall : utcMsForLocal(TimeZone.of(zone), wall);
  } catch {
    return null;
  }
}

export function parseRmanTime(raw: string, nowMs: number, zone?: string): number | null {
  const text = raw.replace(/^['"]|['"]$/g, '').trim();
  const expression = DATE_EXPRESSION.exec(text);
  if (expression !== null) {
    const base = /^TO_DATE/i.test(expression[1]) ? dateOf(expression[2], expression[3], zone) : nowMs;
    const days = [...expression[4].matchAll(OFFSET)].reduce((total, [, sign, product]) => total + (sign === '-' ? -daysOf(product) : daysOf(product)), 0);
    return base === null || !Number.isFinite(days) ? null : base + days * MS_PER_DAY;
  }
  return dateOf(text, undefined, zone);
}

export function parseCompletedClause(clause: string, nowMs: number, zone?: string): CompletedWindow | null {
  const text = clause.trim();
  const between = TWO_BOUNDS.exec(text);
  if (between !== null) {
    const from = parseRmanTime(between[1] ?? between[2], nowMs, zone);
    const to = parseRmanTime(between[3] ?? between[4], nowMs, zone);
    return from === null || to === null ? null : { after: from, before: to };
  }
  const single = ONE_BOUND.exec(text);
  if (single === null) return null;
  const bound = parseRmanTime(single[2] ?? single[3], nowMs, zone);
  if (bound === null) return null;
  return single[1].toUpperCase() === 'AFTER'
    ? { after: bound, before: Infinity }
    : { after: -Infinity, before: bound };
}

export function completedWithin(window: CompletedWindow, completionMs: number): boolean {
  return completionMs >= window.after && completionMs <= window.before;
}

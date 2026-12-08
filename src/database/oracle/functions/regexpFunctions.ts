import { OracleError } from '../../engine/types/DatabaseError';
import type { CellValue } from '../../engine/storage/BaseStorage';
import type { SqlFunctionBundle } from './types';

const POSIX_CLASSES: Record<string, string> = {
  alpha: 'A-Za-z', digit: '0-9', alnum: 'A-Za-z0-9', upper: 'A-Z', lower: 'a-z', space: '\\s', punct: '!-\\/:-@\\[-`{-~', blank: ' \\t', xdigit: '0-9A-Fa-f', cntrl: '\\x00-\\x1f', print: '\\x20-\\x7e', graph: '\\x21-\\x7e',
};

function translatePattern(pattern: string): string {
  return pattern.replace(/\[:(\w+):\]/g, (_, name: string) => POSIX_CLASSES[name] ?? `[:${name}:]`);
}

function compile(pattern: CellValue, matchParam: CellValue, global: boolean): RegExp {
  const flags = String(matchParam ?? '').toLowerCase();
  let jsFlags = global ? 'g' : '';
  if (flags.includes('i')) jsFlags += 'i';
  if (flags.includes('n')) jsFlags += 's';
  if (flags.includes('m')) jsFlags += 'm';
  try {
    return new RegExp(translatePattern(String(pattern ?? '')), jsFlags);
  } catch {
    throw new OracleError(12727, 'invalid back reference in regular expression');
  }
}

function matchesFrom(source: string, pattern: CellValue, matchParam: CellValue, position: number): RegExpExecArray[] {
  const regex = compile(pattern, matchParam, true);
  const found: RegExpExecArray[] = [];
  regex.lastIndex = Math.max(0, position - 1);
  let match = regex.exec(source);
  while (match !== null) {
    found.push(match);
    if (match[0].length === 0) regex.lastIndex++;
    match = regex.exec(source);
  }
  return found;
}

const text = (value: CellValue): string => String(value);

export const regexpFunctions: SqlFunctionBundle = {
  REGEXP_LIKE: ([source, pattern, matchParam]) => {
    if (source == null || pattern == null) return null;
    return compile(pattern, matchParam, false).test(text(source));
  },

  REGEXP_SUBSTR: ([source, pattern, position, occurrence, matchParam, subexpression]) => {
    if (source == null || pattern == null) return null;
    const found = matchesFrom(text(source), pattern, matchParam, position != null ? Number(position) : 1)[(occurrence != null ? Number(occurrence) : 1) - 1];
    if (found === undefined) return null;
    const group = subexpression != null ? Number(subexpression) : 0;
    return found[group] ?? null;
  },

  REGEXP_INSTR: ([source, pattern, position, occurrence, returnOption, matchParam, subexpression]) => {
    if (source == null || pattern == null) return null;
    const found = matchesFrom(text(source), pattern, matchParam, position != null ? Number(position) : 1)[(occurrence != null ? Number(occurrence) : 1) - 1];
    if (found === undefined) return 0;
    const group = subexpression != null ? Number(subexpression) : 0;
    const matched = found[group];
    if (matched === undefined) return 0;
    const start = group === 0 ? found.index : found.index + found[0].indexOf(matched);
    return Number(returnOption ?? 0) === 1 ? start + matched.length + 1 : start + 1;
  },

  REGEXP_COUNT: ([source, pattern, position, matchParam]) => {
    if (source == null || pattern == null) return null;
    return matchesFrom(text(source), pattern, matchParam, position != null ? Number(position) : 1).length;
  },

  REGEXP_REPLACE: ([source, pattern, replacement, position, occurrence, matchParam]) => {
    if (source == null || pattern == null) return null;
    const subject = text(source);
    const start = position != null ? Number(position) : 1;
    const wanted = occurrence != null ? Number(occurrence) : 0;
    const replacementText = replacement == null ? '' : text(replacement);
    const found = matchesFrom(subject, pattern, matchParam, start);
    if (found.length === 0) return subject;
    const expand = (match: RegExpExecArray): string => replacementText.replace(/\\([0-9\\])/g, (_, token: string) => (token === '\\' ? '\\' : (match[Number(token)] ?? '')));
    let out = subject.slice(0, 0);
    let cursor = 0;
    found.forEach((match, index) => {
      if (wanted !== 0 && index + 1 !== wanted) return;
      out += subject.slice(cursor, match.index) + expand(match);
      cursor = match.index + match[0].length;
    });
    return out + subject.slice(cursor);
  },
};

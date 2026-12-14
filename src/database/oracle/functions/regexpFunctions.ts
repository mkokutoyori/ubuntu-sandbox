import { OracleError } from '../../engine/types/DatabaseError';
import type { CellValue } from '../../engine/storage/BaseStorage';
import type { SqlFunctionBundle } from './types';
import { ORACLE_ERRORS } from '../OracleConfig';
import { oracleFailure } from '../OracleFailure';

const POSIX_CLASSES: Record<string, string> = {
  alpha: 'A-Za-z', digit: '0-9', alnum: 'A-Za-z0-9', upper: 'A-Z', lower: 'a-z', space: '\\s', punct: '!-\\/:-@\\[-`{-~', blank: ' \\t', xdigit: '0-9A-Fa-f', cntrl: '\\x00-\\x1f', print: '\\x20-\\x7e', graph: '\\x21-\\x7e',
};

const KNOWN_CLASSES = new Set(Object.keys(POSIX_CLASSES));

function regexFailure(template: string): OracleError {
  return oracleFailure(template);
}

function validatePattern(pattern: string): number {
  let groups = 0;
  let open = 0;
  const closed: number[] = [];
  for (let at = 0; at < pattern.length; at++) {
    const character = pattern[at];
    if (character === '\\') {
      const reference = /^\d/.exec(pattern.slice(at + 1));
      if (reference !== null && Number(reference[0]) > closed.length) throw regexFailure(ORACLE_ERRORS.ORA_12727);
      at++;
    } else if (character === '[') {
      let end = at + 1;
      if (pattern[end] === '^') end++;
      if (pattern[end] === ']') end++;
      let terminated = false;
      for (; end < pattern.length; end++) {
        if (pattern.startsWith('[:', end)) {
          const stop = pattern.indexOf(':]', end + 2);
          if (stop < 0) continue;
          if (!KNOWN_CLASSES.has(pattern.slice(end + 2, stop))) throw regexFailure(ORACLE_ERRORS.ORA_12729);
          end = stop + 1;
        } else if (pattern[end] === ']') { terminated = true; break; }
        else if (pattern[end + 1] === '-' && end + 2 < pattern.length && pattern[end + 2] !== ']' && pattern[end] > pattern[end + 2]) throw regexFailure(ORACLE_ERRORS.ORA_12728);
      }
      if (!terminated) throw regexFailure(ORACLE_ERRORS.ORA_12726);
      at = end;
    } else if (character === '(') {
      open++;
      groups++;
      closed.push(0);
    } else if (character === ')') {
      if (open === 0) throw regexFailure(ORACLE_ERRORS.ORA_12725);
      open--;
    } else if (character === '{') {
      const interval = /^\{(\d+)(?:,(\d*))?\}/.exec(pattern.slice(at));
      if (interval !== null && interval[2] !== undefined && interval[2] !== '' && Number(interval[1]) > Number(interval[2])) throw regexFailure(ORACLE_ERRORS.ORA_12732);
    }
  }
  if (open > 0) throw regexFailure(ORACLE_ERRORS.ORA_12725);
  return groups;
}

function translatePattern(pattern: string): string {
  validatePattern(pattern);
  const classes = pattern.replace(/\[:(\w+):\]/g, (_, name: string) => POSIX_CLASSES[name] ?? `[:${name}:]`);
  let result = '';
  let previousAtom = false;
  let quantified = false;
  for (let at = 0; at < classes.length; at++) {
    const character = classes[at];
    if (character === '\\') {
      if (at + 1 >= classes.length) break;
      result += character + classes[++at];
      previousAtom = true;
      quantified = false;
    } else if (character === '[') {
      let end = at + 1;
      if (classes[end] === '^') end++;
      if (classes[end] === ']') end++;
      while (end < classes.length && classes[end] !== ']') end++;
      result += classes.slice(at, end + 1);
      at = end;
      previousAtom = true;
      quantified = false;
    } else if (character === '*' || character === '+' || character === '?') {
      if (!previousAtom) continue;
      if (quantified && character !== '?') continue;
      if (quantified && character === '?' && result.endsWith('?')) continue;
      result += character;
      quantified = true;
    } else if (character === '{') {
      const interval = /^\{\d+(?:,\d*)?\}/.exec(classes.slice(at));
      if (interval !== null && previousAtom && !quantified) { result += interval[0]; at += interval[0].length - 1; quantified = true; }
      else { result += '\\{'; previousAtom = true; quantified = false; }
    } else {
      result += character;
      previousAtom = character !== '(' && character !== '|';
      quantified = false;
    }
  }
  return result;
}

function compile(pattern: CellValue, matchParam: CellValue, global: boolean): RegExp {
  const flags = String(matchParam ?? '').toLowerCase();
  let jsFlags = global ? 'g' : '';
  if (flags.includes('i')) jsFlags += 'i';
  if (flags.includes('n')) jsFlags += 's';
  if (flags.includes('m')) jsFlags += 'm';
  const translated = translatePattern(String(pattern ?? ''));
  try {
    return new RegExp(translated, jsFlags);
  } catch {
    throw regexFailure(ORACLE_ERRORS.ORA_12727);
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

import type { RmanError } from './RmanError';
import {
  LIST_BACKUP_DEVICE_KEYWORDS, LIST_BACKUP_FILTER_KEYWORDS, LIST_BACKUP_RECOVERABLE_KEYWORDS, LIST_RECOVERABLE_BACKUP_KEYWORDS, listBackupSyntaxError,
} from './storedScriptSyntax';

export type ListBackupView = 'SUMMARY' | 'DETAIL' | 'BY_FILE';

export interface ListBackupRequest {
  readonly view: ListBackupView;
  readonly scope?: string;
  readonly completed?: string;
  readonly tag?: string;
  readonly device?: string;
  readonly recoverable: boolean;
}

export type ListBackupParse =
  | { readonly kind: 'request'; readonly request: ListBackupRequest }
  | { readonly kind: 'syntax'; readonly error: RmanError };

interface Token {
  readonly text: string;
  readonly index: number;
}

const SCOPE = /^(?:DATABASE|DATAFILE\s+\d+|TABLESPACE\s+\S+|ARCHIVELOG\s+ALL|CONTROLFILE|SPFILE)/i;
const FOLLOWERS = new Set(['summary', 'verbose', 'of', 'by']);
const AFTER_LEADING_RECOVERABLE = new Set([...FOLLOWERS, 'tag', 'completed', 'recoverable']);

function tokens(statement: string): Token[] {
  return [...statement.matchAll(/'[^']*'|[^\s']+/g)].map(match => ({ text: match[0], index: match.index ?? 0 }));
}

export function parseListBackup(statement: string): ListBackupParse | null {
  const words = tokens(statement.trim().replace(/;$/, ''));
  const upper = words.map(word => word.text.toUpperCase());
  const leadingRecoverable = upper[1] === 'RECOVERABLE' && upper[2] === 'BACKUP';
  if (upper[0] !== 'LIST' || !(upper[1] === 'BACKUP' || leadingRecoverable)) return null;
  let at = leadingRecoverable ? 3 : 2;
  let scope: string | undefined;
  let view: ListBackupView | undefined;
  let verbose = false;
  let byBackup = false;
  let completed: string | undefined;
  let tag: string | undefined;
  let device: string | undefined;
  let recoverable = leadingRecoverable;
  let last: 'recoverable' | 'tag' | 'completed' | 'device' | undefined = leadingRecoverable ? 'recoverable' : undefined;
  let filters = 0;
  const failure = (): ListBackupParse | null => {
    const word = words[at];
    const bare = leadingRecoverable && filters === 0;
    if (word === undefined || !(bare ? AFTER_LEADING_RECOVERABLE : FOLLOWERS).has(word.text.toLowerCase())) return null;
    const list = bare ? LIST_RECOVERABLE_BACKUP_KEYWORDS : last === 'recoverable' ? LIST_BACKUP_RECOVERABLE_KEYWORDS : last === 'device' ? LIST_BACKUP_DEVICE_KEYWORDS : LIST_BACKUP_FILTER_KEYWORDS;
    return { kind: 'syntax', error: listBackupSyntaxError(word.text.toLowerCase(), list, word.index + 1) };
  };
  if (upper[at] === 'OF') {
    const rest = words.slice(at + 1).map(word => word.text).join(' ');
    const matched = SCOPE.exec(rest);
    if (matched === null) return null;
    scope = `OF ${matched[0].toUpperCase().replace(/\s+/g, ' ')}`;
    at += 1 + matched[0].trim().split(/\s+/).length;
  } else if (leadingRecoverable && at < words.length) {
    return failure();
  }
  if (upper[at] === 'SUMMARY') { view = 'SUMMARY'; at += 1; }
  else if (upper[at] === 'VERBOSE') { verbose = true; at += 1; }
  else if (upper[at] === 'BY' && upper[at + 1] === 'FILE') { view = 'BY_FILE'; at += 2; }
  else if (upper[at] === 'BY' && upper[at + 1] === 'BACKUP') {
    byBackup = true;
    at += 2;
    view = upper[at] === 'SUMMARY' ? 'SUMMARY' : 'DETAIL';
    if (view === 'SUMMARY') at += 1;
  }
  for (;;) {
    const word = upper[at];
    if (word === 'RECOVERABLE') { recoverable = true; last = 'recoverable'; at += 1; }
    else if (word === 'DEVICE' && upper[at + 1] === 'TYPE' && words[at + 2] !== undefined) { device = words[at + 2].text.replace(/^'|'$/g, '').toUpperCase(); last = 'device'; at += 3; }
    else if (word === 'TAG' && words[at + 1] !== undefined) { tag = words[at + 1].text.replace(/^'|'$/g, '').toUpperCase(); last = 'tag'; at += 2; }
    else if (word === 'COMPLETED' && (upper[at + 1] === 'BEFORE' || upper[at + 1] === 'AFTER') && words[at + 2] !== undefined) {
      completed = `COMPLETED ${upper[at + 1]} ${words[at + 2].text}`; last = 'completed'; at += 3;
    } else if (word === 'COMPLETED' && upper[at + 1] === 'BETWEEN' && upper[at + 3] === 'AND' && words[at + 4] !== undefined) {
      completed = `COMPLETED BETWEEN ${words[at + 2].text} AND ${words[at + 4].text}`; last = 'completed'; at += 5;
    } else break;
    filters += 1;
  }
  if (at < words.length) return filters > 0 || view === 'BY_FILE' ? failure() : null;
  if (!recoverable && view === undefined && !verbose && device === undefined && filters < 2) return null;
  if (filters === 0 && !leadingRecoverable && !verbose && !byBackup) return null;
  return { kind: 'request', request: { view: view ?? 'DETAIL', ...(scope === undefined ? {} : { scope }), ...(completed === undefined ? {} : { completed }), ...(tag === undefined ? {} : { tag }), ...(device === undefined ? {} : { device }), recoverable } };
}

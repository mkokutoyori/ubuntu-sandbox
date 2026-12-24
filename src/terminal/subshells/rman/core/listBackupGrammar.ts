export type ListBackupView = 'SUMMARY' | 'DETAIL' | 'BY_FILE';

export interface ListBackupRequest {
  readonly view: ListBackupView;
  readonly scope?: string;
  readonly completed?: string;
  readonly tag?: string;
  readonly device?: string;
  readonly recoverable: boolean;
}

const SCOPE = /^(?:DATABASE|DATAFILE\s+\d+|TABLESPACE\s+\S+|ARCHIVELOG\s+ALL|CONTROLFILE|SPFILE)/i;

function wordsOf(statement: string): string[] {
  return [...statement.matchAll(/'[^']*'|[^\s']+/g)].map(match => match[0]);
}

export function parseListBackup(statement: string): ListBackupRequest | null {
  const words = wordsOf(statement.trim().replace(/;$/, ''));
  const upper = words.map(word => word.toUpperCase());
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
  let filters = 0;
  if (upper[at] === 'OF') {
    const rest = words.slice(at + 1).join(' ');
    const matched = SCOPE.exec(rest);
    if (matched === null) return null;
    scope = `OF ${matched[0].toUpperCase().replace(/\s+/g, ' ')}`;
    at += 1 + matched[0].trim().split(/\s+/).length;
  } else if (leadingRecoverable && at < words.length) {
    return null;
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
    if (word === 'RECOVERABLE') { recoverable = true; at += 1; }
    else if (word === 'DEVICE' && upper[at + 1] === 'TYPE' && words[at + 2] !== undefined) { device = words[at + 2].replace(/^'|'$/g, '').toUpperCase(); at += 3; }
    else if (word === 'TAG' && words[at + 1] !== undefined) { tag = words[at + 1].replace(/^'|'$/g, '').toUpperCase(); at += 2; }
    else if (word === 'COMPLETED' && (upper[at + 1] === 'BEFORE' || upper[at + 1] === 'AFTER') && words[at + 2] !== undefined) {
      completed = `COMPLETED ${upper[at + 1]} ${words[at + 2]}`; at += 3;
    } else if (word === 'COMPLETED' && upper[at + 1] === 'BETWEEN' && upper[at + 3] === 'AND' && words[at + 4] !== undefined) {
      completed = `COMPLETED BETWEEN ${words[at + 2]} AND ${words[at + 4]}`; at += 5;
    } else break;
    filters += 1;
  }
  if (at < words.length) return null;
  if (!recoverable && view === undefined && !verbose && device === undefined && filters < 2) return null;
  if (filters === 0 && !leadingRecoverable && !verbose && !byBackup) return null;
  return { view: view ?? 'DETAIL', ...(scope === undefined ? {} : { scope }), ...(completed === undefined ? {} : { completed }), ...(tag === undefined ? {} : { tag }), ...(device === undefined ? {} : { device }), recoverable };
}

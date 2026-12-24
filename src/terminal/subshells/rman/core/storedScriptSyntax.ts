import { rmanErrorMessage, type RmanError } from './RmanError';
import { RMAN_VERB_KEYWORDS } from './verbKeywords';
import { incompleteCommandExpectation, keywordExpectationAfterValue, keywordExpectationBefore } from './measuredIncompleteCommands';
import { strayWordAfterPrefix } from './measuredStrayWords';
import {
  RMAN_ERRORS, RMAN_LIST_KEYWORDS, RMAN_SCRIPT_BODY_KEYWORDS, RMAN_TOP_LEVEL_KEYWORDS, rmanFailure, rmanMessage, rmanStack,
} from './RmanMessages';

const REFUSED_SINGLE: ReadonlySet<string> = new Set(['PRINT', 'EXIT', 'QUIT', 'CONNECT', 'REGISTER', 'UNREGISTER', 'IMPORT', 'SPOOL', 'LIST', 'RUN']);
const REFUSED_PAIRS: ReadonlySet<string> = new Set(['DROP CATALOG', 'CREATE CATALOG']);

export interface RefusedStatement {
  readonly found: string;
  readonly index: number;
}

export function topLevelSyntaxError(found: string): RmanError {
  return rmanFailure(RMAN_ERRORS.RMAN_01009_FOUND_KEYWORD, found, RMAN_TOP_LEVEL_KEYWORDS);
}

export function listSyntaxError(found: string, column: number): RmanError {
  return rmanStack(
    RMAN_ERRORS.RMAN_00558,
    rmanMessage(RMAN_ERRORS.RMAN_01009_FOUND_KEYWORD, found, RMAN_LIST_KEYWORDS),
    rmanMessage(RMAN_ERRORS.RMAN_01007_AT, 1, column),
  );
}

export function scriptBodySyntaxError(found: string, line: number, column: number): RmanError {
  return rmanStack(
    RMAN_ERRORS.RMAN_00558,
    rmanMessage(RMAN_ERRORS.RMAN_01009_FOUND_KEYWORD, found, RMAN_SCRIPT_BODY_KEYWORDS),
    rmanMessage(RMAN_ERRORS.RMAN_01007_AT, line, column),
  );
}

export function firstRefusedStatement(text: string): RefusedStatement | null {
  let start = 0;
  let quote: string | null = null;
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i];
    if (quote !== null) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch !== ';' && i !== text.length) continue;
    const statement = text.slice(start, i);
    const lead = statement.length - statement.trimStart().length;
    const words = statement.trim().split(/\s+/);
    const pair = `${words[0] ?? ''} ${words[1] ?? ''}`.toUpperCase();
    if (REFUSED_PAIRS.has(pair)) return { found: pair.toLowerCase(), index: start + lead };
    if (REFUSED_SINGLE.has((words[0] ?? '').toUpperCase())) return { found: words[0].toLowerCase(), index: start + lead };
    start = i + 1;
  }
  return null;
}

export const REPORT_NEED_BACKUP_KEYWORDS = 'application, database, database root, datafile, days, device, incremental, of, pluggable, recovery, redundancy, tablespace, tag, using, with, ;';
const REPORT_NEED_BACKUP_AFTER_SCOPE = 'device, of, tag, using, with, comma, ;';

const VERBS_BEYOND_THE_LISTED_ONES = 'rename, replace, report, reset, restore, resync, revoke, rollback, run, select, send, set, setlimit, show, shutdown, spool, sql, startup, switch, transport, truncate, unregister, update, upgrade, validate, summary, verbose, by, file, of';

const KNOWN_KEYWORDS: ReadonlySet<string> = new Set(
  [VERBS_BEYOND_THE_LISTED_ONES, REPORT_NEED_BACKUP_KEYWORDS, REPORT_NEED_BACKUP_AFTER_SCOPE, 'need, backup, window, using, with, type, disk, sbt, append, cancel, available, skip, blockrecover, thread, rman, output, keep, days, none', RMAN_TOP_LEVEL_KEYWORDS, RMAN_LIST_KEYWORDS, ...Object.values(RMAN_VERB_KEYWORDS)]
    .flatMap(list => list.split(',').map(word => word.trim().toLowerCase()))
    .filter(word => word !== ''));

function identifierError(found: string, list: string, column: number, bad?: string): RmanError {
  return rmanStack(
    RMAN_ERRORS.RMAN_00558,
    rmanMessage(RMAN_ERRORS.RMAN_01009_FOUND_KEYWORD, found, list),
    ...(bad === undefined ? [] : [rmanMessage(RMAN_ERRORS.RMAN_01008_BAD_IDENTIFIER, bad)]),
    rmanMessage(RMAN_ERRORS.RMAN_01007_AT, 1, column),
  );
}

export function unknownWordSyntaxError(statement: string): RmanError | null {
  const words = statement.trim().split(/\s+/);
  const first = words[0] ?? '';
  const verb = first.toUpperCase();
  if (!KNOWN_KEYWORDS.has(first.toLowerCase()) || !(VERBS_BEYOND_THE_LISTED_ONES.split(', ').concat(RMAN_TOP_LEVEL_KEYWORDS.split(', '))).includes(first.toLowerCase())) {
    const known = KNOWN_KEYWORDS.has(first.toLowerCase());
    return identifierError(known ? first.toLowerCase() : 'identifier', RMAN_TOP_LEVEL_KEYWORDS, statement.indexOf(first) + 1, known ? undefined : first);
  }
  const list = verb === 'LIST' ? RMAN_LIST_KEYWORDS : RMAN_VERB_KEYWORDS[verb];
  const second = words[1];
  if (list === undefined || second === undefined || KNOWN_KEYWORDS.has(second.toLowerCase()) || !/^[A-Za-z_][\w$#]*$/.test(second)) return null;
  return identifierError('identifier', list, statement.indexOf(second, first.length) + 1, second);
}

export function allocateChannelOutsideRunError(statement: string): RmanError | null {
  const head = /^\s*ALLOCATE\s+CHANNEL\s+(?!FOR\b)([A-Za-z_][\w$#]*)/i.exec(statement);
  if (head === null) return null;
  return identifierError('identifier', 'for', head[0].length - head[1].length + 1, head[1]);
}

export function spoolLogWordError(statement: string): RmanError | null {
  const text = statement.trim().replace(/;$/, '');
  const head = /^SPOOL\s+LOG\s+([A-Za-z_][\w$#]*)/i.exec(text);
  if (head === null || /^(?:TO|OFF)$/i.test(head[1])) return null;
  const word = head[1].toLowerCase();
  const known = KNOWN_KEYWORDS.has(word);
  return identifierError(known ? word : 'identifier', 'off, to', head[0].length - word.length + 1, known ? undefined : head[1]);
}

export function listArchivelogRangeKeywords(range: string): string {
  if (/^ALL\b/i.test(range) || /\bBACKED\s+UP\b/i.test(range)) return LIST_BACKUP_FILTER_KEYWORDS;
  const threaded = /\bTHREAD\b/i.test(range);
  const byScn = /\bSCN\b/i.test(range);
  const openFrom = /^FROM\s+(?:SEQUENCE|SCN)\b/i.test(range) && !/\bUNTIL\b/i.test(range) && !threaded;
  const words = ['all', 'backed', 'completed', 'device', 'for', 'guid', ...(openFrom && !byScn ? ['high'] : []), 'incarnation', 'like', 'recoverable', 'tag', ...(threaded || byScn ? [] : ['thread']), ...(openFrom ? ['until'] : []), ';'];
  return words.join(', ');
}

const LIST_ARCHIVELOG_CONTINUATIONS: ReadonlySet<string> = new Set(['backed', 'completed', 'device', 'for', 'guid', 'like', 'recoverable', 'tag', 'thread', 'incarnation', 'all']);

export function listArchivelogTailError(statement: string, rangePattern: string): RmanError | null {
  const text = statement.trim().replace(/;$/, '');
  const bareClause = new RegExp(`^LIST\\s+ARCHIVELOG\\s+(?:${rangePattern})\\s+(COMPLETED|TAG)$`, 'i').exec(text);
  if (bareClause !== null) {
    return identifierError(';', bareClause[1].toUpperCase() === 'TAG' ? 'like, double-quoted-string, identifier, single-quoted-string, ' : 'after, before, between', text.length + 1);
  }
  const head = new RegExp(`^LIST\\s+(?:EXPIRED\\s+)?ARCHIVELOG\\s+(${rangePattern})\\s+([A-Za-z_][\\w$#]*)`, 'i').exec(text);
  if (head === null) return null;
  const word = head[2].toLowerCase();
  if (LIST_ARCHIVELOG_CONTINUATIONS.has(word)) return null;
  const list = listArchivelogRangeKeywords(head[1]);
  if (list.split(', ').some(entry => entry.split(' ')[0] === word)) return null;
  const known = KNOWN_KEYWORDS.has(word);
  return identifierError(known ? word : 'identifier', list, head[0].length - word.length + 1, known ? undefined : head[2]);
}

export function listCopyTailError(statement: string): RmanError | null {
  const text = statement.trim();
  const datafileCopies = /^LIST\s+DATAFILECOPY\s+ALL\s+(?!FOR\b|NODUPLICATES\b)([^\s;]+)/i.exec(text);
  if (datafileCopies !== null) return wordError(datafileCopies[1], 'for, noduplicates, ;', datafileCopies[0].length - datafileCopies[1].length + 1);
  const raftlog = /^LIST\s+RAFTLOG\s+ALL\s+([^\s;]+)/i.exec(text);
  if (raftlog !== null) return wordError(raftlog[1], 'backed, completed, device, for, guid, like, of, recoverable, ruincarnation, tag, ;', raftlog[0].length - raftlog[1].length + 1);
  const controlfileCopies = /^LIST\s+CONTROLFILECOPY\s+(ALL)\b/i.exec(text);
  return controlfileCopies === null ? null : wordError(controlfileCopies[1], 'tag, double-quoted-string, integer, single-quoted-string', controlfileCopies[0].length - controlfileCopies[1].length + 1);
}

export function switchDatafileOutsideBlockError(statement: string): RmanError | null {
  const text = statement.trim().replace(/;$/, '');
  const bare = /^SWITCH\s+DATAFILE\s+\d+(?:\s*,\s*\d+)*$/i.exec(text);
  if (bare !== null) return identifierError(';', 'to, comma', text.length + 1);
  const all = /^SWITCH\s+DATAFILE\s+(ALL)$/i.exec(text);
  return all === null ? null : wordError(all[1], 'double-quoted-string, integer, single-quoted-string', text.length - all[1].length + 1);
}

const BLOCKRECOVER_WORDS = 'allow, archivelog, auxiliary, check, clear, corruption, datafile, datapump, delete, drop, dump, exclude, file_name_convert, from, frompreplugin, from service, nonlogged, noparallel, noredo, notableimport, parallel, pfile, plugin dblink, plugin file, preview, remap, restore, section, skip offline, skip readonly, tablespace, test, to, undo, using, validate, comma, ;';
const BLOCKRECOVER_FROM_WORDS = 'allow, archivelog, auxiliary, check, clear, datapump, delete, drop, dump, exclude, file_name_convert, from, frompreplugin, from service, nonlogged, noparallel, noredo, notableimport, parallel, pfile, plugin dblink, plugin file, preview, remap, restore, section, skip offline, skip readonly, test, undo, using, validate, comma, ;';

export function blockrecoverTailError(statement: string): RmanError | null {
  const text = statement.trim().replace(/;$/, '');
  const end = text.length + 1;
  if (/^BLOCKRECOVER\s+DATAFILE\s+\d+\s+BLOCK$/i.test(text)) return identifierError(';', 'integer', end);
  if (/^BLOCKRECOVER\s+DATAFILE\s+\d+\s+BLOCK\s+\d+\s+FROM\s+TAG$/i.test(text)) return identifierError(';', 'like, double-quoted-string, identifier, single-quoted-string, ', end);
  const plain = /^BLOCKRECOVER\s+DATAFILE\s+\d+\s+BLOCK\s+\d+\s+([A-Za-z_]\w*)$/i.exec(text);
  const fromSet = /^BLOCKRECOVER\s+DATAFILE\s+\d+\s+BLOCK\s+\d+\s+FROM\s+BACKUPSET\s+([A-Za-z_]\w*)$/i.exec(text);
  const found = fromSet ?? plain;
  if (found === null) return null;
  const list = fromSet === null ? BLOCKRECOVER_WORDS : BLOCKRECOVER_FROM_WORDS;
  if (list.split(',').map(item => item.trim().split(/\s+/)[0]).includes(found[1].toLowerCase())) return null;
  return wordError(found[1], list, end - found[1].length);
}

const VALIDATE_AFTER_SECTION_SIZE_WORDS = 'check, device, from, g, k, mirror, m, noexclude, nonlogged, section, skip offline, skip readonly, skipinaccessible, ;';

export function validateSectionTailError(statement: string): RmanError | null {
  const text = statement.trim().replace(/;$/, '');
  const end = text.length + 1;
  if (/^VALIDATE\s+DATAFILE\s+\d+\s+SECTION\s+SIZE$/i.test(text)) return identifierError(';', 'integer, ', end);
  const glued = /^VALIDATE\s+DATAFILE\s+\d+\s+SECTION\s+(\d+)\S*$/i.exec(text);
  if (glued !== null) return identifierError('integer', 'size', text.length - glued[0].split(/\s+/).pop()!.length + 1);
  const bad = /^VALIDATE\s+DATAFILE\s+\d+\s+SECTION\s+SIZE\s+\d+([A-Za-z_]\w*)$/i.exec(text);
  if (bad !== null && !['g', 'k', 'm'].includes(bad[1].toLowerCase())) return wordError(bad[1], VALIDATE_AFTER_SECTION_SIZE_WORDS, end - bad[1].length);
  const checked = /^VALIDATE\s+CHECK\s+LOGICAL\s+DATAFILE\s+\d+\s+(SECTION)\b/i.exec(text);
  if (checked !== null) return identifierError('section', 'block, include, plus, comma, ;', checked[0].length - checked[1].length + 1);
  return null;
}

export function recoverableArchivelogTailError(statement: string): RmanError | null {
  const head = /^LIST\s+RECOVERABLE\s+ARCHIVELOG\s+ALL\s+([^\s;]+)/i.exec(statement.trim());
  return head === null ? null : wordError(head[1], ';', head[0].length - head[1].length + 1);
}

export const LIST_BACKUP_FILTER_KEYWORDS = 'backed, completed, device, for, guid, like, recoverable, tag, ;';
export const LIST_BACKUP_DEVICE_KEYWORDS = 'backed, completed, device, for, guid, like, recoverable, tag, comma, ;';
export const LIST_BACKUP_RECOVERABLE_KEYWORDS = 'backed, completed, device, for, guid, high, like, recoverable, tag, to restore point, until restore point, until, ;';
export const LIST_RECOVERABLE_BACKUP_KEYWORDS = 'of, ;';

export function listBackupSyntaxError(found: string, list: string, column: number): RmanError {
  return identifierError(found, list, column);
}

export function listBackupClauseOrderError(statement: string): RmanError | null {
  const afterSummary = /^LIST\s+BACKUP\s+(?:SUMMARY|VERBOSE)\s+(OF|BY)\b/i.exec(statement);
  if (afterSummary !== null) {
    const word = afterSummary[1];
    return identifierError(word.toLowerCase(), LIST_BACKUP_FILTER_KEYWORDS, afterSummary[0].length - word.length + 1);
  }
  return null;
}

export function reportNeedBackupSyntaxError(statement: string, clauseStart: number): RmanError {
  const afterScope = /^(?:TABLESPACE\s+[\w$#]+(?:\s*,\s*[\w$#]+)*|DATAFILE\s+\d+(?:\s*,\s*\d+)*)\s+(\S+)/i.exec(statement.slice(clauseStart));
  if (afterScope !== null) {
    const word = afterScope[1];
    const known = KNOWN_KEYWORDS.has(word.toLowerCase());
    return identifierError(known ? word.toLowerCase() : 'identifier', REPORT_NEED_BACKUP_AFTER_SCOPE, clauseStart + afterScope[0].length - word.length + 1, known ? undefined : word);
  }
  const word = statement.slice(clauseStart).trim().split(/\s+/)[0] ?? '';
  const known = KNOWN_KEYWORDS.has(word.toLowerCase());
  return identifierError(known ? word.toLowerCase() : 'identifier', REPORT_NEED_BACKUP_KEYWORDS, clauseStart + 1, known ? undefined : word);
}

const BACKUP_CLAUSE_HEAD = 'application, archivelog, auxiliary, backuppiece, backupset, backup, channel, controlfilecopy, copy, current, database, database root, datafilecopy, datafile, datapump, datapump backup, db_recovery_file_dest, delete, diskratio, filesperset, force, format, from, include, keep, maxsetsize, noexclude, nokeep, not, passwordfile, plus, pluggable, pool, raftlog, recovery, reuse, section, skip offline, skip readonly, skipinaccessible, spfile, tablespace, tag, to, xml backup';
const BACKUP_CLAUSE_LISTS: Readonly<Record<string, string>> = {
  DATABASE: `${BACKUP_CLAUSE_HEAD}, (, ;`,
  TABLESPACE: `${BACKUP_CLAUSE_HEAD}, colon, comma, (, ;`,
  DATAFILE: `${BACKUP_CLAUSE_HEAD}, comma, (, ;`,
};
const BACKUP_ACCEPTED_WORDS: ReadonlySet<string> = new Set('input, scn, sequence, until, time, all, forever, copies, times, backed, up, size, level, plus, as, with, at, logical, noncompressed, optimized, name, device, type, disk, sbt, thread, between, and, of, by, like, controlfile, datafile, archivelog, delete, input'.split(', '));
const BACKUP_CLAUSE_STARTERS: ReadonlySet<string> = new Set(BACKUP_CLAUSE_HEAD.split(', ').map(item => item.split(' ')[0]));
const BACKUP_TAG_VALUE_LIST = 'double-quoted-string, identifier, single-quoted-string, ';

export type BackupTailVerdict =
  | { readonly kind: 'syntax'; readonly error: RmanError }
  | { readonly kind: 'pluggable'; readonly name: string }
  | { readonly kind: 'channel'; readonly name: string }
  | null;

function backupTokens(text: string, offset: number): Array<{ text: string; index: number; quoted: boolean }> {
  const tokens: Array<{ text: string; index: number; quoted: boolean }> = [];
  const pattern = /'[^']*'|"[^"]*"|[\w$#.\/-]+|[,()=]/g;
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
    tokens.push({ text: match[0], index: offset + match.index, quoted: /^['"]/.test(match[0]) });
  }
  return tokens;
}

export function backupTailVerdict(statement: string, allocatedChannels: ReadonlySet<string>): BackupTailVerdict {
  const head = /^BACKUP\s+(DATABASE|TABLESPACE|DATAFILE)\b/i.exec(statement);
  if (head === null) return null;
  const scope = head[1].toUpperCase();
  const tokens = backupTokens(statement.slice(head[0].length), head[0].length);
  const list = BACKUP_CLAUSE_LISTS[scope];
  let previous: { text: string; quoted: boolean } | null = null;
  let inScopeList = scope !== 'DATABASE';
  let scopeValueSeen = false;
  for (const [position, token] of tokens.entries()) {
    const word = token.text.toLowerCase();
    const known = KNOWN_KEYWORDS.has(word) || BACKUP_ACCEPTED_WORDS.has(word) || BACKUP_CLAUSE_STARTERS.has(word);
    const isWord = !token.quoted && /^[A-Za-z_][\w$#]*$/.test(token.text);
    if (!token.quoted && (word === 'comment' || word === 'check' || word === 'maxpiecesize' || word === 'compressed' || word === 'cumulative')) {
      return { kind: 'syntax', error: identifierError(word, inScopeList ? list : BACKUP_CLAUSE_LISTS.DATABASE, token.index + 1) };
    }
    if (word === 'channel') {
      const name = tokens[position + 1]?.text;
      if (name !== undefined && !allocatedChannels.has(name.toUpperCase())) return { kind: 'channel', name: name.toUpperCase() };
    }
    if (inScopeList && word === ',') {
      previous = token;
      continue;
    }
    if (inScopeList && !known && !token.quoted) {
      if (scopeValueSeen && previous?.text !== ',') {
        return { kind: 'syntax', error: identifierError('identifier', list, token.index + 1, token.text) };
      }
      scopeValueSeen = true;
      previous = token;
      continue;
    }
    inScopeList = false;
    if (isWord && !known && position === 0 && scope === 'DATABASE') return { kind: 'pluggable', name: token.text.toUpperCase() };
    if (isWord && !known && previous !== null && (previous.quoted || /^\d+$/.test(previous.text))) {
      return { kind: 'syntax', error: identifierError('identifier', list, token.index + 1, token.text) };
    }
    previous = token;
  }
  if (previous === null) return null;
  if (previous.text.toLowerCase() === 'tag') {
    return { kind: 'syntax', error: identifierError(';', BACKUP_TAG_VALUE_LIST, statement.length + 1) };
  }
  return null;
}

export function incompleteStatementError(statement: string): RmanError | null {
  const expected = incompleteCommandExpectation(statement);
  return expected === undefined ? null : identifierError(';', expected, statement.length + 1);
}

export function maintenanceChannelIncompleteError(statement: string): RmanError | null {
  const text = statement.trim();
  return /^ALLOCATE\s+CHANNEL\s+FOR\s+MAINTENANCE$/i.test(text) ? identifierError(';', 'device, type', text.length + 1) : null;
}

const DATAFILECOPY_ITEM = `(?:\\d+|'[^']*'|"[^"]*")`;
const CROSSCHECKED_DATAFILECOPY = new RegExp(`^((?:CROSSCHECK|DELETE(?:\\s+NOPROMPT)?(?:\\s+EXPIRED)?)\\s+DATAFILECOPY\\s*)(ALL\\b|(?:TAG|LIKE)\\b\\s*(?:'[^']*'|"[^"]*"|[A-Za-z_][\\w$#]*)?|${DATAFILECOPY_ITEM}(?:\\s*,\\s*${DATAFILECOPY_ITEM})*)?`, 'i');

function crosscheckDatafilecopyError(text: string): RmanError | null {
  const read = CROSSCHECKED_DATAFILECOPY.exec(text);
  if (read === null) return null;
  const tail = text.slice(read[0].length);
  const next = /^\s*(\S+)/.exec(tail)?.[1] ?? ';';
  const column = tail.trim() === '' ? text.length + 1 : text.length - tail.trimStart().length + 1;
  const found = (list: string): RmanError => {
    const word = next.toLowerCase();
    const known = !/^[a-z_]/.test(word) || KNOWN_KEYWORDS.has(word);
    return identifierError(known ? word : 'identifier', list, column, known ? undefined : next);
  };
  if (read[2] === undefined) return found('all, like, tag, double-quoted-string, integer, single-quoted-string');
  if (/^TAG\s*$/i.test(read[2])) return found('double-quoted-string, identifier, single-quoted-string, ');
  if (tail.trim() === '' || /^DELETE\b/i.test(text) || /^\s*(?:DEVICE\s+TYPE\b|NODUPLICATES\b)/i.test(tail)) return null;
  return found('device, noduplicates, comma, ;');
}

export function controlfileCopyKeywordError(statement: string): RmanError | null {
  const text = statement.trim();
  const datafileCopy = crosscheckDatafilecopyError(text);
  if (datafileCopy !== null) return datafileCopy;
  const crosscheck = /^CROSSCHECK\s+CONTROLFILECOPY\s+(ALL)\b/i.exec(text);
  if (crosscheck !== null) return identifierError('all', 'tag, double-quoted-string, integer, single-quoted-string', crosscheck[0].length - 2);
  const validate = /^VALIDATE\s+CONTROLFILECOPY\s+(TAG)\b/i.exec(text);
  if (validate !== null) return identifierError('tag', 'all, like, double-quoted-string, single-quoted-string', validate[0].length - 2);
  const backupCopy = /^(?:BACKUP|VALIDATE)\s+DATAFILECOPY\s+(TAG)\b/i.exec(text);
  if (backupCopy !== null) return identifierError('tag', 'all, from, like, double-quoted-string, single-quoted-string', backupCopy[0].length - 2);
  const copyOf = /^VALIDATE\s+COPY\s+OF\s+(CONTROLFILE)\b/i.exec(text);
  if (copyOf !== null) return identifierError('controlfile', 'application, database, database root, datafile, pluggable, tablespace', copyOf[0].length - 10);
  return null;
}

const SHOW_TARGET = /^SHOW\s+(?:ALL|(?:DEFAULT\s+)?DEVICE\s+TYPE|RETENTION\s+POLICY|BACKUP\s+OPTIMIZATION|CONTROLFILE\s+AUTOBACKUP(?:\s+FORMAT)?|DATAFILE\s+BACKUP\s+COPIES|ARCHIVELOG\s+(?:BACKUP\s+COPIES|DELETION\s+POLICY)|MAXSETSIZE|ENCRYPTION\s+(?:ALGORITHM|FOR\s+DATABASE)|COMPRESSION\s+ALGORITHM|SNAPSHOT\s+CONTROLFILE\s+NAME|AUXNAME|DB_UNIQUE_NAME|EXCLUDE)\b/i;

export function showTrailingError(statement: string): RmanError | null {
  const text = statement.trim();
  const channel = /^SHOW\s+CHANNEL\s+(?!FOR\b)([A-Za-z_]\w*)/i.exec(text);
  if (channel !== null) return wordError(channel[1], 'for device, for, ;', channel[0].length - channel[1].length + 1);
  const backup = /^SHOW\s+BACKUP\s+(?!OPTIMIZATION\b)([A-Za-z_]\w*)/i.exec(text);
  if (backup !== null && KNOWN_KEYWORDS.has(backup[1].toLowerCase())) return identifierError(backup[1].toLowerCase(), 'optimization', backup[0].length - backup[1].length + 1);
  const target = SHOW_TARGET.exec(text);
  if (target === null) return null;
  const rest = text.slice(target[0].length);
  const next = /^\s*(\S+)(?:\s+(\S+))?/.exec(rest);
  if (next === null) return null;
  const word = next[1];
  const column = target[0].length + rest.indexOf(word) + 1;
  if (word.toLowerCase() === 'for') {
    const after = next[2];
    if (after === undefined || after.toLowerCase() === 'db_unique_name') return null;
    if (after.toLowerCase() === 'device') return identifierError('for device', 'for, ;', column);
    return wordError(after, 'db_unique_name', column + 4);
  }
  if (!/^[A-Za-z_][\w$#]*$/.test(word) && !/^\d+$/.test(word)) return null;
  const known = KNOWN_KEYWORDS.has(word.toLowerCase());
  if (/^\d+$/.test(word)) return identifierError('integer', 'for, ;', column);
  return known ? identifierError(word.toLowerCase(), 'for, ;', column) : null;
}

function tokenError(token: string, list: string, column: number): RmanError {
  const literal = LITERAL_TOKEN_KINDS.find(([pattern]) => pattern.test(token))?.[1];
  return literal === undefined ? wordError(token, list, column) : identifierError(literal, list, column);
}

function wordError(word: string, list: string, column: number): RmanError {
  const known = KNOWN_KEYWORDS.has(word.toLowerCase());
  return identifierError(known ? word.toLowerCase() : 'identifier', list, column, known ? undefined : word);
}

const ALLOCATE_CHANNEL_OPTIONS = 'auxiliary, connect, format, input, maxopenfiles, maxpiecesize, parms, rate, send, to, ;';
const ALLOCATE_CHANNEL_VALUED = new Set(['connect', 'format', 'input', 'maxopenfiles', 'maxpiecesize', 'parms', 'rate', 'send', 'to']);

export function allocateChannelOptionError(statement: string): RmanError | null {
  const text = statement.trim().replace(/;$/, '');
  const head = /^ALLOCATE\s+(?:AUXILIARY\s+)?CHANNEL\s+\S+\s+DEVICE\s+TYPE\s+(?:DISK|SBT)\b/i.exec(text);
  if (head === null) return null;
  const tail = text.slice(head[0].length);
  const tokens = [...tail.matchAll(/'[^']*'|"[^"]*"|\S+/g)];
  for (let index = 0; index < tokens.length; index++) {
    const word = tokens[index][0];
    const column = head[0].length + tokens[index].index! + 1;
    if (!ALLOCATE_CHANNEL_VALUED.has(word.toLowerCase())) return wordError(word, ALLOCATE_CHANNEL_OPTIONS, column);
    const value = tokens[index + 1];
    if (value === undefined) return word.toLowerCase() === 'maxpiecesize' ? identifierError(';', 'integer, ', text.length + 1) : null;
    index++;
  }
  return null;
}

const LIST_AFTER_DATABASE_SCOPE = 'application, archivelog, backed, by, completed, controlfile, database, database root, datafile, device, foreign, for, guid, like, plugin file, pluggable, raftlog, recoverable, root, skip, spfile, summary, tablespace, tag, double-quoted-string, identifier, single-quoted-string, ;';
const LIST_BACKUP_AFTER_DATAFILE_NUMBER = 'application, archivelog, backed, by, completed, controlfile, database, database root, datafile, device, foreign, for, guid, like, plugin file, pluggable, raftlog, recoverable, spfile, summary, tablespace, tag, comma, ;';
const LIST_BACKUP_AFTER_TABLESPACE_NAME = 'application, archivelog, backed, by, completed, controlfile, database, database root, datafile, device, foreign, for, guid, like, plugin file, pluggable, raftlog, recoverable, spfile, summary, tablespace, tag, colon, comma, ;';
const LIST_COPY_AFTER_DATAFILE_NUMBER = 'application, archivelog, backed, completed, controlfile, database, database root, datafile, device, foreign, for, guid, like, plugin file, pluggable, raftlog, recoverable, spfile, tablespace, tag, comma, ;';

export function listScopeStrayError(statement: string): RmanError | null {
  const text = statement.trim().replace(/;$/, '');
  const notBackedUp = /^LIST\s+BACKUP\s+OF\s+DATABASE\s+(NOT)\b/i.exec(text);
  if (notBackedUp !== null) return identifierError('not', LIST_AFTER_DATABASE_SCOPE, notBackedUp[0].length - notBackedUp[1].length + 1);
  const datafile = /^LIST\s+(BACKUP|COPY)\s+OF\s+DATAFILE\s+\d+\s+(\d+)\b/i.exec(text);
  if (datafile !== null) return identifierError('integer', datafile[1].toUpperCase() === 'BACKUP' ? LIST_BACKUP_AFTER_DATAFILE_NUMBER : LIST_COPY_AFTER_DATAFILE_NUMBER, datafile[0].length - datafile[2].length + 1);
  const tablespace = /^LIST\s+BACKUP\s+OF\s+TABLESPACE\s+\S+\s+(\d+)\b/i.exec(text);
  return tablespace === null ? null : identifierError('integer', LIST_BACKUP_AFTER_TABLESPACE_NAME, tablespace[0].length - tablespace[1].length + 1);
}

const AFTER_DATABASE_NAME_WORDS: Readonly<Record<string, string>> = {
  'RESTORE': 'allforeign, application, archivelog, asdecrypted, asencrypted, backupset, channel, check, controlfile, database, database root, datafile, device, dump, exclude, farsync, file_name_convert, file, force, foreign, from, frompreplugin, from service, high, plugin dblink, plugin file, pluggable, preview, primary, raftlog, section, skip preplugin, skip readonly, skip, spfile, standby, tablespace, to restore point, transport file, transport list, until restore point, until, using, validate, xml file, comma, (, ;',
  'RECOVER': 'allow, application, archivelog, auxiliary, check, clear, database, database root, datapump, delete, drop, dump, exclude, file_name_convert, from, fromforeign, frompreplugin, from service, high, nonlogged, noparallel, noredo, notableimport, parallel, pfile, plugin dblink, plugin file, pluggable, preview, remap, restore, section, skip offline, skip readonly, skip, snapshot, tablespace, test, to restore point, undo, until restore point, until, using, validate, comma, ;',
  'VALIDATE': 'check, device, from, include, mirror, noexclude, nonlogged, plus, section, skip offline, skip readonly, skipinaccessible, comma, ;'
};

export function databaseNameStrayError(statement: string): RmanError | null {
  const text = statement.trim().replace(/;$/, '');
  const head = /^(RESTORE|RECOVER|VALIDATE)\s+DATABASE\s+([A-Za-z_][\w$#]*)\s+([^\s;]+)/i.exec(text);
  if (head === null) return null;
  const verb = head[1].toUpperCase();
  const list = AFTER_DATABASE_NAME_WORDS[verb];
  if (KNOWN_KEYWORDS.has(head[2].toLowerCase()) || list.split(', ').includes(head[3].toLowerCase())) return null;
  return wordError(head[3], list, head[0].length - head[3].length + 1);
}

export function catalogTagError(statement: string): RmanError | null {
  const text = statement.trim().replace(/;$/, '');
  const head = /^CATALOG\s+(?:BACKUPPIECE|CONTROLFILECOPY)\s+'[^']+'(?:\s*,\s*'[^']+')*\s+(TAG)\b/i.exec(text);
  return head === null ? null : wordError(head[1], 'comma, ;', head[0].length - head[1].length + 1);
}

const DEBUG_TYPES = 'all, duplicate, off, on, recover, restore, resync, sql';

export function debugSyntaxError(statement: string): RmanError | null {
  const parts = /^DEBUG(\s*)([^;]*);?\s*$/is.exec(statement.trim());
  if (parts === null || (parts[1] === '' && parts[2] !== '')) return null;
  const column = 5 + parts[1].length + 1;
  const tail = parts[2];
  if (tail === '') return identifierError(';', DEBUG_TYPES, column);
  const word = /^\S+/.exec(tail)?.[0] ?? '';
  if (!DEBUG_TYPES.split(', ').includes(word.toLowerCase())) return wordError(word, DEBUG_TYPES, column);
  const stray = /^OFF(\s+)(\S+)/i.exec(tail);
  return stray === null ? null : wordError(stray[2], 'newline, ;', column + 3 + stray[1].length);
}

export function backupBackupsetSyntaxError(statement: string): RmanError | null {
  const parts = /^BACKUP\s+BACKUPSET(\s*)([^;]*);?\s*$/i.exec(statement.trim());
  if (parts === null || (parts[1] === '' && parts[2] !== '')) return null;
  const column = 'BACKUP BACKUPSET'.length + parts[1].length + 1;
  const word = /^\S+/.exec(parts[2])?.[0];
  if (word === undefined) return identifierError(';', 'all, completed, from, integer', column);
  return /^(?:all|completed|from|\d+)/i.test(word) ? null : wordError(word, 'all, completed, from, integer', column);
}

export function statementGateError(statement: string): RmanError | null {
  return debugSyntaxError(statement) ?? backupBackupsetSyntaxError(statement) ?? catalogTagError(statement) ?? allocateChannelOptionError(statement) ?? databaseNameStrayError(statement) ?? listScopeStrayError(statement) ?? controlfileCopyKeywordError(statement) ?? blockrecoverTailError(statement) ?? validateSectionTailError(statement) ?? showTrailingError(statement) ?? configureSyntaxError(statement) ?? untilClauseError(statement) ?? backupStrayWordError(statement) ?? strayWordAfterPrefixError(statement);
}

function withoutWords(error: RmanError, words: readonly string[]): RmanError {
  return { ...error, message: error.message.replace(/expecting one of: "([^"]*)"/, (_whole, list: string) => `expecting one of: "${list.split(', ').filter(word => !words.includes(word)).join(', ')}"`) };
}

function shiftedToStatement(error: RmanError, line: number, column: number): RmanError {
  return { ...error, message: error.message.replace(/at line 1 column (\d+) file: standard input/, (_whole, offset: string) => `at line ${line} column ${Number(offset) + column - 1} file: standard input`) };
}

export function strayWordAfterPrefixError(statement: string): RmanError | null {
  const stray = strayWordAfterPrefix(statement);
  return stray === null ? null : wordError(stray.word, stray.list, stray.column);
}

export function untilClauseError(statement: string): RmanError | null {
  const text = statement.trim();
  const end = text.length + 1;
  const head = /^(RECOVER|RESTORE)\s+DATABASE\s+UNTIL\s+(\S+)/i.exec(text);
  const verb = head?.[1].toUpperCase();
  const kinds = verb === 'RECOVER' ? 'available, scn, sequence, time' : 'scn, sequence, time';
  const quotedTimes = 'double-quoted-string, single-quoted-string, ';
  const restorePointNames = 'double-quoted-string, identifier, single-quoted-string';
  const restorePoint = /^(?:RECOVER|RESTORE)\s+DATABASE\s+UNTIL\s+RESTORE\s+POINT\b/i.test(text);
  if (head !== null && !restorePoint && !kinds.split(', ').includes(head[2].toLowerCase())) {
    return wordError(head[2], kinds, head[0].length - head[2].length + 1);
  }
  const rules: ReadonlyArray<readonly [RegExp, (match: RegExpExecArray) => RmanError]> = [
    [/^(?:RECOVER|RESTORE)\s+DATABASE\s+UNTIL\s+TIME$/i, () => identifierError(';', quotedTimes, end)],
    [/^(?:RECOVER|RESTORE)\s+DATABASE\s+UNTIL\s+(?:SCN|SEQUENCE)$/i, () => identifierError(';', 'integer, ', end)],
    [/^RESTORE\s+ARCHIVELOG\s+UNTIL\s+RESTORE\s+POINT\b/i, match => identifierError('until restore point', 'all, from, high, like, low, scn, sequence, time, until', match[0].length - 'until restore point'.length + 1)],
    [/^(?:RECOVER|RESTORE)\s+(?:DATABASE|CONTROLFILE|SPFILE)\s+UNTIL\s+RESTORE\s+POINT$/i, () => identifierError(';', restorePointNames, end)],
    [/^(?:RECOVER|RESTORE)\s+DATABASE\s+UNTIL\s+RESTORE\s+POINT\s+(\d+)$/i, match => identifierError('integer', restorePointNames, end - match[1].length)],
    [/^SET\s+UNTIL\s+SEQUENCE\s+\d+\s+THREAD$/i, () => identifierError(';', 'integer, ', end)],
    [/^SET\s+UNTIL\s+SEQUENCE\s+\d+\s+THREAD\s+\d+\s+([A-Za-z_]\w*)$/i, match => wordError(match[1], 'newline, ;', end - match[1].length)],
    [/^RECOVER\s+DATABASE\s+UNTIL\s+AVAILABLE$/i, () => identifierError(';', 'redo', end)],
    [/^(?:RECOVER|RESTORE)\s+DATABASE\s+UNTIL\s+SEQUENCE\s+\d+\s+THREAD$/i, () => identifierError(';', 'integer, ', end)],
    [/^(?:RECOVER|RESTORE)\s+DATABASE\s+UNTIL\s+(?:SCN|SEQUENCE)\s+(?!\d)(\S+)$/i, match => wordError(match[1], 'integer, ', end - match[1].length)],
    [/^(?:RECOVER|RESTORE)\s+DATABASE\s+UNTIL\s+TIME\s+(?!['"])(\S+)$/i, match => wordError(match[1], quotedTimes, end - match[1].length)],
    [/^\w+\b.*?\bARCHIVELOG\s+FROM\s+SCN\s+\d+\s+UNTIL\s+(?!SCN\b)('[^']*'|"[^"]*"|[^\s;]+)/i, match => tokenError(match[1], 'scn', match[0].length - match[1].length + 1)],
    [/^\w+\b.*?\bARCHIVELOG\s+SCN\s+BETWEEN\s+\d+$/i, () => identifierError(';', 'and', end)],
  ];
  for (const [pattern, build] of rules) {
    const match = pattern.exec(text);
    if (match !== null) return build(match);
  }
  return null;
}

const BACKUP_AFTER_SCOPE_KEYWORDS = 'application, archivelog, auxiliary, backuppiece, backupset, backup, channel, controlfilecopy, copy, current, database, database root, datafilecopy, datafile, datapump, datapump backup, db_recovery_file_dest, delete, diskratio, filesperset, force, format, from, include, keep, maxsetsize, noexclude, nokeep, not, passwordfile, plus, pluggable, pool, raftlog, recovery, reuse, root, section, skip offline, skip readonly, skipinaccessible, spfile, tablespace, tag, to, xml backup, double-quoted-string, identifier, single-quoted-string, (, ;';
const BACKUP_AFTER_CONTROLFILE_KEYWORDS = 'application, archivelog, auxiliary, backuppiece, backupset, backup, channel, controlfilecopy, copy, current, database, database root, datafilecopy, datafile, datapump, datapump backup, db_recovery_file_dest, delete, diskratio, filesperset, force, format, for, from, include, keep, maxsetsize, noexclude, nokeep, not, passwordfile, plus, pluggable, pool, raftlog, recovery, reuse, section, skip offline, skip readonly, skipinaccessible, spfile, tablespace, tag, to, xml backup, (, ;';
const BACKUP_AFTER_LEVEL_KEYWORDS = 'all, application, archivelog, as, auxiliary, backuppiece, backupset, backup, channel, check, consistent, controlfilecopy, copies, copy, cumulative, current, database, database root, datafilecopy, datafile, datapump, datapump backup, db_file_name_convert, db_recovery_file_dest, device, diskratio, duration, filesperset, force, format, for, from, full, incremental, keep, maxsetsize, nochecksum, noexclude, nokeep, not, passwordfile, pluggable, pool, proxy, raftlog, recovery, reuse, section, skip offline, skip readonly, skipinaccessible, spfile, tablespace, tag, to, unplug into, validate, ';
const BACKUP_AFTER_SCOPE_WORDS: ReadonlySet<string> = new Set(BACKUP_AFTER_SCOPE_KEYWORDS.split(', ').map(word => word.trim()));

export function backupStrayWordError(statement: string): RmanError | null {
  const text = statement.trim();
  const word = (match: RegExpExecArray, group: number): { word: string; column: number } => ({ word: match[group], column: match[0].length - match[group].length + 1 });
  const afterDatabase = /^BACKUP\s+DATABASE\s+(SKIP(?!\s+(?:OFFLINE|READONLY|INACCESSIBLE)\b)|MAXCORRUPT|DURATION|CHECK)\b/i.exec(text);
  if (afterDatabase !== null) {
    const found = word(afterDatabase, 1);
    return identifierError(found.word.toLowerCase(), BACKUP_AFTER_SCOPE_KEYWORDS, found.column);
  }
  const afterScope = /^BACKUP\s+(ARCHIVELOG\s+ALL|SPFILE|CURRENT\s+CONTROLFILE)\s+([A-Za-z_][\w$#]*)$/i.exec(text);
  const controlfile = afterScope !== null && /^CURRENT/i.test(afterScope[1]);
  if (afterScope !== null && !BACKUP_AFTER_SCOPE_WORDS.has(afterScope[2].toLowerCase()) && !(controlfile && afterScope[2].toLowerCase() === 'for')) {
    const found = word(afterScope, 2);
    return identifierError('identifier', controlfile ? BACKUP_AFTER_CONTROLFILE_KEYWORDS : BACKUP_AFTER_CONTROLFILE_KEYWORDS.replace('force, format, for, from', 'force, format, from'), found.column, found.word);
  }
  const datafile = /^BACKUP\s+DATAFILE\s+([A-Za-z_][\w$#]*)$/i.exec(text);
  if (datafile !== null) {
    const found = word(datafile, 1);
    return identifierError('identifier', 'double-quoted-string, integer, single-quoted-string', found.column, found.word);
  }
  const afterLevel = /^BACKUP\s+INCREMENTAL\s+LEVEL\s+\d+\s+([A-Za-z_][\w$#]*)$/i.exec(text);
  if (afterLevel !== null && !BACKUP_AFTER_LEVEL_KEYWORDS.split(', ').includes(afterLevel[1].toLowerCase())) {
    const found = word(afterLevel, 1);
    return identifierError('identifier', BACKUP_AFTER_LEVEL_KEYWORDS, found.column, found.word);
  }
  const format = /^BACKUP\b.*?\bFORMAT\s+(\d+)\b/i.exec(text);
  if (format !== null) return identifierError('integer', 'new, double-quoted-string, single-quoted-string, ', word(format, 1).column);
  const filesPerSet = /^BACKUP\b.*?\bFILESPERSET\s+([A-Za-z_][\w$#]*)\b/i.exec(text);
  if (filesPerSet !== null) {
    const found = word(filesPerSet, 1);
    return identifierError('identifier', 'integer, ', found.column, found.word);
  }
  return null;
}

export function configureSyntaxError(statement: string): RmanError | null {
  const text = statement.trim();
  const end = text.length + 1;
  const rules: ReadonlyArray<readonly [RegExp, (match: RegExpExecArray) => RmanError]> = [
    [/^CONFIGURE\s+DEVICE\s+TYPE\s+(?!DISK\b|SBT\b|SBT_TAPE\b)[A-Za-z_]\w*$/i, () => identifierError(';', 'backup, clear, parallelism, sparse', end)],
    [/^CONFIGURE\s+DEVICE\s+TYPE\s+DISK$/i, () => identifierError(';', 'backup, clear, parallelism, sparse', end)],
    [/^CONFIGURE\s+DEVICE\s+TYPE\s+DISK\s+PARALLELISM$/i, () => identifierError(';', 'integer', end)],
    [/^CONFIGURE\s+DEVICE\s+TYPE\s+DISK\s+SPARSE$/i, () => identifierError(';', 'off, on', end)],
    [/^CONFIGURE\s+RETENTION\s+POLICY\s+TO\s+REDUNDANCY\s+([A-Za-z_]\w*)$/i, match => identifierError('identifier', 'integer, ', end - match[1].length, match[1])],
    [/^CONFIGURE\s+RETENTION\s+POLICY\s+TO\s+NONE\s+([A-Za-z_]\w*)\b/i, match => wordError(match[1], 'for, ;', match[0].length - match[1].length + 1)],
    [/^CONFIGURE\s+BACKUP\s+OPTIMIZATION\s+(?!ON$|OFF$|CLEAR$)([A-Za-z_]\w*)$/i, match => identifierError('identifier', 'clear, off, on', end - match[1].length, match[1])],
    [/^CONFIGURE\s+CONTROLFILE\s+AUTOBACKUP\s+(?!ON\b|OFF\b|CLEAR\b|FORMAT\b)([A-Za-z_]\w*)/i, match => wordError(match[1], 'clear, format, off, on', match[0].length - match[1].length + 1)],
    [/^CONFIGURE\s+DEVICE\s+TYPE\s+DISK\s+BACKUP\s+TYPE\s+TO\s+(?!BACKUPSET\b|COMPRESSED\b|COPY\b)([A-Za-z_]\w*)/i, match => wordError(match[1], 'backupset, compressed, copy', match[0].length - match[1].length + 1)],
    [/^CONFIGURE\s+ARCHIVELOG\s+DELETION\s+POLICY\s+TO\s+(?!APPLIED\b|BACKED\b|NONE\b|SHIPPED\b)([A-Za-z_]\w*)/i, match => wordError(match[1], 'applied, backed, none, shipped', match[0].length - match[1].length + 1)],
    [/^CONFIGURE\s+ENCRYPTION\s+FOR\s+DATABASE\s+(?!ON\b|OFF\b|CLEAR\b)([A-Za-z_]\w*)/i, match => wordError(match[1], 'clear, off, on', match[0].length - match[1].length + 1)],
    [/^CONFIGURE\s+MAXSETSIZE\s+TO\s+\d+(?![KMG]\b)([A-Za-z_]\w*)\b/i, match => wordError(match[1], 'for, g, k, m, ;', match[0].length - match[1].length + 1)],
    [/^CONFIGURE\s+CHANNEL\s+\d+\s+DEVICE\s+TYPE\s+DISK$/i, () => identifierError(';', 'auxiliary, clear, connect, format, input, maxopenfiles, maxpiecesize, parms, rate, send, to', end)],
    [/^CONFIGURE\s+(?:CONTROLFILE\s+AUTOBACKUP\s+FORMAT|DATAFILE\s+BACKUP\s+COPIES|ARCHIVELOG\s+BACKUP\s+COPIES)\s+(FOR)$/i, match => identifierError('for', 'for device', match[0].length - match[1].length + 1)],
    [/^CONFIGURE\s+DB_UNIQUE_NAME\s+(?:'[^']*'|"[^"]*"|[A-Za-z_]\w*)$/i, () => identifierError(';', 'clear, connect', end)],
    [/^CONFIGURE\s+DB_UNIQUE_NAME\s+(?:'[^']*'|"[^"]*"|[A-Za-z_]\w*)\s+CONNECT$/i, () => identifierError(';', 'identifier', end)],
    [/^CONFIGURE\s+DB_UNIQUE_NAME\s+(?:'[^']*'|"[^"]*"|[A-Za-z_]\w*)\s+CONNECT\s+IDENTIFIER$/i, () => identifierError(';', 'double-quoted-string, single-quoted-string', end)],
    [/^CONFIGURE\s+RMAN\s+OUTPUT\s+TO\s+(?!KEEP\b)([A-Za-z_]\w*)/i, match => wordError(match[1], 'keep', match[0].length - match[1].length + 1)],
    [/^CONFIGURE\s+RMAN\s+OUTPUT\s+TO\s+KEEP\s+FOR\s+\d+$/i, () => identifierError(';', 'days', end)],
    [/^CONFIGURE\s+RMAN\s+OUTPUT\s+TO\s+KEEP\s+FOR\s+\d+\s+(?!DAYS\b)([A-Za-z_]\w*)/i, match => wordError(match[1], 'days', match[0].length - match[1].length + 1)],
    [/^CONFIGURE\s+RMAN\s+OUTPUT\s+(?:CLEAR|TO\s+KEEP\s+FOR\s+\d+\s+DAYS)\s+([A-Za-z_]\w*)/i, match => wordError(match[1], 'for, ;', match[0].length - match[1].length + 1)],
    [/^CONFIGURE\s+EXCLUDE\s+(CLEAR)\b/i, match => identifierError('clear', 'for', match[0].length - match[1].length + 1)],
    [/^CONFIGURE\s+AUXNAME\s+FOR\s+DATAFILE\s+(ALL)\b/i, match => identifierError('all', 'double-quoted-string, integer, single-quoted-string', match[0].length - match[1].length + 1)],
  ];
  for (const [pattern, build] of rules) {
    const match = pattern.exec(text);
    if (match !== null) return build(match);
  }
  return null;
}

export function releaseChannelNameError(statement: string): RmanError | null {
  const named = /^RELEASE\s+CHANNEL\s+(\S+)$/i.exec(statement.trim());
  return named === null ? null : identifierError('identifier', ';', statement.trimEnd().length - named[1].length + 1, named[1]);
}

const KEYWORDS_ABSENT_FROM_THE_MEASURED_LISTS: ReadonlySet<string> = new Set(['service', 'plugin', 'xml', 'rman', 'blockrecover', 'transport', 'logseq', 'autolocate', 'orphan']);

function strayWordAfterValue(statement: string, kind: 'identifier' | 'quoted' | 'integer' = 'identifier'): RmanError | null {
  const stray = keywordExpectationAfterValue(statement, kind);
  if (stray === undefined || KEYWORDS_ABSENT_FROM_THE_MEASURED_LISTS.has(stray.word.toLowerCase())) return null;
  const word = stray.word.toLowerCase();
  const column = statement.trimEnd().length - stray.word.length + 1;
  if (!KNOWN_KEYWORDS.has(word)) return identifierError('identifier', stray.list, column, stray.word);
  if (kind !== 'integer') return null;
  const offered = stray.list.split(',').map(item => item.trim().split(/\s+/)[0].toLowerCase());
  return offered.includes(word) ? null : identifierError(word, stray.list, column);
}

export function trailingStrayWordError(statement: string): RmanError | null {
  const stray = keywordExpectationBefore(statement);
  const offered = stray === undefined ? [] : stray.list.split(',').map(item => item.trim().split(/\s+/)[0].toLowerCase());
  return stray === undefined || KNOWN_KEYWORDS.has(stray.word.toLowerCase()) || KEYWORDS_ABSENT_FROM_THE_MEASURED_LISTS.has(stray.word.toLowerCase()) || offered.includes(stray.word.toLowerCase())
    ? null
    : identifierError('identifier', stray.list, statement.trimEnd().length - stray.word.length + 1, stray.word);
}

const FAILURE_ADVISOR_COMMANDS = /^(?:LIST|ADVISE|REPAIR|CHANGE)\s+FAILURE\b/i;

const LITERAL_TOKEN_KINDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^'[^']*'$/, 'single-quoted-string'],
  [/^"[^"]*"$/, 'double-quoted-string'],
  [/^\d+$/, 'integer'],
];

function literalStrayError(statement: string, token: string): RmanError | null {
  const kind = LITERAL_TOKEN_KINDS.find(([pattern]) => pattern.test(token))?.[1];
  if (kind === undefined) return null;
  const list = incompleteCommandExpectation(statement.trimEnd().slice(0, statement.trimEnd().length - token.length));
  if (list === undefined) return null;
  const words = list.split(',').map(entry => entry.trim());
  if (words.includes(kind) || words.some(entry => !/^(?:[a-z_]+(?: [a-z_]+){0,2}|;|\(|identifier|integer|(?:single|double)-quoted-string|)$/.test(entry))) return null;
  return identifierError(kind, list, statement.trimEnd().length - token.length + 1);
}

function valueKindBefore(prefix: string): 'identifier' | 'quoted' | 'integer' {
  return /['"]$/.test(prefix) ? 'quoted' : /(?:^|\s)\d+$/.test(prefix) ? 'integer' : 'identifier';
}

function phraseWordsAfter(prefix: string, word: string, followingWords: ReadonlyArray<string>): number {
  const list = incompleteCommandExpectation(prefix);
  if (list === undefined) return 0;
  for (const entry of list.split(',').map(item => item.trim().split(' '))) {
    if (entry.length > 1 && entry[0] === word.toLowerCase() && entry.slice(1).every((expected, offset) => followingWords[offset]?.toLowerCase() === expected)) return entry.length - 1;
  }
  return 0;
}

const RESTORE_POINT_UNTIL = /\buntil\s+restore\s+point\s+(?:'[^']*'|"[^"]*"|[A-Za-z_][\w$#]*)/gi;

function restorePointAsScn(text: string): string {
  return text.replace(RESTORE_POINT_UNTIL, matched => `until scn ${'5'.repeat(matched.length - 10)}`);
}

export function strayWordStatementError(statement: string): RmanError | null {
  if (FAILURE_ADVISOR_COMMANDS.test(statement.trim())) return null;
  const tokens = [...statement.matchAll(/'[^']*'|"[^"]*"|\S+/g)];
  const afterConvert = /^RESTORE\s/i.test(statement) && FILE_NAME_CONVERT_CLAUSE.test(statement) ? /([A-Za-z_][\w$#]*)$/.exec(statement.trimEnd()) : null;
  if (afterConvert !== null) return strayWordAfterUntilValue(statement.trimEnd(), afterConvert[1]);
  let exempt = 0;
  for (const [position, token] of tokens.entries()) {
    if (position === 0) continue;
    if (token[0].includes(',')) return null;
    if (exempt > 0) { exempt--; continue; }
    const typed = statement.slice(0, (token.index ?? 0) + token[0].length);
    const error = strayWordAt(typed, token[0]) ?? (restorePointAsScn(typed) === typed ? null : strayWordAt(restorePointAsScn(typed), token[0])) ?? strayWordAfterUntilValue(typed, token[0]) ?? strayWordAfterPreview(typed, token[0]);
    if (error !== null) return error;
    if (/^[A-Za-z_][\w$#]*$/.test(token[0])) exempt = phraseWordsAfter(typed.slice(0, typed.length - token[0].length).trim().replace(/\s+/g, ' ').toLowerCase(), token[0], tokens.slice(position + 1).map(next => next[0]));
    if (token[0].toLowerCase() === 'until' && tokens[position + 1]?.[0].toLowerCase() === 'restore' && tokens[position + 2]?.[0].toLowerCase() === 'point') exempt = 3;
  }
  return null;
}

const RECOVER_AFTER_UNTIL_WORDS = 'allow, archivelog, auxiliary, check, clear, datapump, delete, drop, dump, exclude, file_name_convert, from, fromforeign, frompreplugin, from service, high, nonlogged, noparallel, noredo, notableimport, parallel, pfile, plugin dblink, plugin file, preview, remap, restore, section, skip offline, skip readonly, skip, snapshot, test, to restore point, undo, until restore point, until, using, validate, ;';

const RESTORE_AFTER_PREVIEW_WORDS = 'asdecrypted, asencrypted, by, channel, check, device, file_name_convert, force, from, frompreplugin, from service, high, plugin tag, preview, recall, section, skip preplugin, skip readonly, summary, to restore point, to, until restore point, until, using, validate, ;';

const FILE_NAME_CONVERT_CLAUSE = /\bfile_name_convert\s*\([^)]*\)/i;

const UNTIL_VALUE_CLAUSE = /\buntil\s+(?:restore\s+point\s+(?:'[^']*'|"[^"]*"|[A-Za-z_][\w$#]*)|scn\s+\d+|sequence\s+\d+(?:\s+thread\s+\d+)?|time\s+(?:'[^']*'|"[^"]*"))/i;

function strayWordAfterUntilValue(typed: string, token: string): RmanError | null {
  if (!/^[A-Za-z_][\w$#]*$/.test(token) || !/^(?:RESTORE|RECOVER)\s/i.test(typed)) return null;
  if (/^(?:THREAD)$/i.test(token) && /\bsequence\s+\d+\s+thread$/i.test(typed)) return null;
  const converted = /^RESTORE\s/i.test(typed) ? FILE_NAME_CONVERT_CLAUSE.exec(typed) : null;
  const clause = converted ?? UNTIL_VALUE_CLAUSE.exec(typed);
  if (clause === null) return null;
  const tail = typed.slice(clause.index + clause[0].length).trim();
  if (tail !== token) return null;
  const bySequence = /^until\s+sequence\s+\d+$/i.test(clause[0]);
  const scoped = typed.replace(/^(RESTORE|RECOVER)\s+(?:TABLESPACE\s+\S+|DATAFILE\s+\d+)/i, '$1 database');
  const view = scoped.replace(converted === null ? UNTIL_VALUE_CLAUSE : FILE_NAME_CONVERT_CLAUSE, 'until restore point x');
  const column = typed.length - token.length + 1;
  const recovering = /^RECOVER\s/i.test(typed);
  const offered = RECOVER_AFTER_UNTIL_WORDS.split(',').map(item => item.trim().split(/\s+/)[0].toLowerCase());
  const error = recovering ? (offered.includes(token.toLowerCase()) ? null : wordError(token, RECOVER_AFTER_UNTIL_WORDS, column)) : strayWordAt(view, token);
  if (error === null) return null;
  return {
    ...error,
    message: error.message
      .replace(/at line 1 column \d+/, `at line 1 column ${column}`)
      .replace(/(, to restore point)/, bySequence ? ', thread$1' : '$1'),
  };
}

const PREVIEW_TAIL = /^(RESTORE|RECOVER)\s+DATABASE(?:\s+UNTIL\s+(?:RESTORE\s+POINT\s+(?:'[^']*'|"[^"]*"|[A-Za-z_][\w$#]*)|SCN\s+\d+|SEQUENCE\s+\d+(?:\s+THREAD\s+\d+)?|TIME\s+(?:'[^']*'|"[^"]*")))?\s+PREVIEW(?:\s+(?:SUMMARY|RECALL))?\s+([A-Za-z_][\w$#]*)$/i;
const RECOVER_AFTER_PREVIEW_WORDS = 'allow, archivelog, auxiliary, by, check, clear, datapump, delete, drop, dump, exclude, file_name_convert, from, frompreplugin, from service, nonlogged, noparallel, noredo, notableimport, parallel, pfile, plugin dblink, plugin file, plugin tag, preview, recall, remap, restore, section, skip offline, skip readonly, summary, test, to, undo, using, validate, comma, ;';

function strayWordAfterPreview(typed: string, token: string): RmanError | null {
  const match = PREVIEW_TAIL.exec(typed);
  if (match === null) return null;
  const list = /^RESTORE$/i.test(match[1]) ? RESTORE_AFTER_PREVIEW_WORDS : RECOVER_AFTER_PREVIEW_WORDS;
  const offered = list.split(',').map(item => item.trim().split(/\s+/)[0].toLowerCase());
  return offered.includes(token.toLowerCase()) ? null : wordError(token, list, typed.length - token.length + 1);
}

function strayWordAt(truncated: string, token: string): RmanError | null {
  const isWord = /^[A-Za-z_][\w$#]*$/.test(token);
  if (LITERAL_TOKEN_KINDS.some(([pattern]) => pattern.test(token))) return literalStrayError(truncated, token);
  return isWord ? trailingStrayWordError(truncated) ?? strayWordAfterValue(truncated, valueKindBefore(truncated.slice(0, truncated.length - token.length).trimEnd())) : null;
}

const BODY_KEYWORDS: ReadonlySet<string> = new Set(RMAN_SCRIPT_BODY_KEYWORDS.split(',').map(word => word.trim().toLowerCase()).filter(word => word !== ''));

function bodyStack(found: string, list: string, line: number, column: number, bad?: string): RmanError {
  return rmanStack(
    RMAN_ERRORS.RMAN_00558,
    rmanMessage(RMAN_ERRORS.RMAN_01009_FOUND_KEYWORD, found, list),
    ...(bad === undefined ? [] : [rmanMessage(RMAN_ERRORS.RMAN_01008_BAD_IDENTIFIER, bad)]),
    rmanMessage(RMAN_ERRORS.RMAN_01007_AT, line, column),
  );
}

export function emptyBlockError(column: number): RmanError {
  return bodyStack('}', RMAN_SCRIPT_BODY_KEYWORDS, 1, column);
}

export function scriptStatementError(source: string, line: number, column: number): RmanError | null {
  const refused = firstRefusedStatement(source);
  return refused === null ? null : scriptBodySyntaxError(refused.found, line, column + refused.index);
}

export function unterminatedStatementError(statement: string, line: number, column: number): RmanError {
  const probe = strayWordStatementError(`${statement} foo`);
  const expected = /expecting one of: "(.*)"$/m.exec(probe === null ? '' : rmanErrorMessage(probe))?.[1] ?? ';';
  return bodyStack('}', expected, line, column);
}

export function runBodySyntaxError(body: string, firstLine: number, firstColumn: number): RmanError | null {
  let line = firstLine;
  let column = firstColumn;
  let quote: string | null = null;
  let start = -1;
  let startLine = line;
  let startColumn = column;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quote !== null) {
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') {
      if (start < 0) { start = i; startLine = line; startColumn = column; }
      quote = ch;
    } else if (ch === ';') {
      if (start < 0) return bodyStack(';', RMAN_SCRIPT_BODY_KEYWORDS, line, column);
      if (start >= 0) {
        const error = runStatementError(body.slice(start, i), startLine, startColumn, line, column);
        if (error !== null) return error;
      }
      start = -1;
    } else if (!/\s/.test(ch) && start < 0) {
      start = i; startLine = line; startColumn = column;
    }
    if (ch === '\n') { line++; column = 1; } else column++;
  }
  return null;
}

const IN_BLOCK_INCOMPLETE_LISTS: Readonly<Record<string, string>> = {
  'allocate channel': 'channel_id, double-quoted-string, identifier, single-quoted-string, ',
  'switch datafile': 'all, double-quoted-string, integer, single-quoted-string',
};

function runStatementError(statement: string, line: number, column: number, endLine: number, endColumn: number): RmanError | null {
  const text = statement.trim();
  const first = /^\S+/.exec(text)?.[0] ?? '';
  const refused = firstRefusedStatement(text);
  if (refused !== null && refused.index === 0) return scriptBodySyntaxError(refused.found, line, column);
  if (/^[A-Za-z_][\w$#]*$/.test(first) && !BODY_KEYWORDS.has(first.toLowerCase()) && !KNOWN_KEYWORDS.has(first.toLowerCase())) {
    return bodyStack('identifier', RMAN_SCRIPT_BODY_KEYWORDS, line, column, first);
  }
  if (line !== endLine) return null;
  const normalized = text.replace(/\s+/g, ' ').toLowerCase();
  const inBlockList = IN_BLOCK_INCOMPLETE_LISTS[normalized];
  if (inBlockList !== undefined) return bodyStack(';', inBlockList, endLine, endColumn);
  const expected = incompleteCommandExpectation(text);
  if (expected !== undefined) return bodyStack(';', expected, endLine, endColumn);
  const gate = statementGateError(text) ?? (/^(?:ALLOCATE|RELEASE)\b/i.test(text) ? trailingStrayWordError(text) : strayWordStatementError(text));
  return gate === null ? null : shiftedToStatement(/^DELETE\b/i.test(text) ? withoutWords(gate, ['global', 'script']) : gate, line, column);
}

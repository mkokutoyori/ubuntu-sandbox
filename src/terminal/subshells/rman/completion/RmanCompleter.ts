import type { CompletionItem } from '@/terminal/completion/sql/types';
import { GrammarCompleter, scanWords, type WordScan } from '@/terminal/completion';
import { SQLPLUS_SQL_TEMPLATES } from '@/terminal/subshells/sqlplus/SqlPlusGrammar';
import { continuationsAfter, qualifiedWord } from '../grammar/continuations';
import { isSqlStatement } from '../core/sqlStatement';
import { inTypingOrder } from './rmanVocabulary';
import { FORMAT_VARIABLES } from '../core/formatSpec';

export interface RmanCompletionSources {
  tablespaces(): readonly string[];
  datafiles(): readonly number[];
  tags(): readonly string[];
  backupSets(): readonly number[];
  scripts(): readonly string[];
  inBlock(): boolean;
}

export interface RmanCompletion {
  readonly candidates: string[];
  readonly start: number;
}

const WORDS: WordScan = { quotes: ["'", '"'], breakers: ';{}', separators: '(),=', escape: null };

const ENCRYPTION_ALGORITHMS = ['AES128', 'AES192', 'AES256'];
const COMPRESSION_ALGORITHMS = ['BASIC', 'LOW', 'MEDIUM', 'HIGH'];

const KEYWORD_DESCRIPTIONS: Readonly<Record<string, string>> = {
  BACKUP: 'create backup sets or image copies',
  RESTORE: 'restore files from backups',
  RECOVER: 'apply redo to restored files',
  CROSSCHECK: 'compare the repository with the files on disk',
  DELETE: 'delete backups and copies',
  CHANGE: 'change the status of backups',
  LIST: 'list backups and copies in the repository',
  REPORT: 'analyse the repository',
  SHOW: 'show the persistent configuration',
  CONFIGURE: 'set a persistent configuration',
  VALIDATE: 'check files for corruption without writing a backup',
  CONNECT: 'connect to the target, catalog or auxiliary database',
  RUN: 'execute commands as one job',
  EXECUTE: 'run a stored script',
  EXIT: 'leave RMAN',
  DATABASE: 'the whole database',
  TABLESPACE: 'one tablespace',
  DATAFILE: 'one datafile, by number',
  ARCHIVELOG: 'archived redo logs',
  CONTROLFILE: 'the control file',
  SPFILE: 'the server parameter file',
  CURRENT: 'the current control file',
  RETENTION: 'the backup retention policy',
  POLICY: 'the retention policy itself',
  REDUNDANCY: 'keep this many backups of each file',
  RECOVERY: 'keep what is needed to recover within a window of days',
  WINDOW: 'the recovery window',
  OF: 'followed by a number of days',
  DEFAULT: 'the default device type',
  DEVICE: 'the device type used for backups',
  CHANNEL: 'a channel configuration',
  AUTOBACKUP: 'automatic backup of the control file and spfile',
  DISK: 'backups go to disk',
  SBT: 'backups go to tape',
  FORMAT: 'a file name template; % variables are substituted',
  TAG: 'a label attached to the backup',
  PREVIEW: 'list what would be restored without restoring it',
  ALL: 'every item',
  FROM: 'a starting point',
  SEQUENCE: 'an archived log sequence number',
};

const DEVICE_TYPES = ['DISK', 'SBT'];

const quoted = (value: string): string => `'${value}'`;

export class RmanCompleter {
  private readonly sql: GrammarCompleter;

  constructor(private readonly sources: RmanCompletionSources) {
    this.sql = new GrammarCompleter(SQLPLUS_SQL_TEMPLATES, { tablespace: () => sources.tablespaces() });
  }

  complete(line: string): RmanCompletion {
    const { typing, typingStart: start } = scanWords(line, WORDS);
    const { statement, inBlock } = this.statementBefore(line.slice(0, start));
    if (isSqlStatement(statement.trim())) return this.sql.complete(line);
    const { words, unlisted, acceptsAValue, before } = continuationsAfter(statement, inBlock ? 'block' : 'prompt');
    const values = acceptsAValue ? this.valuesOf(qualifiedWord(before)) : [];
    const offered = [...values, ...inTypingOrder(words, unlisted).map((word) => word.toUpperCase())];
    return { start, candidates: [...new Set(offered)].filter((text) => text.toUpperCase().startsWith(typing.toUpperCase())) };
  }

  private statementBefore(text: string): { readonly statement: string; readonly inBlock: boolean } {
    let inBlock = this.sources.inBlock();
    let from = 0;
    for (const { 0: mark, index } of text.matchAll(/'[^']*'|"[^"]*"|[;{}]/g)) {
      if (mark.length > 1) continue;
      if (mark !== ';') inBlock = mark === '{';
      from = index + 1;
    }
    return { statement: text.slice(from), inBlock };
  }

  private valuesOf([owner, word]: readonly string[]): readonly string[] {
    switch (word ?? owner) {
      case 'tablespace': return this.sources.tablespaces();
      case 'datafile': return this.sources.datafiles().map(String);
      case 'backupset': return this.sources.backupSets().map(String);
      case 'tag': return this.sources.tags().map(quoted);
      case 'script': return this.sources.scripts();
      case 'type': return owner === 'device' ? DEVICE_TYPES : [];
      case 'to': return owner === 'type' ? DEVICE_TYPES : [];
      case 'algorithm': return (owner === 'encryption' ? ENCRYPTION_ALGORITHMS : COMPRESSION_ALGORITHMS).map(quoted);
      default: return [];
    }
  }

  items(line: string): { readonly items: readonly CompletionItem[]; readonly start: number } {
    const formatted = /\bFORMAT\s+(?:'([^']*))?$/i.exec(line);
    if (formatted !== null) {
      const inside = formatted[1];
      const pending = inside === undefined ? '' : (/%[a-zA-Z%]?$/.exec(inside)?.[0] ?? null);
      if (pending === null) return { start: line.length, items: [] };
      return {
        start: line.length - pending.length,
        items: FORMAT_VARIABLES.filter(({ token }) => token.startsWith(pending)).map(({ token, description }, rank) => ({ text: token, kind: 'value' as const, detail: description, documentation: `${token} — ${description}`, tier: 1 + rank / 1000 })),
      };
    }
    const { candidates, start } = this.complete(line);
    const described = new Map<string, CompletionItem>();
    const note = (text: string, kind: CompletionItem['kind'], detail: string): void => {
      const known = described.get(text);
      described.set(text, known === undefined ? { text, kind, detail } : { ...known, detail: `${known.detail} / ${detail}` });
    };
    this.sources.tablespaces().forEach((name) => note(name, 'tablespace', 'tablespace'));
    this.sources.datafiles().forEach((number) => note(String(number), 'value', 'datafile'));
    this.sources.tags().forEach((name) => note(quoted(name), 'value', 'backup tag'));
    this.sources.backupSets().forEach((key) => note(String(key), 'value', 'backup set'));
    this.sources.scripts().forEach((name) => note(name, 'value', 'stored script'));
    const documented = (text: string): CompletionItem => {
      const known = described.get(text);
      if (known !== undefined) return known;
      const description = KEYWORD_DESCRIPTIONS[text];
      return description === undefined ? { text, kind: 'keyword' } : { text, kind: 'keyword', detail: description, documentation: `${text} — ${description}` };
    };
    return { start, items: candidates.map((text, rank) => ({ ...documented(text), tier: 1 + rank / 1000 })) };
  }
}

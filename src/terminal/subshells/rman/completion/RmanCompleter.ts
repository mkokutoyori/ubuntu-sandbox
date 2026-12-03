import type { CompletionItem } from '@/terminal/completion/sql/types';
import { GrammarCompleter, type GrammarCompletion } from '@/terminal/completion';
import { RMAN_TEMPLATES } from './RmanGrammar';
import { FORMAT_VARIABLES } from '../core/formatSpec';

export interface RmanCompletionSources {
  tablespaces(): readonly string[];
  datafiles(): readonly number[];
  tags(): readonly string[];
  backupSets(): readonly number[];
  scripts(): readonly string[];
}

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

export class RmanCompleter {
  private readonly grammar: GrammarCompleter;

  constructor(private readonly sources: RmanCompletionSources) {
    this.grammar = new GrammarCompleter(RMAN_TEMPLATES, {
      tablespace: () => sources.tablespaces(),
      datafile: () => sources.datafiles().map(String),
      tag: () => sources.tags(),
      backupset: () => sources.backupSets().map(String),
      script: () => sources.scripts(),
      algorithm: () => ENCRYPTION_ALGORITHMS,
      compression: () => COMPRESSION_ALGORITHMS,
    });
  }

  complete(line: string): GrammarCompletion {
    return this.grammar.complete(line);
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
    const { candidates, start } = this.grammar.complete(line);
    const described = new Map<string, CompletionItem>();
    const note = (text: string, kind: CompletionItem['kind'], detail: string): void => {
      const known = described.get(text);
      described.set(text, known === undefined ? { text, kind, detail } : { ...known, detail: `${known.detail} / ${detail}` });
    };
    this.sources.tablespaces().forEach((name) => note(name, 'tablespace', 'tablespace'));
    this.sources.datafiles().forEach((number) => note(String(number), 'value', 'datafile'));
    this.sources.tags().forEach((name) => note(name, 'value', 'backup tag'));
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

  isComplete(line: string): boolean {
    return this.grammar.isComplete(line);
  }
}

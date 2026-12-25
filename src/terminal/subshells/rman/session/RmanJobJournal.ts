import { RMAN_AUTOBACKUP_OPERATION, type RmanStatusKey, type RmanStatusRow, type RmanStatusRowType } from '@/database/oracle/events';
import type { IRmanOracleContext } from '../integration/IRmanOracleContext';
import { classifyRmanCommand, type RmanObjectType } from '../audit/RmanAuditClassifier';
import { rmanNowMs, rmanWall } from '../core/pureUtils';
import { closesWithABlank, opensWithABlank, RMAN_ERRORS, RMAN_REPOSITORY_NOTICE } from '../core/RmanMessages';

const JOURNALED_COMMAND = /^(BACKUP|RESTORE|RECOVER|VALIDATE|CROSSCHECK|DELETE|LIST|REPORT|CATALOG|CHANGE|DUPLICATE|FLASHBACK|TRANSPORT|CONVERT|RESYNC|REGISTER|UNREGISTER|SWITCH|BLOCKRECOVER)\b/i;
const NAMED_OPERATIONS: ReadonlySet<string> = new Set(['BACKUP VALIDATE', 'DELETE OBSOLETE', 'REPORT OBSOLETE', 'RESTORE PREVIEW', 'RESTORE VALIDATE']);
const READING_OPERATIONS: ReadonlySet<string> = new Set(['BACKUP VALIDATE', 'RESTORE VALIDATE']);
const PLUS_ARCHIVELOG = /\bPLUS\s+ARCHIVELOG\b/i;
const COMMAND_ID = /^SET\s+COMMAND\s+ID\s+TO\s+'([^']*)'\s*;?$/i;
const WARNING_LINE = /^RMAN-\d{5}: WARNING:/;
const FAILOVER_LINE = /: failover to piece handle=/;
const OPTIMIZATION_LINE = /^skipping .+; already backed up\b/;
const COMMAND_START_LINE = /^Starting (?!Control File )\S.* at /;
const RETENTION_LINE = /^RMAN retention policy will be applied to the command$/;
const CHANNEL_USE = '(?:(?:released|allocated) channel: |using channel )ORA_';
const OPENING_LINES: Readonly<Record<string, RegExp>> = {
  [RMAN_AUTOBACKUP_OPERATION]: /^Starting Control File (?:and SPFILE )?Autobackup at /,
  'DELETE OBSOLETE': RETENTION_LINE,
  'REPORT OBSOLETE': RETENTION_LINE,
  REPORT: /^Report of /,
  LIST: /^(?:List of |specification does not match )/,
  DELETE: new RegExp(`^(?:${CHANNEL_USE}|List of |specification does not match )`),
  CROSSCHECK: new RegExp(`^(?:${CHANNEL_USE}|crosschecked |validation |specification does not match )`),
  CHANGE: new RegExp(`^(?:${CHANNEL_USE}|changed |uncataloged |crosschecked |validation |specification does not match )`),
};
const CLOSING_LINE = /^(?:Finished .+ at |Crosschecked \d+ objects|Deleted \d+ (?:EXPIRED )?objects|no obsolete backups found)/;
const SESSION_LINE = /^(?:executing command: |sql statement: |Statement processed$|sent command to channel: |(?:released|allocated) channel: (?!ORA_)|channel (?!ORA_)\S+: SID=\d+ )/;
const AUTOMATIC_CHANNEL_OPENED = /^channel ORA_\w+: SID=\d+ device type=/;
const BLANK = ' ';
const LINE_FEED = '\n';
const OUTPUT_WIDTH = 128;

const OBJECT_TYPE: Readonly<Record<RmanObjectType, string | null>> = {
  'DB Full': 'DB FULL', 'DB Incr': 'DB INCR', 'DF Full': 'DATAFILE FULL', 'DF Incr': 'DATAFILE INCR',
  Archivelog: 'ARCHIVELOG', Controlfile: 'CONTROLFILE', 'SP File': 'SPFILE', 'Rcv Area': 'RECVR AREA',
  Backupset: null, None: null,
};

interface JournalEntry {
  row: RmanStatusRow;
  failed: boolean;
  warned: boolean;
  overcame: boolean;
}

function keyOf(entry: JournalEntry): RmanStatusKey {
  return { recid: entry.row.recid, stamp: entry.row.stamp };
}

function opens(entry: JournalEntry, line: string): boolean {
  return (OPENING_LINES[entry.row.operation] ?? COMMAND_START_LINE).test(line);
}

function commandStatusOf(ended: boolean, failed: boolean, warned: boolean, overcame: boolean): string {
  if (!ended) return failed || overcame ? 'RUNNING WITH ERRORS' : warned ? 'RUNNING WITH WARNINGS' : 'RUNNING';
  if (failed) return 'FAILED';
  if (overcame) return 'COMPLETED WITH ERRORS';
  return warned ? 'COMPLETED WITH WARNINGS' : 'COMPLETED';
}

function sessionStatusOf(ended: boolean, failed: boolean, warned: boolean, overcame: boolean): string {
  if (!ended) return failed || overcame ? 'RUNNING WITH ERRORS' : warned ? 'RUNNING WITH WARNINGS' : 'RUNNING';
  if (failed || overcame) return 'COMPLETED WITH ERRORS';
  return warned ? 'COMPLETED WITH WARNINGS' : 'COMPLETED';
}

export function commandIdOf(statement: string): string | null {
  return COMMAND_ID.exec(statement.trim())?.[1] ?? null;
}

export class RmanJobJournal {
  private readonly _invokedAt: number;
  private _sid = 0;
  private _session: JournalEntry | null = null;
  private _command: JournalEntry | null = null;
  private _autobackup: JournalEntry | null = null;
  private readonly _commands: JournalEntry[] = [];
  private _statementRows: JournalEntry[] = [];
  private _printCursor = 0;
  private _printOpened = false;
  private _printClosed = false;
  private _commandFileOutputs: number | null = null;
  private _stackPrinted = false;
  private _phased = false;
  private _silenced = false;
  private _phases = 0;
  private _statementObjectType: string | null = null;
  private _promptCommandId: string | null = null;
  private _blockCommandId: string | null = null;

  constructor(private readonly _ctx: IRmanOracleContext, private readonly _clientSessionId: string, private readonly _keptDays: () => number) {
    this._invokedAt = rmanNowMs(_ctx);
  }

  get sessionRow(): RmanStatusKey | null {
    return this._session === null ? null : keyOf(this._session);
  }

  open(): void {
    if (this._session !== null) return;
    const sid = this._ctx.attachRmanSession?.() ?? null;
    if (sid === null) return;
    this._sid = sid;
    const row = this._rowOf(null, 0, 'SESSION', 'RMAN', null);
    const key = this._ctx.createRmanStatusRow?.(row) ?? null;
    if (key !== null) this._session = { row: { ...row, ...key }, failed: false, warned: false, overcame: false };
  }

  statement(): void {
    const wasJournaling = this._statementRows.length > 0;
    this._command = null;
    this._autobackup = null;
    this._statementRows = [];
    this._printCursor = 0;
    this._printOpened = false;
    this._printClosed = false;
    this._stackPrinted = false;
    if (wasJournaling) this._ctx.setRmanStatusRow?.(null);
  }

  begin(command: string): void {
    const verb = JOURNALED_COMMAND.exec(command.trim())?.[1]?.toUpperCase();
    if (verb === undefined) return;
    this.open();
    const session = this._session;
    if (session === null) return;
    const classified = classifyRmanCommand(command)?.[0];
    const named = classified?.operation.toUpperCase();
    const operation = named !== undefined && NAMED_OPERATIONS.has(named) ? named : verb;
    this._phased = operation === 'BACKUP' && PLUS_ARCHIVELOG.test(command);
    this._phases = 0;
    this._statementObjectType = OBJECT_TYPE[classified?.objectType ?? 'None'];
    this._command = this._openRow(session, 1, 'COMMAND', operation, this._statementObjectType);
  }

  jobStarted(operation: string): void {
    if (operation === 'AUTOBACKUP_CONTROLFILE') {
      this._openAutobackup();
      return;
    }
    const command = this._command;
    const session = this._session;
    if (!this._phased || !operation.startsWith('BACKUP_') || command === null || session === null) return;
    const objectType = operation === 'BACKUP_ARCHIVELOG' ? 'ARCHIVELOG' : this._statementObjectType;
    if (this._phases++ === 0) {
      command.row = { ...command.row, objectType };
      this._publish(command);
      return;
    }
    this._finish(command, false);
    this._command = this._openRow(session, 1, 'COMMAND', 'BACKUP', objectType);
  }

  jobEnded(operation: string, failed: boolean): void {
    const autobackup = this._autobackup;
    if (operation !== 'AUTOBACKUP_CONTROLFILE' || autobackup === null || autobackup.row.endTime !== null) return;
    this._finish(autobackup, failed);
  }

  read(bytes: number): void {
    const command = this._command;
    if (command === null || bytes <= 0 || !READING_OPERATIONS.has(command.row.operation)) return;
    command.row = { ...command.row, readBytes: command.row.readBytes + bytes };
    this._publish(command);
  }

  end(failed: boolean): void {
    const command = this._command;
    if (command === null || command.row.endTime !== null) return;
    this._finish(command, failed);
  }

  launched(line: string): void {
    this._note(line);
    this._note(BLANK);
  }

  typed(statement: string | null): void {
    if (statement !== null) this._note(statement);
    this._note(BLANK);
  }

  prompted(blankLines: number): void {
    if (blankLines > 1) this._note(LINE_FEED);
    this._note(BLANK);
  }

  commandFile(lines: readonly string[], readToTheEnd: boolean): void {
    if (this._commandFileOutputs !== null) this._note(BLANK);
    for (const line of lines) {
      if (line !== '') this._note(line);
      this._note(BLANK);
    }
    if (readToTheEnd) this._note(BLANK);
    this._commandFileOutputs = 0;
  }

  print(printed: readonly string[]): void {
    const session = this._session;
    const lines = this._withoutClosingBlanks(printed);
    if (session === null || lines.length === 0) return;
    if (this._commandFileOutputs !== null && (this._commandFileOutputs++ > 0 || opensWithABlank(lines))) this._note(BLANK);
    const printers = this._printersOf(lines, session);
    const touched = new Set<JournalEntry>();
    for (const [index, line] of lines.entries()) {
      const printer = printers[index];
      touched.add(printer);
      if (WARNING_LINE.test(line)) printer.warned = true;
      if (FAILOVER_LINE.test(line)) printer.overcame = true;
      if (OPTIMIZATION_LINE.test(line)) printer.row = { ...printer.row, optimized: true };
    }
    const preceding = this._printedBeforeTheRow(lines, printers);
    for (const [index, line] of lines.entries()) this._record(line === '' ? BLANK : line, preceding.has(index) ? null : printers[index]);
    for (const printer of touched) {
      if (printer === session) this._publishSession();
      else this._publish(printer);
    }
  }

  setCommandId(id: string, inBlock: boolean): void {
    if (!inBlock) {
      this._promptCommandId = id;
      return;
    }
    this._blockCommandId = id;
    this._ctx.setRmanClientInfo?.(`id=${id}`);
  }

  endBlock(): void {
    if (this._blockCommandId === null) return;
    this._promptCommandId = this._blockCommandId;
    this._blockCommandId = null;
  }

  close(): void {
    const session = this._session;
    if (session === null) return;
    this.end(false);
    session.row = { ...session.row, endTime: rmanNowMs(this._ctx) };
    this._publishSession();
    this._session = null;
    this._ctx.detachRmanSession?.();
  }

  private _openAutobackup(): void {
    const session = this._session;
    if (session === null) return;
    const parent = this._phased ? null : this._command;
    this._autobackup = parent === null
      ? this._openRow(session, 1, 'COMMAND', RMAN_AUTOBACKUP_OPERATION, null)
      : this._openRow(parent, 2, 'RECURSIVE OPERATION', RMAN_AUTOBACKUP_OPERATION, null);
  }

  private _openRow(parent: JournalEntry, rowLevel: number, rowType: RmanStatusRowType, operation: string, objectType: string | null): JournalEntry | null {
    const row = this._rowOf(parent, rowLevel, rowType, operation, objectType);
    const key = this._ctx.createRmanStatusRow?.(row) ?? null;
    if (key === null) return null;
    const entry = { row: { ...row, ...key }, failed: false, warned: false, overcame: false };
    this._commands.push(entry);
    this._statementRows.push(entry);
    this._ctx.setRmanStatusRow?.(key);
    this._publishSession();
    return entry;
  }

  private _finish(entry: JournalEntry, failed: boolean): void {
    entry.failed = failed;
    entry.row = { ...entry.row, endTime: rmanNowMs(this._ctx) };
    this._publish(entry);
  }

  private _withoutClosingBlanks(lines: readonly string[]): readonly string[] {
    if (lines.every(line => line === '')) return [];
    const last = this._statementRows.at(-1)?.row.operation;
    const kept = last === 'LIST' || closesWithABlank(lines.filter(line => line !== '').at(-1)) ? 2 : 1;
    return lines.slice(0, lines.length - [...lines].reverse().findIndex(line => line !== '') - 1 + kept);
  }

  private _note(output: string): void {
    if (this._session !== null) this._record(output, this._session);
  }

  private _record(output: string, owner: JournalEntry | null): void {
    const session = this._session;
    if (session === null) return;
    const afterSilence = this._silenced;
    this._silenced = this._keptDays() === 0;
    if (this._silenced || (afterSilence && output.trim() === '')) return;
    this._ctx.recordRmanOutput?.({ session: keyOf(session), owner: owner === null ? null : keyOf(owner), output: output.slice(0, OUTPUT_WIDTH), rmanSid: this._sid });
  }

  private _printersOf(lines: readonly string[], session: JournalEntry): JournalEntry[] {
    const printers = lines.map(line => (line === '' || line === RMAN_REPOSITORY_NOTICE ? null : this._printerOf(line) ?? session));
    const nextPrinter = (from: number): JournalEntry | null => printers.slice(from).find(printer => printer !== null) ?? null;
    return lines.map((line, index) => {
      const printer = printers[index];
      if (printer !== null) return printer;
      const previous = printers.slice(0, index).reverse().find(entry => entry !== null) ?? null;
      const next = nextPrinter(index + 1);
      if (line !== '') return (lines[index + 1] ?? '') === '' ? previous ?? next ?? session : next ?? previous ?? session;
      if (previous === null) return this._phased ? session : next ?? session;
      if (next === null || next === previous || this._isRecursionOf(next, previous)) return previous;
      return lines[index + 1] === '' ? previous : session;
    });
  }

  private _isRecursionOf(entry: JournalEntry, parent: JournalEntry): boolean {
    return entry.row.rowLevel > 1 && entry.row.parent?.recid === parent.row.recid;
  }

  private _printerOf(line: string): JournalEntry | null {
    if (line === RMAN_ERRORS.RMAN_00571) this._stackPrinted = true;
    if (this._stackPrinted || SESSION_LINE.test(line)) return null;
    const rows = this._statementRows;
    const current = rows[this._printCursor];
    if (current === undefined) return null;
    const reopened = opens(current, line);
    const next = this._printOpened && (this._printClosed || !reopened || COMMAND_START_LINE.test(line))
      ? rows.findIndex((entry, index) => index > this._printCursor && (opens(entry, line) || (this._printClosed && index === this._printCursor + 1)))
      : -1;
    if (next >= 0) this._printCursor = next;
    if (next >= 0 || reopened) this._printOpened = true;
    this._printClosed = (this._printClosed && next < 0) || CLOSING_LINE.test(line);
    return rows[this._printCursor];
  }

  private _printedBeforeTheRow(lines: readonly string[], printers: readonly JournalEntry[]): ReadonlySet<number> {
    const preceding = new Set<number>();
    for (const [index, line] of lines.entries()) {
      if (!AUTOMATIC_CHANNEL_OPENED.test(line)) continue;
      for (let at = index; at >= 0 && printers[at] === printers[index] && !preceding.has(at); at--) preceding.add(at);
    }
    return preceding;
  }

  private _rowOf(parent: JournalEntry | null, rowLevel: number, rowType: RmanStatusRowType, operation: string, objectType: string | null): Omit<RmanStatusRow, 'recid' | 'stamp'> {
    const session = this._session;
    return {
      parent: parent === null ? null : keyOf(parent),
      session: session === null || rowLevel === 0 ? null : keyOf(session),
      rowLevel, rowType,
      commandId: rowLevel === 0 ? this._defaultCommandId() : this._blockCommandId ?? this._promptCommandId ?? this._defaultCommandId(),
      operation, status: 'RUNNING',
      startTime: rmanNowMs(this._ctx), endTime: null, objectType, optimized: false, readBytes: 0,
      rmanSid: this._sid, clientSessionId: this._clientSessionId,
    };
  }

  private _defaultCommandId(): string {
    const wall = rmanWall(this._ctx, this._invokedAt);
    const pad = (value: number): string => String(value).padStart(2, '0');
    return `${wall.getFullYear()}-${pad(wall.getMonth() + 1)}-${pad(wall.getDate())}T${pad(wall.getHours())}:${pad(wall.getMinutes())}:${pad(wall.getSeconds())}`;
  }

  private _publish(entry: JournalEntry): void {
    entry.row = { ...entry.row, status: commandStatusOf(entry.row.endTime !== null, entry.failed, entry.warned, entry.overcame) };
    this._ctx.updateRmanStatusRow?.(entry.row);
    this._publishSession();
  }

  private _publishSession(): void {
    const session = this._session;
    if (session === null) return;
    const failed = this._commands.some(command => command.failed);
    const warned = session.warned || this._commands.some(command => command.warned);
    const overcame = this._commands.some(command => command.overcame);
    session.row = { ...session.row, status: sessionStatusOf(session.row.endTime !== null, failed, warned, overcame) };
    this._ctx.updateRmanStatusRow?.(session.row);
  }
}

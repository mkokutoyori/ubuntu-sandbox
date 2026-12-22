import { RMAN_AUTOBACKUP_OPERATION, type RmanStatusKey, type RmanStatusRow, type RmanStatusRowType } from '@/database/oracle/events';
import type { IRmanOracleContext } from '../integration/IRmanOracleContext';
import { classifyRmanCommand, type RmanObjectType } from '../audit/RmanAuditClassifier';
import { rmanNowMs, rmanWall } from '../core/pureUtils';
import { RMAN_ERRORS } from '../core/RmanMessages';

const JOURNALED_COMMAND = /^(BACKUP|RESTORE|RECOVER|VALIDATE|CROSSCHECK|DELETE|LIST|REPORT|CATALOG|CHANGE|DUPLICATE|FLASHBACK|TRANSPORT|CONVERT|RESYNC|REGISTER|UNREGISTER|SWITCH|BLOCKRECOVER)\b/i;
const NAMED_OPERATIONS: ReadonlySet<string> = new Set(['BACKUP VALIDATE', 'DELETE OBSOLETE', 'REPORT OBSOLETE', 'RESTORE PREVIEW', 'RESTORE VALIDATE']);
const READING_OPERATIONS: ReadonlySet<string> = new Set(['BACKUP VALIDATE', 'RESTORE VALIDATE']);
const PLUS_ARCHIVELOG = /\bPLUS\s+ARCHIVELOG\b/i;
const COMMAND_ID = /^SET\s+COMMAND\s+ID\s+TO\s+'([^']*)'\s*;?$/i;
const WARNING_LINE = /^RMAN-\d{5}: WARNING:/;
const FAILOVER_LINE = /: failover to piece handle=/;
const OPTIMIZATION_LINE = /^skipping .+; already backed up\b/;
const AUTOBACKUP_LINE = /^Starting Control File (?:and SPFILE )?Autobackup at /;
const COMMAND_START_LINE = /^Starting (?!Control File )\S.* at /;
const OUTPUT_WIDTH = 130;

const OBJECT_TYPE: Readonly<Record<RmanObjectType, string | null>> = {
  'DB Full': 'DB FULL', 'DB Incr': 'DB INCR', 'DF Full': 'DATAFILE FULL', 'DF Incr': 'DATAFILE INCR',
  Archivelog: 'ARCHIVELOG', Controlfile: 'CONTROLFILE', 'SP File': 'SPFILE', 'Rcv Area': 'RECVR AREA',
  Backupset: null, None: null,
};

type Banner = 'command' | 'autobackup';

interface JournalEntry {
  row: RmanStatusRow;
  failed: boolean;
  warned: boolean;
  overcame: boolean;
}

function keyOf(entry: JournalEntry): RmanStatusKey {
  return { recid: entry.row.recid, stamp: entry.row.stamp };
}

function bannerOf(entry: JournalEntry): Banner {
  return entry.row.operation === RMAN_AUTOBACKUP_OPERATION ? 'autobackup' : 'command';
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
  private _bannerSeen = false;
  private _stackPrinted = false;
  private _phased = false;
  private _phases = 0;
  private _statementObjectType: string | null = null;
  private _promptCommandId: string | null = null;
  private _blockCommandId: string | null = null;

  constructor(private readonly _ctx: IRmanOracleContext, private readonly _clientSessionId: string) {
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
    this._bannerSeen = false;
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

  jobStarted(operation: string, inBlock: boolean): void {
    if (operation === 'AUTOBACKUP_CONTROLFILE') {
      this._openAutobackup(inBlock);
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

  print(lines: readonly string[]): void {
    const session = this._session;
    if (session === null || lines.length === 0) return;
    const touched = new Set<JournalEntry>();
    for (const line of lines) {
      if (line === RMAN_ERRORS.RMAN_00571) this._stackPrinted = true;
      const owner = this._stackPrinted ? session : this._ownerOf(line) ?? session;
      touched.add(owner);
      if (WARNING_LINE.test(line)) owner.warned = true;
      if (FAILOVER_LINE.test(line)) owner.overcame = true;
      if (OPTIMIZATION_LINE.test(line)) owner.row = { ...owner.row, optimized: true };
      const chunks = line.length === 0 ? [''] : line.match(new RegExp(`.{1,${OUTPUT_WIDTH}}`, 'g')) ?? [''];
      for (const output of chunks) this._ctx.recordRmanOutput?.({ session: keyOf(session), owner: keyOf(owner), output, rmanSid: this._sid });
    }
    for (const owner of touched) {
      if (owner === session) this._publishSession();
      else this._publish(owner);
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
    this._ctx.setRmanClientInfo?.(null);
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

  private _openAutobackup(inBlock: boolean): void {
    const session = this._session;
    if (session === null) return;
    const commands = this._statementRows.filter(entry => entry.row.rowLevel === 1);
    const parent = !inBlock && commands.length === 1 ? commands[0] : null;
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

  private _ownerOf(line: string): JournalEntry | null {
    const rows = this._statementRows;
    const current = rows[this._printCursor];
    if (current === undefined) return null;
    const banner: Banner | null = AUTOBACKUP_LINE.test(line) ? 'autobackup' : COMMAND_START_LINE.test(line) ? 'command' : null;
    if (banner === null) return current;
    if (!this._bannerSeen && bannerOf(current) === banner) {
      this._bannerSeen = true;
      return current;
    }
    const next = rows.findIndex((entry, index) => index > this._printCursor && bannerOf(entry) === banner);
    if (next < 0) return current;
    this._printCursor = next;
    this._bannerSeen = true;
    return rows[next];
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

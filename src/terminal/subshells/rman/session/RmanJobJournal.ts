import type { RmanStatusKey, RmanStatusRow } from '@/database/oracle/events';
import type { IRmanOracleContext } from '../integration/IRmanOracleContext';
import { classifyRmanCommand, type RmanObjectType } from '../audit/RmanAuditClassifier';
import { rmanNowMs, rmanWall } from '../core/pureUtils';

const JOURNALED_COMMAND = /^(BACKUP|RESTORE|RECOVER|VALIDATE|CROSSCHECK|DELETE|LIST|REPORT|CONFIGURE|SHOW|CATALOG|CHANGE|DUPLICATE|FLASHBACK|TRANSPORT|CONVERT|RESYNC|REGISTER|UNREGISTER|SWITCH|BLOCKRECOVER)\b/i;
const COMMAND_ID = /^SET\s+COMMAND\s+ID\s+TO\s+'([^']*)'\s*;?$/i;
const WARNING_LINE = /^RMAN-\d{5}: WARNING:/;
const FAILOVER_LINE = /: failover to piece handle=/;
const OPTIMIZATION_LINE = /^skipping .+; already backed up\b/;
const AUTOBACKUP_LINE = /^Starting Control File (?:and SPFILE )?Autobackup at /;
const OUTPUT_WIDTH = 130;

const BACKUP_OBJECT_TYPE: Readonly<Record<RmanObjectType, string | null>> = {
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

function statusOf(ended: boolean, failed: boolean, warned: boolean, overcame: boolean): string {
  if (!ended) return failed || overcame ? 'RUNNING WITH ERRORS' : warned ? 'RUNNING WITH WARNINGS' : 'RUNNING';
  if (failed) return 'FAILED';
  if (overcame) return 'COMPLETED WITH ERRORS';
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
  private readonly _commands: JournalEntry[] = [];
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
    const row = this._rowOf(null, 0, 'RMAN', null);
    const key = this._ctx.createRmanStatusRow?.(row) ?? null;
    if (key !== null) this._session = { row: { ...row, ...key }, failed: false, warned: false, overcame: false };
  }

  statement(): void {
    if (this._command === null) return;
    this._command = null;
    this._ctx.setRmanStatusRow?.(null);
  }

  begin(command: string): void {
    const operation = JOURNALED_COMMAND.exec(command.trim())?.[1]?.toUpperCase();
    if (operation === undefined) return;
    this.open();
    const session = this._session;
    if (session === null) return;
    const objectType = operation === 'BACKUP' ? BACKUP_OBJECT_TYPE[classifyRmanCommand(command)?.[0]?.objectType ?? 'None'] : null;
    const row = this._rowOf(session, 1, operation, objectType);
    const key = this._ctx.createRmanStatusRow?.(row) ?? null;
    if (key === null) return;
    const entry = { row: { ...row, ...key }, failed: false, warned: false, overcame: false };
    this._command = entry;
    this._commands.push(entry);
    this._ctx.setRmanStatusRow?.(key);
  }

  end(failed: boolean): void {
    const command = this._command;
    if (command === null || command.row.endTime !== null) return;
    command.failed = failed;
    command.row = { ...command.row, endTime: rmanNowMs(this._ctx) };
    this._publish(command);
  }

  print(lines: readonly string[]): void {
    const session = this._session;
    const owner = this._command ?? session;
    if (owner === null || session === null || lines.length === 0) return;
    for (const line of lines) {
      if (WARNING_LINE.test(line)) owner.warned = true;
      if (FAILOVER_LINE.test(line)) owner.overcame = true;
      if (OPTIMIZATION_LINE.test(line)) owner.row = { ...owner.row, optimized: true };
      if (AUTOBACKUP_LINE.test(line)) owner.row = { ...owner.row, autobackups: owner.row.autobackups + 1 };
      const chunks = line.length === 0 ? [''] : line.match(new RegExp(`.{1,${OUTPUT_WIDTH}}`, 'g')) ?? [''];
      for (const output of chunks) this._ctx.recordRmanOutput?.({ session: keyOf(session), owner: keyOf(owner), output, rmanSid: this._sid });
    }
    this._publish(owner);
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

  private _rowOf(session: JournalEntry | null, rowLevel: number, operation: string, objectType: string | null): Omit<RmanStatusRow, 'recid' | 'stamp'> {
    const parent = session === null ? null : keyOf(session);
    return {
      parent, session: parent, rowLevel, rowType: rowLevel === 0 ? 'SESSION' : 'COMMAND',
      commandId: this._blockCommandId ?? this._promptCommandId ?? this._defaultCommandId(), operation, status: 'RUNNING',
      startTime: rmanNowMs(this._ctx), endTime: null, objectType, optimized: false, autobackups: 0,
      rmanSid: this._sid, clientSessionId: this._clientSessionId,
    };
  }

  private _defaultCommandId(): string {
    const wall = rmanWall(this._ctx, this._invokedAt);
    const pad = (value: number): string => String(value).padStart(2, '0');
    return `${wall.getFullYear()}-${pad(wall.getMonth() + 1)}-${pad(wall.getDate())}T${pad(wall.getHours())}:${pad(wall.getMinutes())}:${pad(wall.getSeconds())}`;
  }

  private _publish(entry: JournalEntry): void {
    entry.row = { ...entry.row, status: statusOf(entry.row.endTime !== null, entry.failed, entry.warned, entry.overcame) };
    this._ctx.updateRmanStatusRow?.(entry.row);
    this._publishSession();
  }

  private _publishSession(): void {
    const session = this._session;
    if (session === null) return;
    const failed = this._commands.some(command => command.failed);
    const warned = this._commands.some(command => command.warned);
    const overcame = this._commands.some(command => command.overcame);
    session.row = { ...session.row, status: statusOf(session.row.endTime !== null, failed, warned, overcame) };
    this._ctx.updateRmanStatusRow?.(session.row);
  }
}

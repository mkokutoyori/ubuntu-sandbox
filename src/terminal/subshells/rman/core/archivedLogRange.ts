import { IncarnationLineage, type IncarnationSource, type RedoOfIncarnation } from '@/database/oracle/storage/IncarnationLineage';
import { ORACLE_ERRORS } from '@/database/oracle/OracleConfig';
import { likeRegExp } from '@/database/oracle/functions/likePattern';
import { RMAN_ERRORS } from './RmanMessages';
import { completedWithin, parseCompletedClause, parseRmanTime, type CompletedWindow } from './completedTime';

export interface ArchivedLogRange {
  readonly fromSequence?: number;
  readonly untilSequence?: number;
  readonly sequence?: number;
  readonly thread?: number;
  readonly fromScn?: number;
  readonly untilScn?: number;
  readonly backedUpTimes?: number;
  readonly fromTime?: number;
  readonly untilTime?: number;
  readonly like?: string;
  readonly completed?: CompletedWindow;
  readonly timeError?: ArchivedLogTimeError;
}

export type ArchivedLogTimeError = 'EMPTY' | 'UNREADABLE' | 'FORMAT';

export interface RangedArchivedLog {
  readonly thread: number;
  readonly sequence: number;
  readonly nextScn: number;
  readonly firstScn?: number;
  readonly firstTime?: number;
  readonly nextTime?: number;
  readonly path?: string;
  readonly incarnation?: number;
}

export const ARCHIVED_LOG_SCN_RANGE_PATTERN = '(?:FROM SCN \\d+(?: UNTIL SCN \\d+)?|UNTIL SCN \\d+|SCN BETWEEN \\d+ AND \\d+)';

export const ARCHIVED_LOG_RANGE_PATTERN = `(?:ALL|FROM SEQUENCE \\d+(?: UNTIL SEQUENCE \\d+)?(?: THREAD \\d+)?|UNTIL SEQUENCE \\d+(?: THREAD \\d+)?|SEQUENCE \\d+(?: THREAD \\d+)?|${ARCHIVED_LOG_SCN_RANGE_PATTERN})(?: BACKED UP \\d+ TIMES TO DISK)?`;

export const ARCHIVED_LOG_FILTER_PATTERN = "(?: LIKE '[^']*')?(?: COMPLETED (?:AFTER|BEFORE|BETWEEN) .+| TAG (?:'[^']*'|\"[^\"]*\"|[A-Za-z_][\\w$#]*))?";

const QUOTED_TIME = `(?:'[^']*'|"[^"]*")`;

export const ARCHIVED_LOG_TIME_PATTERN = `(?:FROM TIME ${QUOTED_TIME}(?: UNTIL TIME ${QUOTED_TIME})?|UNTIL TIME ${QUOTED_TIME})`;

export const ARCHIVED_LOG_TIME_OR_LIKE_PATTERN = `(?:${ARCHIVED_LOG_TIME_PATTERN}|LIKE '[^']*')`;

const TIME_DIFFERENCE_HELP: Record<Exclude<ArchivedLogTimeError, 'EMPTY'>, string> = {
  UNREADABLE: 'Help: https://docs.oracle.com/error-help/db/ora-01858/',
  FORMAT: 'Help: https://docs.oracle.com/error-help/db/ora-01861/',
};

export function archivedLogTimeFailure(error: ArchivedLogTimeError): string[] {
  if (error === 'EMPTY') return [RMAN_ERRORS.RMAN_06539];
  return [error === 'UNREADABLE' ? ORACLE_ERRORS.ORA_01858 : ORACLE_ERRORS.ORA_01861, TIME_DIFFERENCE_HELP[error]];
}

function timeLiteralError(raw: string | undefined, nowMs: number, zone?: string): ArchivedLogTimeError | undefined {
  if (raw === undefined) return undefined;
  const text = raw.slice(1, -1).trim();
  if (text === '') return 'EMPTY';
  if (/^\d{4}-\d\d-\d\d/.test(text)) return 'FORMAT';
  return parseRmanTime(raw, nowMs, zone) === null ? 'UNREADABLE' : undefined;
}

export function parseArchivedLogRange(specification: string, nowMs?: number, zone?: string): ArchivedLogRange {
  const rawTime = (keyword: RegExp): string | undefined => keyword.exec(specification)?.[1];
  const timeOf = (keyword: RegExp): number | undefined => {
    const raw = rawTime(keyword);
    return raw === undefined || nowMs === undefined ? undefined : parseRmanTime(raw, nowMs, zone) ?? undefined;
  };
  const fromRaw = rawTime(new RegExp(`\\bFROM TIME (${QUOTED_TIME})`, 'i'));
  const untilRaw = rawTime(new RegExp(`\\bUNTIL TIME (${QUOTED_TIME})`, 'i'));
  const timeError = nowMs === undefined ? undefined : timeLiteralError(fromRaw, nowMs, zone) ?? timeLiteralError(untilRaw, nowMs, zone);
  const read = (keyword: RegExp): number | undefined => {
    const match = keyword.exec(specification);
    return match === null ? undefined : Number(match[1]);
  };
  return {
    fromSequence: read(/\bFROM SEQUENCE (\d+)/i),
    untilSequence: read(/\bUNTIL SEQUENCE (\d+)/i),
    sequence: read(/(?:^|\s)SEQUENCE (\d+)/i) ?? undefined,
    thread: read(/\bTHREAD (\d+)/i),
    fromScn: read(/\bFROM SCN (\d+)/i) ?? read(/\bSCN BETWEEN (\d+) AND \d+/i),
    untilScn: read(/\bUNTIL SCN (\d+)/i) ?? read(/\bSCN BETWEEN \d+ AND (\d+)/i),
    backedUpTimes: read(/(?<!NOT\s)\bBACKED UP (\d+) TIMES/i),
    fromTime: timeOf(new RegExp(`\\bFROM TIME (${QUOTED_TIME})`, 'i')),
    untilTime: timeOf(new RegExp(`\\bUNTIL TIME (${QUOTED_TIME})`, 'i')),
    ...(timeError === undefined ? {} : { timeError }),
    like: /\bLIKE '([^']*)'/i.exec(specification)?.[1],
    completed: nowMs === undefined ? undefined : parseCompletedClause(/\bCOMPLETED\s+(?:AFTER|BEFORE|BETWEEN)\s+.+$/i.exec(specification)?.[0] ?? '', nowMs, zone) ?? undefined,
  };
}

export function currentIncarnationScn(source: IncarnationSource): number {
  return new IncarnationLineage(source).current?.resetScn ?? 0;
}

export type IncarnationTest = (redo: RedoOfIncarnation) => boolean;

export function inCurrentIncarnation(source: IncarnationSource): IncarnationTest {
  const lineage = new IncarnationLineage(source);
  return redo => lineage.isCurrent(redo);
}

function scnCeiling(range: ArchivedLogRange): number | undefined {
  if (range.untilScn === undefined) return undefined;
  return range.fromScn === undefined ? range.untilScn : Math.max(range.untilScn, range.fromScn + 1);
}

function namesSequences(range: ArchivedLogRange): boolean {
  return range.sequence !== undefined || range.fromSequence !== undefined || range.untilSequence !== undefined;
}

export function selectArchivedLogs<T extends RangedArchivedLog>(
  logs: ReadonlyArray<T>, range: ArchivedLogRange, backupCount: (log: T) => number = () => 0, inIncarnation: IncarnationTest = () => true,
): T[] {
  const ceiling = scnCeiling(range);
  return logs.filter(log => (!namesSequences(range) || inIncarnation(log))
    && (range.backedUpTimes === undefined || backupCount(log) >= range.backedUpTimes)
    && (range.thread === undefined || log.thread === range.thread)
    && (range.fromSequence === undefined || log.sequence >= range.fromSequence)
    && (range.untilSequence === undefined || log.sequence <= range.untilSequence)
    && (range.fromScn === undefined || log.nextScn > range.fromScn)
    && (ceiling === undefined || (log.firstScn ?? 0) < ceiling)
    && (range.fromTime === undefined || (log.nextTime ?? 0) >= range.fromTime)
    && (range.untilTime === undefined || (log.firstTime ?? 0) <= range.untilTime)
    && (range.like === undefined || likeRegExp(range.like).test(log.path ?? ''))
    && (range.completed === undefined || completedWithin(range.completed, log.nextTime ?? 0))
    && (range.sequence === undefined || range.fromSequence !== undefined || range.untilSequence !== undefined || log.sequence === range.sequence));
}

export function selectBackedUpArchivedLogs<T extends { thread: number; sequence: number; lowScn: number; nextScn: number; lowTime?: number; nextTime?: number }>(
  entries: ReadonlyArray<T>, range: ArchivedLogRange,
): T[] {
  const chosen = new Set(selectArchivedLogs(entries.map(entry => ({
    entry, thread: entry.thread, sequence: entry.sequence, firstScn: entry.lowScn, nextScn: entry.nextScn, firstTime: entry.lowTime, nextTime: entry.nextTime,
  })), range).map(view => view.entry));
  return entries.filter(entry => chosen.has(entry));
}

export interface BackedUpArchivedLog {
  readonly thread: number;
  readonly sequence: number;
  readonly lowScn?: number;
  readonly incarnation?: number;
}

export function isBackupOf(entry: BackedUpArchivedLog, log: RangedArchivedLog): boolean {
  return entry.thread === log.thread && entry.sequence === log.sequence
    && (entry.lowScn === undefined || log.firstScn === undefined || entry.lowScn === log.firstScn)
    && (entry.incarnation === undefined || log.incarnation === undefined || entry.incarnation === log.incarnation);
}

export function timesBackedUp(
  sets: ReadonlyArray<{ type: string; deviceType?: string; archivedLogs?: ReadonlyArray<BackedUpArchivedLog> }>, log: RangedArchivedLog, device?: string,
): number {
  return sets.filter(set => set.type === 'ARCHIVELOG' && (device === undefined || (set.deviceType ?? 'DISK') === device)
    && (set.archivedLogs ?? []).some(entry => isBackupOf(entry, log))).length;
}

interface OrderedRedo extends RedoOfIncarnation {
  readonly thread: number;
  readonly sequence: number;
}

export function redoOrder(source: IncarnationSource): (a: OrderedRedo, b: OrderedRedo) => number {
  const lineage = new IncarnationLineage(source);
  return (a, b) => a.thread - b.thread || lineage.keyOf(a) - lineage.keyOf(b) || a.sequence - b.sequence;
}

export function archivedLogIdentity(log: { thread: number; sequence: number; firstScn: number; incarnation?: number }): string {
  return `${log.thread}:${log.sequence}:${log.firstScn}:${log.incarnation ?? ''}`;
}

export function archivedLogOfSequence<T extends OrderedRedo>(
  logs: ReadonlyArray<T>, thread: number, sequence: number, inIncarnation: IncarnationTest,
): T | undefined {
  return logs.find(log => log.thread === thread && log.sequence === sequence && inIncarnation(log));
}

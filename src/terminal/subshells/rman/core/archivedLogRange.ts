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
}

export interface RangedArchivedLog {
  readonly thread: number;
  readonly sequence: number;
  readonly nextScn: number;
  readonly firstScn?: number;
  readonly firstTime?: number;
  readonly nextTime?: number;
  readonly path?: string;
}

export const ARCHIVED_LOG_RANGE_PATTERN = '(?:ALL|FROM SEQUENCE \\d+(?: UNTIL SEQUENCE \\d+)?(?: THREAD \\d+)?|UNTIL SEQUENCE \\d+(?: THREAD \\d+)?|SEQUENCE \\d+(?: THREAD \\d+)?)(?: BACKED UP \\d+ TIMES TO DISK)?';

export const ARCHIVED_LOG_FILTER_PATTERN = "(?: LIKE '[^']*')?(?: COMPLETED (?:AFTER|BEFORE|BETWEEN) .+| TAG (?:'[^']*'|\"[^\"]*\"|[A-Za-z_][\\w$#]*))?";

export const ARCHIVED_LOG_TIME_OR_LIKE_PATTERN = "(?:FROM TIME '[^']+'(?: UNTIL TIME '[^']+')?|UNTIL TIME '[^']+'|LIKE '[^']*')";

export function likeToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.');
  return new RegExp(`^${escaped}$`);
}

export function parseArchivedLogRange(specification: string, nowMs?: number): ArchivedLogRange {
  const timeOf = (keyword: RegExp): number | undefined => {
    const raw = keyword.exec(specification)?.[1];
    return raw === undefined || nowMs === undefined ? undefined : parseRmanTime(raw, nowMs) ?? undefined;
  };
  const read = (keyword: RegExp): number | undefined => {
    const match = keyword.exec(specification);
    return match === null ? undefined : Number(match[1]);
  };
  return {
    fromSequence: read(/\bFROM SEQUENCE (\d+)/i),
    untilSequence: read(/\bUNTIL SEQUENCE (\d+)/i),
    sequence: read(/(?:^|\s)SEQUENCE (\d+)/i) ?? undefined,
    thread: read(/\bTHREAD (\d+)/i),
    fromScn: read(/\bFROM SCN (\d+)/i),
    untilScn: read(/\bUNTIL SCN (\d+)/i),
    backedUpTimes: read(/(?<!NOT\s)\bBACKED UP (\d+) TIMES/i),
    fromTime: timeOf(/\bFROM TIME '([^']+)'/i),
    untilTime: timeOf(/\bUNTIL TIME '([^']+)'/i),
    like: /\bLIKE '([^']*)'/i.exec(specification)?.[1],
    completed: nowMs === undefined ? undefined : parseCompletedClause(/\bCOMPLETED\s+(?:AFTER|BEFORE|BETWEEN)\s+.+$/i.exec(specification)?.[0] ?? '', nowMs) ?? undefined,
  };
}

export function selectArchivedLogs<T extends RangedArchivedLog>(
  logs: ReadonlyArray<T>, range: ArchivedLogRange, backupCount: (log: T) => number = () => 0,
): T[] {
  return logs.filter(log => (range.backedUpTimes === undefined || backupCount(log) >= range.backedUpTimes)
    && (range.thread === undefined || log.thread === range.thread)
    && (range.fromSequence === undefined || log.sequence >= range.fromSequence)
    && (range.untilSequence === undefined || log.sequence <= range.untilSequence)
    && (range.fromScn === undefined || log.nextScn >= range.fromScn)
    && (range.untilScn === undefined || (log.firstScn ?? 0) <= range.untilScn)
    && (range.fromTime === undefined || (log.nextTime ?? 0) >= range.fromTime)
    && (range.untilTime === undefined || (log.firstTime ?? 0) <= range.untilTime)
    && (range.like === undefined || likeToRegExp(range.like).test(log.path ?? ''))
    && (range.completed === undefined || completedWithin(range.completed, log.nextTime ?? 0))
    && (range.sequence === undefined || range.fromSequence !== undefined || range.untilSequence !== undefined || log.sequence === range.sequence));
}

export function timesBackedUp(sets: ReadonlyArray<{ type: string; archivedLogs?: ReadonlyArray<{ thread: number; sequence: number }> }>, log: RangedArchivedLog): number {
  return sets.filter(set => set.type === 'ARCHIVELOG' && (set.archivedLogs ?? []).some(entry => entry.thread === log.thread && entry.sequence === log.sequence)).length;
}

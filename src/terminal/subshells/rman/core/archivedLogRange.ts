export interface ArchivedLogRange {
  readonly fromSequence?: number;
  readonly untilSequence?: number;
  readonly sequence?: number;
  readonly thread?: number;
  readonly fromScn?: number;
  readonly backedUpTimes?: number;
}

export interface RangedArchivedLog {
  readonly thread: number;
  readonly sequence: number;
  readonly nextScn: number;
}

export const ARCHIVED_LOG_RANGE_PATTERN = '(?:ALL|FROM SEQUENCE \\d+(?: UNTIL SEQUENCE \\d+)?(?: THREAD \\d+)?|UNTIL SEQUENCE \\d+(?: THREAD \\d+)?|SEQUENCE \\d+(?: THREAD \\d+)?)(?: BACKED UP \\d+ TIMES TO DISK)?';

export function parseArchivedLogRange(specification: string): ArchivedLogRange {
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
    backedUpTimes: read(/(?<!NOT\s)\bBACKED UP (\d+) TIMES/i),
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
    && (range.sequence === undefined || range.fromSequence !== undefined || range.untilSequence !== undefined || log.sequence === range.sequence));
}

export function timesBackedUp(sets: ReadonlyArray<{ type: string; archivedLogs?: ReadonlyArray<{ thread: number; sequence: number }> }>, log: RangedArchivedLog): number {
  return sets.filter(set => set.type === 'ARCHIVELOG' && (set.archivedLogs ?? []).some(entry => entry.thread === log.thread && entry.sequence === log.sequence)).length;
}

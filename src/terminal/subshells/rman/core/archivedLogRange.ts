export interface ArchivedLogRange {
  readonly fromSequence?: number;
  readonly untilSequence?: number;
  readonly sequence?: number;
  readonly thread?: number;
}

export interface RangedArchivedLog {
  readonly thread: number;
  readonly sequence: number;
}

export const ARCHIVED_LOG_RANGE_PATTERN = '(?:ALL|FROM SEQUENCE \\d+(?: UNTIL SEQUENCE \\d+)?(?: THREAD \\d+)?|UNTIL SEQUENCE \\d+(?: THREAD \\d+)?|SEQUENCE \\d+(?: THREAD \\d+)?)';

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
  };
}

export function selectArchivedLogs<T extends RangedArchivedLog>(logs: ReadonlyArray<T>, range: ArchivedLogRange): T[] {
  return logs.filter(log => (range.thread === undefined || log.thread === range.thread)
    && (range.fromSequence === undefined || log.sequence >= range.fromSequence)
    && (range.untilSequence === undefined || log.sequence <= range.untilSequence)
    && (range.sequence === undefined || range.fromSequence !== undefined || range.untilSequence !== undefined || log.sequence === range.sequence));
}

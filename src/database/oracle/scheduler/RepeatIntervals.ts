import { OracleError } from '../../engine/types/DatabaseError';
import type { CellValue } from '../../engine/storage/BaseStorage';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';
import { oracleFailure } from '../OracleFailure';
import { Calendar, type CalendarClock, type ScheduleFinder } from './CalendarEvaluator';
import { parseCalendarExpression, schedulesNamedIn, type ScheduleName } from './CalendarExpression';

export interface RepeatIntervalServices {
  readonly evaluate: (owner: string, expression: string) => CellValue;
  readonly instantOf: (text: string) => Date | null;
  readonly find: ScheduleFinder;
  readonly clock: () => CalendarClock;
  readonly nowMs: () => number;
}

export type RepeatIntervalKind = 'CALENDAR' | 'PLSQL';

const isFrequencyFirst = (text: string): boolean => /^\s*FREQ\s*=/i.test(text);
const isClauseFirst = (text: string): boolean => /^\s*[\w$#]+\s*=/.test(text);
const codeOf = (error: unknown): string => (error instanceof OracleError ? error.code : '');

const RAISED_WHEN_EVALUATED = /^ORA-(?:01722|01476|018\d\d)\b/;

export class RepeatIntervals {
  constructor(private readonly services: RepeatIntervalServices) {}

  requireValid(text: string, owner: string): void {
    if (isFrequencyFirst(text)) return this.requireValidCalendar(text, owner);
    const refusal = this.plsqlRefusal(text, owner);
    if (refusal === null) return;
    try {
      this.requireValidCalendar(text, owner);
    } catch (error) {
      if (!this.concernsBothInterpreters(text, error)) throw error;
      const [first, ...others] = [
        oracleError(ORACLE_ERRORS.ORA_27465, text, 'REPEAT_INTERVAL'), oracleError(ORACLE_ERRORS.ORA_27420, 'PL/SQL'), refusal,
        oracleError(ORACLE_ERRORS.ORA_27420, 'ICAL'), (error as OracleError).message,
      ];
      throw new OracleError(oracleErrorCode(first), [first.replace(/^ORA-\d+: /, ''), ...others].join('\n'));
    }
  }

  requireValidCalendar(text: string, owner: string): void {
    this.calendarOf(text, owner).requireKnownSchedules(this.services.nowMs());
  }

  kindOf(text: string, owner: string): RepeatIntervalKind {
    if (isFrequencyFirst(text)) return 'CALENDAR';
    try {
      return schedulesNamedIn(parseCalendarExpression(text, owner)).some(({ owner: holder, name }) => this.services.find(holder, name) !== undefined) ? 'CALENDAR' : 'PLSQL';
    } catch {
      return 'PLSQL';
    }
  }

  namesSchedule(text: string, owner: string, schedule: ScheduleName): boolean {
    try {
      return schedulesNamedIn(parseCalendarExpression(text, owner)).some(named => named.owner === schedule.owner && named.name === schedule.name);
    } catch {
      return false;
    }
  }

  calendarDateAfter(text: string, owner: string, afterMs: number, startMs: number, clock: CalendarClock = this.services.clock()): number {
    const next = this.calendarOf(text, owner, clock).nextAfter(afterMs, startMs);
    if (next === null) throw oracleFailure(ORACLE_ERRORS.ORA_27419);
    return next;
  }

  plsqlDate(text: string, owner: string): Date | null {
    const value = this.services.evaluate(owner, text);
    if (value === null || value === undefined) return null;
    const instant = this.services.instantOf(String(value));
    if (instant === null || instant.getTime() <= this.services.nowMs()) throw oracleFailure(ORACLE_ERRORS.ORA_12005);
    return instant;
  }

  private calendarOf(text: string, owner: string, clock: CalendarClock = this.services.clock()): Calendar {
    return Calendar.of(text, { owner, clock, find: this.services.find });
  }

  private concernsBothInterpreters(text: string, error: unknown): boolean {
    if (codeOf(error) === codeOf(oracleFailure(ORACLE_ERRORS.ORA_27415))) return true;
    return codeOf(error) === codeOf(oracleFailure(ORACLE_ERRORS.ORA_27418)) && !isClauseFirst(text);
  }

  private plsqlRefusal(text: string, owner: string): string | null {
    try {
      const value = this.services.evaluate(owner, text);
      return typeof value === 'number' ? oracleError(ORACLE_ERRORS.ORA_00932, 'TIMESTAMP WITH TIME ZONE', 'NUMBER') : null;
    } catch (error) {
      if (!(error instanceof OracleError)) throw error;
      return RAISED_WHEN_EVALUATED.test(error.message) ? null : error.message;
    }
  }
}



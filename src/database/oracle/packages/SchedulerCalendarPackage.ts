import { OracleError } from '../../engine/types/DatabaseError';
import { oracleErrorCode } from '../OracleConfig';
import type { CallArg } from '../plsql/PlsqlAst';
import { answered, PackageArguments, type PackageCallSite, type PackageOutcome } from '../plsql/PackageArguments';
import { DateTimeValue } from '../plsql/DateTimeValue';
import type { PlsqlValue } from '../plsql/PlsqlValue';
import { formatOracleOffset, oracleOffsetMinutes, type OracleTimeZoneSpec, parseOracleTimeZone, UTC_SPEC } from '../time/OracleTimeZone';
import { calendarClockOf, fixedOffsetClock, type CalendarClock } from '../scheduler/CalendarEvaluator';

export interface SchedulerCalendarApi {
  readonly nextDate: (calendar: string, startMs: number, afterMs: number, clock: CalendarClock) => number;
  readonly nowMs: () => number;
  readonly sessionTimeZone: () => string;
}

interface Moment {
  readonly instantMs: number;
  readonly zone: OracleTimeZoneSpec;
}

const PARAMETERS = ['CALENDAR_STRING', 'START_DATE', 'RETURN_DATE_AFTER', 'NEXT_RUN_DATE'] as const;
const RAISED_AT = 'ORA-06512: at "SYS.DBMS_SCHEDULER", line 3918';

export const clockOfZone = (zone: OracleTimeZoneSpec): CalendarClock => (zone.kind === 'region' ? calendarClockOf(zone.zone) : fixedOffsetClock(zone.minutes));

function momentOf(value: PlsqlValue, sessionZone: OracleTimeZoneSpec): Moment | null {
  if (value === null || value === '') return null;
  const given = value instanceof DateTimeValue ? value : DateTimeValue.ofCell(value, 'TIMESTAMP WITH TIME ZONE');
  if (given === null) return null;
  const zone = (given.zone === undefined ? null : parseOracleTimeZone(given.zone)) ?? sessionZone;
  const milliseconds = Math.floor(Number(`0.${given.fraction ?? '0'}`) * 1000);
  return { instantMs: clockOfZone(zone).instantOf(Math.floor(given.getTime() / 1000) * 1000) + milliseconds, zone };
}

function dateTimeOf(instantMs: number, zone: OracleTimeZoneSpec): DateTimeValue {
  const wall = clockOfZone(zone).wallOf(instantMs);
  const second = Math.floor(wall / 1000) * 1000;
  return new DateTimeValue(second, 'TIMESTAMP WITH TIME ZONE', String(wall - second).padStart(3, '0').padEnd(9, '0'), formatOracleOffset(oracleOffsetMinutes(zone, instantMs)));
}

export function callSchedulerCalendar(api: SchedulerCalendarApi | undefined, name: string, given: readonly CallArg[], site: PackageCallSite): PackageOutcome {
  if (api === undefined || !/^(?:SYS\.)?DBMS_SCHEDULER\.EVALUATE_CALENDAR_STRING$/.test(name)) return { handled: false };
  const args = new PackageArguments(PARAMETERS, given, site);
  const sessionZone = parseOracleTimeZone(api.sessionTimeZone()) ?? UTC_SPEC;
  const after = momentOf(args.value('RETURN_DATE_AFTER'), sessionZone)?.instantMs ?? api.nowMs();
  const start = momentOf(args.value('START_DATE'), sessionZone) ?? { instantMs: after, zone: sessionZone };
  try {
    args.assign('NEXT_RUN_DATE', dateTimeOf(api.nextDate(args.text('CALENDAR_STRING') ?? '', start.instantMs, after, clockOfZone(start.zone)), start.zone));
  } catch (error) {
    if (!(error instanceof OracleError)) throw error;
    throw new OracleError(oracleErrorCode(error.message), `${error.message.replace(/^ORA-\d+: /, '')}\n${RAISED_AT}`);
  }
  return answered();
}

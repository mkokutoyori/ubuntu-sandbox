/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-calendar-strings.json holds what DBMS_SCHEDULER.EVALUATE_CALENDAR_STRING
 * answered to 944 calendar strings: 524 written to settle one rule each (cal1, cal2, cal5, cal8) and 420 drawn at random (cal3). A case is
 * [string, start_date, return_date_after, number of dates, answers]; without return_date_after the first call starts from start_date.
 *
 * NOT_REPRODUCED names, by position, the 16 random strings the simulator does not answer like 19.3. Eleven hold several BYTIME values: 19.3
 * then adds a date no clause allows (BYDAY=MON answers a Tuesday). Five hold BYMONTH with a WEEKLY or HOURLY frequency, where 19.3 loses the
 * alignment of the weeks or of the hours when it jumps over months. A string of the list that becomes identical fails the probe too.
 *
 * Before the change EVALUATE_CALENDAR_STRING answered PLS-00201 and the engine knew neither BYWEEKNO, BYYEARDAY, BYDATE, BYTIME, BYSETPOS,
 * BYPERIOD, numbered BYDAY, nor any named schedule. The whole file falls, for the evaluator it imports did not exist; the WITNESS proves the SQL*Plus lab.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { TimeZone } from '@/network/core/time/TimeZone';
import { getOracleDatabase } from '@/terminal/commands/database';
import { Calendar, calendarClockOf, fixedOffsetClock, type CalendarClock, type NamedSchedule } from '@/database/oracle/scheduler/CalendarEvaluator';
import captures from './fixtures/oracle-19-3-calendar-strings.json';

type CapturedCase = [text: string, start: string, after: string | null, count: number, answers: string[]];
type CapturedSchedule = [name: string, start: string | null, interval: string, end: string | null];

const NOT_REPRODUCED: readonly number[] = [4, 27, 65, 75, 89, 99, 125, 216, 233, 301, 354, 366, 383, 402, 407, 415];

function zonedMoment(text: string): { instantMs: number; clock: CalendarClock } {
  const [, wall, zone] = /^(\S+ \S+) (\S+)$/.exec(text)!;
  const offset = /^([+-])(\d\d):(\d\d)$/.exec(zone);
  const clock = offset === null ? calendarClockOf(TimeZone.of(zone)) : fixedOffsetClock((offset[1] === '-' ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3])));
  return { instantMs: clock.instantOf(Date.parse(`${wall.replace(' ', 'T')}Z`)), clock };
}

function answersOf([text, start, after, count]: CapturedCase, schedules: ReadonlyMap<string, NamedSchedule>): string[] {
  const { instantMs: startMs, clock } = zonedMoment(start);
  const found: string[] = [];
  try {
    const calendar = Calendar.of(text, { owner: 'SYS', clock, find: (_owner, name) => schedules.get(name) });
    for (let at = after === null ? startMs : zonedMoment(after).instantMs; found.length < count;) {
      const next = calendar.nextAfter(at, startMs);
      if (next === null) return [...found, 'ORA-27419: unable to determine valid execution date from repeat interval'];
      found.push(new Date(clock.wallOf(next)).toISOString().replace('T', ' ').replace('Z', ''));
      at = next;
    }
  } catch (error) {
    found.push((error as Error).message);
  }
  return found;
}

describe('calendar strings, as 19.3 answers them', () => {
  for (const { capture, schedules, cases } of captures as unknown as { capture: string; schedules: CapturedSchedule[]; cases: CapturedCase[] }[]) {
    it(`answers the ${cases.length} strings of ${capture}`, () => {
      const instant = (text: string | null): number | null => (text === null ? null : zonedMoment(text).instantMs);
      const named = new Map(schedules.map(([name, start, repeatInterval, end]) => [name, { repeatInterval, startMs: instant(start), endMs: instant(end) }]));
      const different = cases.flatMap((captured, index) => {
        const answers = answersOf(captured, named);
        return JSON.stringify(answers) === JSON.stringify(captured[4]) ? [] : [{ index, text: captured[0], answers, real: captured[4] }];
      });
      const expected = capture === 'cal3' ? NOT_REPRODUCED : [];
      expect(different.filter(({ index }) => !expected.includes(index))).toEqual([]);
      expect(different.map(({ index }) => index)).toEqual(expected);
    });
  }
});

describe('DBMS_SCHEDULER on calendar strings', () => {
  let server: LinuxServer;
  const sql = async (...lines: string[]): Promise<string> => String(await server.executeCommand(
    `su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\nSET LINESIZE 300 PAGESIZE 0 FEEDBACK OFF TRIMSPOOL ON SERVEROUTPUT ON\n${lines.join('\n')}\nEXIT\nEOF`));
  const job = (name: string, interval: string, more = ''): string =>
    `EXEC DBMS_SCHEDULER.CREATE_JOB('${name}','PLSQL_BLOCK','NULL;',repeat_interval=>'${interval}'${more})`;

  beforeEach(() => { server = new LinuxServer('linux-server', 'ORA', 0, 0); });

  it('WITNESS: a job with a known calendar is created', async () => {
    expect(await sql(job('J1', 'FREQ=DAILY;BYHOUR=5'), "SELECT 'type ' || schedule_type FROM dba_scheduler_jobs WHERE job_name = 'J1';")).toMatch(/^type CALENDAR$/m);
  });

  it('answers the example of the 19c documentation', async () => {
    const out = await sql('DECLARE', '  start_date TIMESTAMP; return_date_after TIMESTAMP; next_run_date TIMESTAMP;', 'BEGIN',
      "  start_date := TO_TIMESTAMP_TZ('01-JAN-2003 10:00:00','DD-MON-YYYY HH24:MI:SS');", '  return_date_after := start_date;', '  FOR i IN 1..5 LOOP',
      "    DBMS_SCHEDULER.EVALUATE_CALENDAR_STRING('FREQ=DAILY;BYHOUR=9;BYMINUTE=30;BYSECOND=0;BYDAY=MON,TUE,WED,THU,FRI', start_date, return_date_after, next_run_date);",
      "    DBMS_OUTPUT.PUT_LINE('next_run_date: ' || next_run_date);", '    return_date_after := next_run_date;', '  END LOOP;', 'END;', '/');
    expect(out.match(/^next_run_date: .*$/gm)).toEqual(['02', '03', '06', '07', '08'].map(day => `next_run_date: ${day}-JAN-03 09.30.00.000000 AM`));
  });

  it('gives the date to a DATE variable, by name, and keeps the offset of start_date', async () => {
    const out = await sql('DECLARE', '  d DATE; t TIMESTAMP WITH TIME ZONE;', 'BEGIN',
      "  DBMS_SCHEDULER.EVALUATE_CALENDAR_STRING(calendar_string=>'FREQ=MONTHLY;BYDAY=-1FRI', start_date=>TIMESTAMP '2024-01-01 07:00:00 +05:00', return_date_after=>NULL, next_run_date=>t);",
      "  DBMS_SCHEDULER.EVALUATE_CALENDAR_STRING('FREQ=YEARLY;BYDATE=0229', TIMESTAMP '2024-01-01 07:00:00 +05:00', TIMESTAMP '2025-01-01 00:00:00 +00:00', d);",
      "  DBMS_OUTPUT.PUT_LINE(TO_CHAR(t, 'HH24:MI:SS TZR') || ' ' || TO_CHAR(d, 'YYYY-MM-DD HH24:MI:SS'));", 'END;', '/');
    expect(out).toMatch(/^07:00:00 \+05:00 2028-02-29 07:00:00$/m);
  });

  it('raises from line 3918 of DBMS_SCHEDULER', async () => {
    const out = await sql("DECLARE d DATE; BEGIN DBMS_SCHEDULER.EVALUATE_CALENDAR_STRING('FREQ=DAILY;BYHOUR=24',NULL,NULL,d); END;", '/',
      "DECLARE d DATE; BEGIN DBMS_SCHEDULER.EVALUATE_CALENDAR_STRING('',NULL,NULL,d); END;", '/');
    expect(out).toMatch(/ORA-27414: Invalid BYHOUR clause value\nORA-06512: at "SYS\.DBMS_SCHEDULER", line 3918\nORA-06512: at line 1/);
    expect(out).toMatch(/ORA-27411: empty string is not a valid repeat interval\.\nORA-06512: at "SYS\.DBMS_SCHEDULER", line 3918/);
  });

  it('refuses a job whose interval neither interpreter accepts, with both messages', async () => {
    const out = await sql(job('J1', 'sysdate+'), job('J2', '1'), job('J3', 'zorglub'), job('J4', 'FREQ=DAILY;BYDAY=2MON'), job('J5', 'zorg=1'),
      job('J6', 'FREQ=YEARLY;BYMONTH=6;BYMONTHDAY=31', ',enabled=>TRUE'));
    expect(out).toContain('ORA-27465: invalid value sysdate+ for attribute REPEAT_INTERVAL\nORA-27420: Following  message from PL/SQL interval interpreter\nORA-00936: missing expression\nORA-27420: Following  message from ICAL interval interpreter\nORA-27415: repeat interval or calendar must start with a frequency clause\nORA-06512: at "SYS.DBMS_ISCHED", line 175');
    expect(out).toContain('ORA-00932: inconsistent datatypes: expected TIMESTAMP WITH TIME ZONE got NUMBER');
    expect(out).toContain('contains invalid identifier: "SYS"."ZORGLUB"');
    expect(out).toContain('ORA-27424: calendar clauses DAILY and 2MON are incompatible');
    expect(out).toMatch(/ERROR at line 1:\nORA-27418: syntax error in repeat interval or calendar\nORA-06512/);
    expect(out).toContain('ORA-27419: unable to determine valid execution date from repeat interval');
  });

  it('checks the calendar of a schedule, and protects a schedule a job names', async () => {
    const out = await sql("EXEC DBMS_SCHEDULER.CREATE_SCHEDULE('S0',repeat_interval=>'SYSDATE+1')", "EXEC DBMS_SCHEDULER.CREATE_SCHEDULE('S0',repeat_interval=>NULL)",
      "EXEC DBMS_SCHEDULER.CREATE_SCHEDULE('HOL',repeat_interval=>'FREQ=YEARLY;BYDATE=0101,0714')", job('J1', 'FREQ=DAILY;EXCLUDE=HOL', ',enabled=>TRUE'), job('J2', 'HOL'),
      "EXEC DBMS_SCHEDULER.DROP_SCHEDULE('HOL')", "SELECT job_name || ' ' || schedule_type FROM dba_scheduler_jobs WHERE job_name IN ('J1','J2');");
    expect(out).toMatch(/ORA-27415: .*\nORA-06512: at "SYS\.DBMS_ISCHED", line 1154\nORA-06512: at "SYS\.DBMS_SCHEDULER", line 1604/);
    expect(out).toContain('ORA-27491: repeat_interval and start_date cannot both be NULL');
    expect(out).toMatch(/ORA-27479: Cannot drop "SYS"\."HOL" because other objects depend on it\nORA-06512: at "SYS\.DBMS_ISCHED", line 1190\nORA-06512: at "SYS\.DBMS_SCHEDULER", line 1675/);
    expect(out).toMatch(/^J1 CALENDAR$/m);
    expect(out).toMatch(/^J2 CALENDAR$/m);
  });

  it('starts at once a calendar job without start_date, and breaks a PL/SQL interval that answers the past', async () => {
    await sql(job('J1', 'FREQ=HOURLY', ',enabled=>TRUE'), job('J2', 'SYSDATE-1', ',enabled=>TRUE'), job('J3', 'SYSDATE+1', ',enabled=>TRUE'), job('J4', 'NULL', ',enabled=>TRUE'), job('J5', 'FREQ=DAILY;BYHOUR=3'));
    getOracleDatabase(server.getId()).scheduler.sweep();
    const out = await sql("SELECT job_name || ' ' || schedule_type || ' ' || run_count || ' ' || state || ' ' || NVL2(start_date, 'dated', 'undated') FROM dba_scheduler_jobs WHERE job_name LIKE 'J_' ORDER BY 1;",
      "SELECT job_name || ' ' || status || ' ' || error# FROM dba_scheduler_job_run_details WHERE job_name LIKE 'J_' ORDER BY 1;",
      "SELECT ROUND((CAST(next_run_date AS DATE) - CAST(last_start_date AS DATE)) * 24) || ' hours' FROM dba_scheduler_jobs WHERE job_name IN ('J1', 'J3') ORDER BY job_name;");
    expect(out.match(/^J\d .*$|^\d+ hours$/gm)).toEqual([
      'J1 CALENDAR 1 SCHEDULED dated', 'J2 PLSQL 1 BROKEN undated', 'J3 PLSQL 1 SCHEDULED undated', 'J4 PLSQL 1 BROKEN undated', 'J5 CALENDAR 0 DISABLED undated',
      'J1 SUCCEEDED 0', 'J2 FAILED 12005', 'J3 SUCCEEDED 0', 'J4 SUCCEEDED 0', '1 hours', '24 hours',
    ]);
  });
});

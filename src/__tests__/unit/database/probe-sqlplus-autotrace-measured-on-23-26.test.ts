/**
 * Probe - SET AUTOTRACE, measured on Oracle Free 23.26 (gvenzl/oracle-free, SQL*Plus 23.26): each fixture of
 * fixtures/sqlplus-23.26-autotrace was run with `sqlplus -s / as sysdba @script < /dev/null` and kept as captured. The probe replays
 * the script with FREEPDB1 renamed ORCLPDB1 (the simulator's pluggable database) and compares the screens after four reductions it
 * states: 23.26's `Help: https://docs.oracle.com/error-help/...` lines are dropped (19.3 prints none); an error report keeps its ORA-
 * code only, because 23.26 rewrote the texts the simulator prints in their 19c wording (`table or view "SYS"."X" does not exist`,
 * `Cannot connect to database. Service ... is not registered`, `invalid credential or not authorized`); the body of an Execution Plan
 * section is one token, because DBMS_XPLAN's figures and hash values are the simulator's own estimates (TODO.md, [oracle-plan]); the
 * value of every traced statistic but `rows processed` is one token whose field must still be eleven characters wide, and an
 * `Elapsed:` time is one token.
 *
 * What SQL*Plus does. `SET AUTOT[RACE] {OFF|ON|TRACE[ONLY]} [EXP[LAIN]] [STAT[ISTICS]]`: TRACE needs five letters, EXP three, STAT
 * four; a first word that is not a mode prints the Usage line, a word left over after the flags is read as the next SET option (`on
 * ex` sets ON EXPLAIN STATISTICS then answers SP2-0158 for `ex`, `on statistics heading off` sets both). SHOW prints the mode then
 * EXPLAIN then STATISTICS, whatever order they were typed in. STATISTICS asks `SELECT DISTINCT SID FROM V$MYSTAT` on the session and
 * opens a second session for the same user that reads `SYS.V_$STATNAME` once and `SYS.V_$SESSTAT` before and after each traced
 * statement (V$SESSION counts two sessions, one again once STATISTICS is off); without access to V$MYSTAT it answers SP2-0618 and
 * SP2-0611 and keeps EXPLAIN only (`on statistics` becomes OFF), and SELECT_CATALOG_ROLE grants it. Queries and DML are traced, DDL,
 * PL/SQL and failing statements are not. The explain section is `''`, `Execution Plan`, 58 dashes, DBMS_XPLAN.DISPLAY's lines, `''`;
 * the statistics section `''`, `Statistics`, 58 dashes, ten `%11d  name` lines in statistic number order, `rows processed`, `''`; both
 * come after the feedback, `Commit complete.` and `Elapsed:` lines. TRACEONLY hides the rows of a query but keeps its feedback area
 * and DML messages; TRACEONLY EXPLAIN does not run a query, whose error is still reported as the statement's. A successful CONNECT
 * sets AUTOTRACE OFF; DISCONNECT and a failed CONNECT keep it, and a failed CONNECT, ORA-12514 included, leaves the user disconnected
 * with `Warning: You are no longer connected to ORACLE.`. SYS.DBA_USERS, SYS.USER_TABLES, SYS.ALL_USERS and SYS.V_$STATNAME resolve
 * like their public names, with the same privileges.
 *
 * Discriminated with `git stash`: the nine cases below the witness fail before the change (SET AUTOTRACE answered SP2-0158 and SHOW
 * AUTOTRACE always OFF, so nothing was traced; a CONNECT refused by the listener kept the previous session; `SYS.V_$STATNAME` and
 * `SYS.DBA_USERS` answered ORA-00942 to SYS). The witness passes either way: a table created, filled, queried and dropped, and SHOW
 * AUTOTRACE before any SET.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const FIXTURES = join(__dirname, 'fixtures', 'sqlplus-23.26-autotrace');

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'DB');
});

const SECTION_RULE = '-'.repeat(58);
const PLAN_LINE = /^(?:$|\||Plan hash value: |-+$|Predicate Information \(identified by operation id\):$|Note$|\s+\d+ - |\s+- |\s{6,}\S)/;
const TRACED_STATISTIC = /^( *\d+)  ((?!rows processed$)[a-zA-Z].*)$/;

const reducedPlans = (lines: readonly string[]): string[] => {
  const reduced: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    reduced.push(lines[index]);
    if (lines[index] !== 'Execution Plan' || lines[index + 1] !== SECTION_RULE) continue;
    reduced.push(SECTION_RULE);
    let end = index + 2;
    while (end < lines.length && PLAN_LINE.test(lines[end])) end++;
    let body = end;
    while (body > index + 2 && lines[body - 1] === '') body--;
    if (body > index + 2) reduced.push('<plan>');
    for (let blank = body; blank < end; blank++) reduced.push('');
    index = end - 1;
  }
  return reduced;
};

const reducedErrors = (lines: readonly string[]): string[] => {
  const reduced: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    reduced.push(lines[index]);
    if (lines[index] !== 'ERROR:' && !/^ERROR at line \d+:$/.test(lines[index])) continue;
    const code = /^(ORA-\d{5}):/.exec(lines[index + 1] ?? '');
    if (code === null) continue;
    reduced.push(code[1]);
    let end = index + 2;
    while (end < lines.length && lines[end] !== '') end++;
    index = end - 1;
  }
  return reduced;
};

const reducedValues = (line: string): string => {
  const traced = TRACED_STATISTIC.exec(line);
  if (traced !== null && traced[1].length === 11) return `<value>  ${traced[2]}`;
  return line.replace(/^Elapsed: \d\d:\d\d:\d\d\.\d\d$/, 'Elapsed: <time>');
};

const screen = (text: string): string[] => reducedErrors(reducedPlans(
  text.replace(/\s+$/, '').split('\n')
    .filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/'))
    .map(line => line.replace(/\s+$/, '')),
)).map(reducedValues);

const captured = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8'));

const run = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8').replace(/FREEPDB1/g, 'ORCLPDB1'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('SET AUTOTRACE as SQL*Plus 23.26 runs it', () => {
  it('WITNESS: a table created, filled, queried and dropped, and SHOW AUTOTRACE before any SET', async () => {
    expect(await run('witness')).toEqual(captured('witness'));
  });

  it('the grammar: abbreviations, Usage, leftover words read as the next SET option, SHOW order', async () => {
    expect(await run('grammar01')).toEqual(captured('grammar01'));
  });

  it('a query traced with EXPLAIN, STATISTICS, both, TRACEONLY EXPLAIN and TRACEONLY', async () => {
    expect(await run('query01')).toEqual(captured('query01'));
  }, 60_000);

  it('TRACEONLY keeps the feedback area, FEEDBACK OFF, no rows, and TRACEONLY EXPLAIN runs DML but not a query', async () => {
    expect(await run('layout01')).toEqual(captured('layout01'));
  }, 60_000);

  it('the sections follow Elapsed and Commit complete, and a failing statement is not traced', async () => {
    expect(await run('order01')).toEqual(captured('order01'));
  }, 60_000);

  it('STATISTICS opens a second session for the user and closes it when turned off', async () => {
    expect(await run('sessions01')).toEqual(captured('sessions01'));
  }, 60_000);

  it('without V$MYSTAT, STATISTICS answers SP2-0618 and SP2-0611; SELECT_CATALOG_ROLE grants it over Oracle Net', async () => {
    expect(await run('plustrace01')).toEqual(captured('plustrace01'));
  }, 60_000);

  it('a successful CONNECT sets AUTOTRACE OFF, DISCONNECT keeps it', async () => {
    expect(await run('reset01')).toEqual(captured('reset01'));
  }, 60_000);

  it('a failed CONNECT disconnects, refused by the listener too, and keeps AUTOTRACE', async () => {
    expect(await run('connect01')).toEqual(captured('connect01'));
  }, 60_000);

  it('SYS.V_$STATNAME, SYS.DBA_USERS, SYS.USER_TABLES and SYS.ALL_USERS resolve with the privileges of their public names', async () => {
    expect(await run('sysviews01')).toEqual(captured('sysviews01'));
  }, 60_000);
});

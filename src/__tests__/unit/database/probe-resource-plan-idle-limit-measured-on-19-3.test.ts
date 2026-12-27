/*
 * MAX_IDLE_TIME of a resource plan directive was stored, shown in DBA_RSRC_PLAN_DIRECTIVES and never applied.
 * Measured on 19.3 (container ora19, MAX_IDLE_TIME => 60): one second past the limit DBRM kills the session, which
 * leaves V$SESSION at once; its client gets ORA-03135 with the process and session numbers at its next statement, then
 * ORA-03114; the alert log says KILL HARD SAFE -/-/NO_REPLAY, reason "resource manager max_idle_time", requestor DBRM;
 * V$RSRC_CONSUMER_GROUP.IDLE_SESSIONS_KILLED counts it for the group.
 *
 * Before the change 4 of the 5 cases fall. Passes either way: a session of a group without a limit stays (witness).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

const ALERT = '/u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log';
let clock: VirtualTimeScheduler;
let host: LinuxServer;

function session(...args: string[]) {
  const { subShell } = SqlPlusSubShell.create(host, args);
  return (...lines: string[]): string => lines.map(line => subShell.processLine(line).output.join('\n')).join('\n');
}

const present = (user: string): string => session('/', 'as', 'sysdba')(`SELECT 'here ' || COUNT(*) FROM v$session WHERE username = '${user}';`);

beforeEach(() => {
  resetAllOracleInstances();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  host = new LinuxServer('linux-server', 'db1');
  const sys = session('/', 'as', 'sysdba');
  sys('CREATE USER zidle IDENTIFIED BY "Zidle_2026_a";', 'GRANT CREATE SESSION TO zidle;',
    'CREATE USER zfree IDENTIFIED BY "Zfree_2026_a";', 'GRANT CREATE SESSION TO zfree;');
  for (const call of [
    'CREATE_PENDING_AREA', "CREATE_CONSUMER_GROUP('ZG','z')", "CREATE_PLAN('ZPLAN','z')",
    "CREATE_PLAN_DIRECTIVE(plan=>'ZPLAN', group_or_subplan=>'ZG', comment=>'z', mgmt_p1=>50, max_idle_time=>60)",
    "CREATE_PLAN_DIRECTIVE(plan=>'ZPLAN', group_or_subplan=>'OTHER_GROUPS', comment=>'z', mgmt_p1=>50)",
    "SET_CONSUMER_GROUP_MAPPING('ORACLE_USER','ZIDLE','ZG')", 'SUBMIT_PENDING_AREA',
  ]) expect(sys(`EXEC DBMS_RESOURCE_MANAGER.${call}`)).not.toContain('ORA-');
  expect(sys("ALTER SYSTEM SET resource_manager_plan = 'ZPLAN' SCOPE = MEMORY;")).toContain('System altered.');
});

afterEach(() => __setDefaultScheduler(null));

describe('MAX_IDLE_TIME of a resource plan, as measured on 19.3', () => {
  it('leaves the session alone at the limit and removes it one second later', () => {
    session('zidle/Zidle_2026_a')('SELECT 1 FROM dual;');
    clock.advance(59_000);
    expect(present('ZIDLE')).toContain('here 1');
    clock.advance(2_000);
    expect(present('ZIDLE')).toContain('here 0');
  });

  it('answers ORA-03135 with the numbers of the session, then ORA-03114', () => {
    const idle = session('zidle/Zidle_2026_a');
    idle('SELECT 1 FROM dual;');
    clock.advance(61_000);
    expect(idle('SELECT 2 FROM dual;')).toMatch(/ORA-03135: connection lost contact\nProcess ID: \d+\nSession ID: \d+ Serial number: \d+/);
    expect(idle('SELECT 3 FROM dual;')).toContain('ORA-03114: not connected to ORACLE');
  });

  it('is written in the alert log by DBRM without waiting for anybody to type', () => {
    session('zidle/Zidle_2026_a')('SELECT 1 FROM dual;');
    clock.advance(61_000);
    expect(host.readFileForEditor(ALERT)).toMatch(new RegExp([
      '^Process termination requested for pid \\d+ \\[source = rdbms\\], \\[info = 2\\] \\[request issued by pid: [1-9]\\d*, uid: 54321\\]\\n(?:[^\\n]*\\n)?',
      'KILL SESSION for sid=\\(\\d+, \\d+\\):\\n  Reason = resource manager max_idle_time\\n  Mode = KILL HARD SAFE -/-/NO_REPLAY\\n',
      '  Requestor = DBRM \\(orapid = [1-9]\\d*, ospid = [1-9]\\d*, inst = 1\\)\\n  Owner = Process: USER \\(orapid = \\d+, ospid = \\d+\\)\\n  Result = ORA-0',
    ].join(''), 'm'));
  });

  it('counts the kill for the group', () => {
    session('zidle/Zidle_2026_a')('SELECT 1 FROM dual;');
    clock.advance(61_000);
    expect(session('/', 'as', 'sysdba')("SELECT name || ' ' || idle_sessions_killed AS n FROM v$rsrc_consumer_group;"))
      .toMatch(/OTHER_GROUPS 0[\s\S]*ZG 1[\s\S]*_ORACLE_BACKGROUND_GROUP_ 0/);
  });

  it('keeps a session whose group has no limit', () => {
    const free = session('zfree/Zfree_2026_a');
    free("SELECT 1 FROM dual;");
    clock.advance(600_000);
    expect(free("SELECT 'still' || 'here' FROM dual;")).toContain('stillhere');
  });
});

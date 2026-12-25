/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-dbms-job holds six scripts typed at SQL*Plus and what the real server answered:
 * DBMS_JOB on top of the scheduler (transaction, USER_JOBS, USER_SCHEDULER_JOBS, USER_OBJECTS, refusals, runs, rights), the interval grammar and
 * DBMS_SESSION.SLEEP. Job numbers and object numbers are left out of the comparison: they depend on what the database submitted before. The runs of the job
 * queue were read on the same server after a COMMIT and a pause; here the queue is swept by hand, the clock of the suite does not turn.
 *
 * Discriminated in a worktree at HEAD: 15 of the 16 cases fall before the change. The one that passes either way is the WITNESS, a DBMS_SCHEDULER job that
 * the same sweep runs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { OracleDatabase } from '@/database/oracle/OracleDatabase';
import { captureOracleDelta, restoreOracleDelta } from '@/database/oracle/persistence/OracleStateDelta';
import { getOracleDatabase } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-dbms-job');

let server: LinuxServer;

async function sqlplus(script: string): Promise<string[]> {
  return String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`)).split('\n');
}

const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines
  .map(line => line.replace(/^(?: +\d+ )+ (?=\S)/, '').replace(/DBMS_JOB\$_\d+/g, 'DBMS_JOB$_<n>').replace(/job=>\d+/g, 'job=><n>').trimEnd())
  .filter(line => line !== '');
const SETTINGS = 'set lines 200 pages 0 feedback off tab off';
const answered = async (...lines: string[]): Promise<string[]> => (await sqlplus([SETTINGS, ...lines].join('\n'))).map(line => line.trim()).filter(line => line !== '');
const sweep = (): number => getOracleDatabase(server.getId()).scheduler.sweep();

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

afterEach(() => { vi.useRealTimers(); });

describe('the scripts answered by the real 19.3', () => {
  it.each(['queue', 'refusals', 'running', 'rights', 'sleep', 'intervals'])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(`set pages 100 lines 160\n${captured(`${name}.sql`)}`))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

describe('the job queue', () => {
  const STATE = "select broken || ' ' || failures || ' ' || round(cast(next_date as date) - sysdate) from user_jobs;";
  const submitted = (what: string, interval = "'sysdate+1'"): string => `exec dbms_job.isubmit(7, '${what.replace(/'/g, "''")}', sysdate, ${interval});`;

  it('runs a submitted job only once it is committed', async () => {
    await answered('create table marks(w varchar2(99));');
    const { executor } = getOracleDatabase(server.getId()).connectAsSysdba();
    getOracleDatabase(server.getId()).executeSql(executor, "begin dbms_job.isubmit(7, 'insert into marks values(user);', sysdate); end;");
    expect(sweep()).toBe(0);
    getOracleDatabase(server.getId()).executeSql(executor, 'commit');
    expect(sweep()).toBe(1);
    expect(await answered('select w from marks;', 'select count(*) from user_jobs;')).toEqual(['SYS', '0']);
  });

  it('plans the next run with the interval', async () => {
    await answered(submitted('null;'));
    sweep();
    expect(await answered(STATE)).toEqual(['N 0 1']);
  });

  it('lets the job choose its next date', async () => {
    await answered(submitted('next_date := sysdate + 10;'));
    sweep();
    expect(await answered(STATE)).toEqual(['N 0 10']);
  });

  it('lets the job break itself', async () => {
    await answered(submitted('broken := true;'));
    sweep();
    expect(await answered(STATE)).toEqual(['Y 0 0']);
  });

  it('counts a failure and keeps the job', async () => {
    await answered(submitted('zorg;'));
    sweep();
    expect(await answered(STATE, "select status || ' ' || error# from user_scheduler_job_run_details;")).toEqual(['N 1 1', 'FAILED 6550']);
  });

  it('forgets a failed job that has no interval', async () => {
    await answered(submitted('zorg;', 'null'));
    sweep();
    expect(await answered('select count(*) from user_jobs;', 'exec dbms_job.remove(7);')).toEqual([
      '0', 'BEGIN dbms_job.remove(7); END;', '*', 'ERROR at line 1:', 'ORA-23421: job number 7 is not a job in the job queue', 'ORA-06512: at "SYS.DBMS_SYS_ERROR", line 86',
      'ORA-06512: at "SYS.DBMS_ISCHED", line 9385', 'ORA-06512: at "SYS.DBMS_IJOB", line 237', 'ORA-06512: at "SYS.DBMS_JOB", line 189', 'ORA-06512: at line 1',
    ]);
  });

  it('runs nothing while job_queue_processes is 0', async () => {
    await answered(submitted('null;'), 'alter system set job_queue_processes=0;');
    expect(sweep()).toBe(0);
    await answered('alter system set job_queue_processes=80;');
    expect(sweep()).toBe(1);
  });

  it('survives an exported lab, numbering included', async () => {
    await answered('variable j number', "exec dbms_job.submit(:j, 'null;', sysdate + 1);", "exec dbms_job.submit(:j, 'null;', sysdate + 1);");
    const delta = captureOracleDelta(getOracleDatabase(server.getId()), new OracleDatabase());
    const reopened = new LinuxServer('linux-server', 'ORA2', 0, 0);
    restoreOracleDelta(getOracleDatabase(reopened.getId()), delta!);
    server = reopened;
    expect(await answered('variable j number', "exec dbms_job.submit(:j, 'null;', sysdate + 1);", 'select job from user_jobs order by 1;')).toEqual(['1', '2', '3']);
  });

  it('WITNESS: the same sweep runs a DBMS_SCHEDULER job', async () => {
    await answered("exec dbms_scheduler.create_job(job_name => 'W', job_type => 'PLSQL_BLOCK', job_action => 'null;', enabled => true);");
    expect(sweep()).toBe(1);
  });
});

describe('DBMS_SESSION.SLEEP at the SQL*Plus prompt', () => {
  it('holds the prompt until the seconds are over', async () => {
    const { subShell } = SqlPlusSubShell.create(server, ['-s', '/', 'as', 'sysdba'], 'oracle');
    const startedAt = Date.now();
    const result = await subShell!.processLineCooperative('exec dbms_session.sleep(0.4)');
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(350);
    expect(result.output.join('\n')).toContain('PL/SQL procedure successfully completed.');
  });
});

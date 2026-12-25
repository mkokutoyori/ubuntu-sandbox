/**
 * Measured on a real 19.3 (container ora19):
 * - DBA_SCHEDULER_WINDOWS lists nine windows, seven enabled, Monday to Friday at 22:00 for four hours and the week end at 06:00 for
 *   twenty; DURATION is INTERVAL DAY(3) TO SECOND(0), as RUN_DURATION of the run details, and prints +000 04:00:00;
 * - DBA_HIST_WR_CONTROL prints its INTERVAL DAY(5) TO SECOND(1) as +00000 01:00:00.0;
 * - a STORED_PROCEDURE job whose procedure is invalid ends FAILED with ORA-06575, written in ERRORS and ADDITIONAL_INFO.
 * - an exported lab keeps its jobs, their next run and their history, as the datafiles of a real database do.
 * Before: three windows (one of them WEEKEND_WINDOW, enabled), +00 04:00:00.000000 everywhere, error 6550 and an empty ERRORS, and no job at all after a
 * lab was reopened.
 * The five cases fall before the change except the WITNESS, a job that succeeds.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { OracleDatabase } from '@/database/oracle/OracleDatabase';
import { captureOracleDelta, restoreOracleDelta } from '@/database/oracle/persistence/OracleStateDelta';
import { getOracleDatabase } from '@/terminal/commands/database';

describe('scheduler windows, intervals and job errors', () => {
  let server: LinuxServer;
  const sql = async (...lines: string[]): Promise<string> => String(await server.executeCommand(
    `su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\nSET LINESIZE 300 PAGESIZE 0 FEEDBACK OFF TRIMSPOOL ON\n${lines.join('\n')}\nEXIT\nEOF`));

  beforeEach(() => { server = new LinuxServer('linux-server', 'ORA', 0, 0); });

  it('WITNESS: a valid procedure succeeds', async () => {
    const out = await sql('CREATE PROCEDURE system.p AS BEGIN NULL; END;', '/', "EXEC DBMS_SCHEDULER.CREATE_JOB(job_name => 'SYSTEM.J', job_type => 'STORED_PROCEDURE', job_action => 'SYSTEM.P')",
      "EXEC DBMS_SCHEDULER.RUN_JOB('SYSTEM.J', FALSE)", "SELECT status || ' ' || error# FROM dba_scheduler_job_run_details WHERE job_name = 'J';");
    expect(out).toMatch(/^SUCCEEDED 0$/m);
  });

  it('lists the nine windows and their calendars', async () => {
    const out = await sql('SELECT enabled, window_name, repeat_interval FROM dba_scheduler_windows;');
    expect(out.match(/^(?:TRUE|FALSE)\s/gm)).toHaveLength(9);
    expect(out.match(/^TRUE\s/gm)).toHaveLength(7);
    expect(out).toMatch(/freq=daily;byday=SUN;byhour=6;byminute=0; bysecond=0/);
  });

  it('prints intervals with the precision of their column', async () => {
    const out = await sql("SELECT duration FROM dba_scheduler_windows WHERE window_name = 'SUNDAY_WINDOW';", 'SELECT snap_interval FROM dba_hist_wr_control;', 'SELECT retention FROM dba_hist_wr_control;');
    expect(out).toMatch(/^\+000 20:00:00$/m);
    expect(out).toMatch(/^\+00000 01:00:00\.0$/m);
    expect(out).toMatch(/^\+00008 00:00:00\.0$/m);
  });

  it('writes ORA-06575 in ERRORS for an invalid procedure', async () => {
    const out = await sql('CREATE PROCEDURE system.p AS BEGIN INSERT INTO system.nope VALUES (1); END;', '/', "EXEC DBMS_SCHEDULER.CREATE_JOB(job_name => 'SYSTEM.J', job_type => 'STORED_PROCEDURE', job_action => 'SYSTEM.P')",
      "EXEC DBMS_SCHEDULER.RUN_JOB('SYSTEM.J', FALSE)", "SELECT error# || ' [' || errors || ']' FROM dba_scheduler_job_run_details WHERE job_name = 'J';");
    expect(out).toContain('6575 [ORA-06575: Package or function P is in an invalid state');
  });

  it('keeps the jobs, their next run and their history when the lab is reopened', async () => {
    await sql("EXEC DBMS_SCHEDULER.CREATE_JOB(job_name => 'SYSTEM.J', job_type => 'PLSQL_BLOCK', job_action => 'BEGIN NULL; END;', repeat_interval => 'FREQ=DAILY; BYHOUR=5', enabled => TRUE)", "EXEC DBMS_SCHEDULER.RUN_JOB('SYSTEM.J')");
    const live = getOracleDatabase(server.getId());
    const file = JSON.parse(JSON.stringify(captureOracleDelta(live, new OracleDatabase())));
    const reopened = new OracleDatabase();
    restoreOracleDelta(reopened, file);
    const [job] = reopened.scheduler.getAllJobs();
    expect(job).toMatchObject({ owner: 'SYSTEM', jobName: 'J', state: 'SCHEDULED', repeatInterval: 'FREQ=DAILY; BYHOUR=5' });
    expect(job.nextRunDate).toEqual(live.scheduler.getJob('SYSTEM', 'J')!.nextRunDate);
    expect(reopened.scheduler.getAllRuns().map(run => run.status)).toEqual(['SUCCEEDED']);
  });
});

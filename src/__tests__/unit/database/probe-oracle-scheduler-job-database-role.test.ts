/*
 * Probe: DBA_SCHEDULER_JOB_ROLES was absent, DBA_SCHEDULER_JOBS gave JOB_CREATOR as the job's owner and SCHEDULE_TYPE PLSQL for every repeating job, where the real Oracle Database Free 23.26.4
 * (docker, PDB FREEPDB1) answers the creating user (SYS for a job created by SYS in another schema), CALENDAR for a calendaring expression (FREQ=DAILY) and PLSQL only for a PL/SQL
 * expression; a job created by a user carries DATABASE_ROLE PRIMARY (ALL is the value of the Oracle-supplied jobs). The role now decides: a PRIMARY job is swept on a primary database, a job whose
 * DATABASE_ROLE was set to LOGICAL STANDBY with DBMS_SCHEDULER.SET_ATTRIBUTE is not (no logical standby is modelled), and any other value is refused.
 * The real answers are replayed in probe-oracle-security-vs-real-oracle (fixtures/oracle-free-java-policy-job-roles-sys-privs-all.json, 10 of its 15 statements fall before the change).
 * Discriminated with git stash on src: 3 of 4 fall here before the change; the witness (a PRIMARY job runs on a primary) passes either way.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { typed } from '../../support/sqlplusTyping';

let virtualTime: VirtualTimeScheduler;

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); resetAllOracleInstances(); Logger.reset();
  virtualTime = new VirtualTimeScheduler();
  __setDefaultScheduler(virtualTime);
});

afterEach(() => { __setDefaultScheduler(null); });

const boot = (name: string) => SqlPlusSubShell.create(new LinuxServer('linux-server', name, 100, 100), ['/', 'as', 'sysdba']).subShell;
const run = (shell: SqlPlusSubShell, sql: string) => typed(shell, sql);

describe('the database role of a scheduler job', () => {
  it('WITNESS: a PRIMARY job runs on a primary database', () => {
    const shell = boot('jobrole-1');
    run(shell, 'CREATE TABLE t (id NUMBER);');
    run(shell, "BEGIN DBMS_SCHEDULER.CREATE_JOB('J1', 'PLSQL_BLOCK', 'INSERT INTO t VALUES (1);', '', '', '', 'TRUE'); END;");
    virtualTime.advance(1100);
    expect(run(shell, 'SELECT COUNT(*) AS n FROM t;')).toMatch(/\b1\b/);
  });

  it('a job set to LOGICAL STANDBY is not swept', () => {
    const shell = boot('jobrole-2');
    run(shell, 'CREATE TABLE t (id NUMBER);');
    run(shell, "BEGIN DBMS_SCHEDULER.CREATE_JOB('J1', 'PLSQL_BLOCK', 'INSERT INTO t VALUES (1);', '', '', '', 'FALSE'); END;");
    run(shell, "BEGIN DBMS_SCHEDULER.SET_ATTRIBUTE('J1', 'database_role', 'LOGICAL STANDBY'); END;");
    run(shell, "BEGIN DBMS_SCHEDULER.ENABLE('J1'); END;");
    virtualTime.advance(1100);
    expect(run(shell, 'SELECT COUNT(*) AS n FROM t;')).toMatch(/\b0\b/);
    expect(run(shell, "SELECT database_role FROM dba_scheduler_job_roles WHERE job_name = 'J1';")).toContain('LOGICAL STANDBY');
  });

  it('a value Oracle does not know leaves the role unchanged', () => {
    const shell = boot('jobrole-3');
    run(shell, "BEGIN DBMS_SCHEDULER.CREATE_JOB('J1', 'PLSQL_BLOCK', 'NULL;', '', '', '', 'FALSE'); END;");
    run(shell, "BEGIN DBMS_SCHEDULER.SET_ATTRIBUTE('J1', 'database_role', 'NOWHERE'); END;");
    expect(run(shell, "SELECT database_role FROM dba_scheduler_job_roles WHERE job_name = 'J1';")).toContain('PRIMARY');
  });

  it('CALENDAR for a calendaring expression, PLSQL for a PL/SQL one, and the creator is the user who created the job', () => {
    const shell = boot('jobrole-4');
    run(shell, "BEGIN DBMS_SCHEDULER.CREATE_JOB('JC', 'PLSQL_BLOCK', 'NULL;', '', 'FREQ=DAILY', '', 'FALSE'); END;");
    run(shell, "BEGIN DBMS_SCHEDULER.CREATE_JOB('JP', 'PLSQL_BLOCK', 'NULL;', '', 'SYSDATE+1', '', 'FALSE'); END;");
    const types = run(shell, "SELECT job_name, schedule_type, job_creator FROM dba_scheduler_jobs WHERE job_name IN ('JC', 'JP') ORDER BY 1;");
    expect(types).toMatch(/JC\s+CALENDAR\s+SYS/);
    expect(types).toMatch(/JP\s+PLSQL\s+SYS/);
  });
});

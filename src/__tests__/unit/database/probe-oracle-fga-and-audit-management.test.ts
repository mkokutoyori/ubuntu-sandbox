/**
 * Fine-grained auditing (DBMS_FGA) and trail management (DBMS_AUDIT_MGMT) measured against the Oracle 19c PL/SQL Packages
 * Reference (DBMS_FGA, DBMS_AUDIT_MGMT) and the Database Reference (ALL_AUDIT_POLICIES, DBA_FGA_AUDIT_TRAIL,
 * DBA_AUDIT_MGMT_CLEAN_EVENTS / CLEANUP_JOBS / CONFIG_PARAMS / LAST_ARCH_TS); error texts from the 19c error help pages.
 *
 * Measured before the change: DBMS_FGA.ADD_POLICY was parsed by a regular expression that read only named arguments,
 * stored audit_condition, audit_column, handler, audit_trail and audit_column_opts without evaluating any of them (every
 * matching statement was recorded, with its text), accepted any table and a duplicate policy, and DROP/ENABLE of a missing policy
 * were silent; DBA_AUDIT_POLICIES lacked POLICY_COLUMN, PF_*, AUDIT_TRAIL, POLICY_COLUMN_OPTIONS; DBA_FGA_AUDIT_TRAIL lacked
 * SQL_BIND, SCN, STATEMENTID...; no XML trail. Every DBMS_AUDIT_MGMT call returned success and did nothing: CLEAN_AUDIT_TRAIL
 * deleted no record, the last archive timestamp and the properties were not stored, CLEAN_EVENTS and CLEANUP_JOBS did not
 * exist, the config view was a constant, `SYSTIMESTAMP - INTERVAL '1' DAY` was a PL/SQL syntax error.
 *
 * The unknown column and the bad statement type were read as ORA-00904 and ORA-28104 from the reference; the 19.3 image answers
 * ORA-28140 and ORA-28106, and the first case now says so.
 *
 * All 15 cases fall on the source before the change (measured with git stash on the source, the probe kept).
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { typed } from '../../support/sqlplusTyping';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
});

let counter = 0;

function lab() {
  const srv = new LinuxServer('linux-server', `fg${++counter}`, 100, 100);
  const sh = SqlPlusSubShell.create(srv, ['/', 'as', 'sysdba']).subShell;
  const run = (sql: string): string => typed(sh, sql);
  run('CREATE TABLE emp (id NUMBER, sal NUMBER, dep VARCHAR2(5));');
  run("INSERT INTO emp VALUES (1, 100, 'IT');");
  run("INSERT INTO emp VALUES (2, 20, 'HR');");
  run('COMMIT;');
  return { sh, run };
}

function readerLab() {
  const { sh, run } = lab();
  run('GRANT DBA TO dba1 IDENTIFIED BY dba1;');
  run('CREATE PUBLIC SYNONYM emp FOR sys.emp;');
  run('GRANT INSERT, UPDATE, DELETE ON sys.emp TO dba1;');
  run('CONNECT dba1/dba1');
  return { sh, run };
}

const fga = (run: (sql: string) => string, where = '1 = 1'): string =>
  run(`SELECT policy_name, statement_type, sql_text FROM dba_fga_audit_trail WHERE ${where} ORDER BY entryid;`);

describe('DBMS_FGA.ADD_POLICY validates and stores what it is given', () => {
  it('a missing object, an unknown column, a bad statement type, a duplicate; drop and enable of a missing policy', () => {
    const { run } = lab();
    expect(run("EXEC DBMS_FGA.ADD_POLICY('SYS', 'NOPE', 'P0');")).toContain('ORA-00942');
    expect(run("EXEC DBMS_FGA.ADD_POLICY('SYS', 'EMP', 'P0', audit_column => 'NOCOL');")).toContain('ORA-28140');
    expect(run("EXEC DBMS_FGA.ADD_POLICY('SYS', 'EMP', 'P0', statement_types => 'MERGE');")).toContain('ORA-28106');
    expect(run("EXEC DBMS_FGA.ADD_POLICY('SYS', 'EMP', 'P0');")).toContain('PL/SQL procedure successfully completed.');
    expect(run("EXEC DBMS_FGA.ADD_POLICY('SYS', 'EMP', 'P0');")).toContain('ORA-28101');
    expect(run("EXEC DBMS_FGA.DROP_POLICY('SYS', 'EMP', 'NOSUCH');")).toContain('ORA-28102');
    expect(run("EXEC DBMS_FGA.ENABLE_POLICY('SYS', 'EMP', 'NOSUCH');")).toContain('ORA-28102');
    expect(run("EXEC DBMS_FGA.DROP_POLICY('SYS', 'EMP', 'P0');")).toContain('PL/SQL procedure successfully completed.');
  });

  it('DBA_AUDIT_POLICIES carries the documented columns with the values given', () => {
    const { run } = lab();
    run("EXEC DBMS_FGA.ADD_POLICY(object_schema => 'SYS', object_name => 'EMP', policy_name => 'P1', audit_condition => 'SAL > 50', audit_column => 'SAL, DEP', enable => FALSE, statement_types => 'SELECT, UPDATE', audit_column_opts => DBMS_FGA.ALL_COLUMNS);");
    const out = run("SELECT policy_text, policy_column, enabled, sel, ins, upd, del, audit_trail, policy_column_options FROM dba_audit_policies WHERE policy_name = 'P1';");
    expect(out).toMatch(/SAL > 50\s+SAL,DEP\s+NO\s+YES\s+NO\s+YES\s+NO\s+DB\+EXTENDED\s+ALL_COLUMNS/);
    expect(run("SELECT policy_column FROM dba_audit_policy_columns WHERE policy_name = 'P1' ORDER BY 1;")).toMatch(/DEP[\s\S]*SAL/);
  });
});

describe('what a fine-grained policy records', () => {
  it('audit_condition is evaluated on the rows the statement reaches', () => {
    const { run } = readerLab();
    run("EXEC DBMS_FGA.ADD_POLICY('SYS', 'EMP', 'PC', 'SAL > 50', 'SAL');");
    run('SELECT sal FROM emp WHERE id = 2;');
    expect(fga(run)).toContain('no rows selected');
    run('SELECT sal FROM emp WHERE id = 1;');
    expect(fga(run)).toMatch(/PC\s+SELECT/);
  });

  it('audit_column: a query that does not reference it is not audited; ANY and ALL differ', () => {
    const { run } = readerLab();
    run("EXEC DBMS_FGA.ADD_POLICY('SYS', 'EMP', 'PA', NULL, 'SAL, DEP', NULL, NULL, TRUE, 'SELECT', NULL, DBMS_FGA.ANY_COLUMNS);");
    run("EXEC DBMS_FGA.ADD_POLICY('SYS', 'EMP', 'PL', NULL, 'SAL, DEP', NULL, NULL, TRUE, 'SELECT', NULL, DBMS_FGA.ALL_COLUMNS);");
    run('SELECT id FROM emp;');
    expect(fga(run)).toContain('no rows selected');
    run('SELECT sal FROM emp;');
    const out = fga(run);
    expect(out).toMatch(/PA\s+SELECT/);
    expect(out).not.toMatch(/PL\s+SELECT/);
    run('SELECT sal, dep FROM emp;');
    expect(fga(run, "policy_name = 'PL'")).toMatch(/PL\s+SELECT/);
  });

  it('INSERT is judged on the values inserted, DELETE and UPDATE on the rows they reach', () => {
    const { run } = readerLab();
    run("EXEC DBMS_FGA.ADD_POLICY('SYS', 'EMP', 'PI', 'SAL > 500', NULL, NULL, NULL, TRUE, 'INSERT, UPDATE, DELETE');");
    run("INSERT INTO emp VALUES (3, 10, 'X');");
    run("INSERT INTO emp VALUES (4, 900, 'Y');");
    run('UPDATE emp SET sal = 1 WHERE id = 1;');
    run('DELETE FROM emp WHERE id = 4;');
    const out = fga(run);
    expect(out.match(/PI\s+INSERT/g)?.length).toBe(1);
    expect(out).not.toMatch(/PI\s+UPDATE/);
    expect(out).toMatch(/PI\s+DELETE/);
  });

  it('the statement text is kept only by the EXTENDED trails', () => {
    const { run } = readerLab();
    run("EXEC DBMS_FGA.ADD_POLICY('SYS', 'EMP', 'PD', NULL, NULL, NULL, NULL, TRUE, 'SELECT', DBMS_FGA.DB);");
    run("EXEC DBMS_FGA.ADD_POLICY('SYS', 'EMP', 'PE', NULL, NULL, NULL, NULL, TRUE, 'SELECT', DBMS_FGA.DB + DBMS_FGA.EXTENDED);");
    run('SELECT * FROM emp;');
    const out = fga(run);
    expect(out).toMatch(/PE\s+SELECT\s+SELECT \* FROM emp/);
    expect(out).toMatch(/PD\s+SELECT\s*$/m);
  });

  it('an XML policy writes V$XML_AUDIT_TRAIL, not DBA_FGA_AUDIT_TRAIL', () => {
    const { run } = readerLab();
    run("EXEC DBMS_FGA.ADD_POLICY('SYS', 'EMP', 'PX', NULL, NULL, NULL, NULL, TRUE, 'SELECT', DBMS_FGA.XML);");
    run('SELECT * FROM emp;');
    expect(fga(run)).toContain('no rows selected');
    expect(run("SELECT policy_name FROM v$xml_audit_trail WHERE policy_name = 'PX';")).toMatch(/^PX\s*$/m);
  });

  it('the event handler runs with the schema, the object and the policy', () => {
    const { run } = readerLab();
    run('CREATE TABLE hlog (o VARCHAR2(30), n VARCHAR2(30), p VARCHAR2(30));');
    run('CREATE OR REPLACE PROCEDURE fga_handler (s VARCHAR2, o VARCHAR2, p VARCHAR2) AS BEGIN INSERT INTO hlog VALUES (s, o, p); END;');
    run("EXEC DBMS_FGA.ADD_POLICY('SYS', 'EMP', 'PH', NULL, NULL, 'DBA1', 'FGA_HANDLER');");
    run('SELECT * FROM emp;');
    expect(run('SELECT o, n, p FROM hlog;')).toMatch(/SYS\s+EMP\s+PH/);
    expect(run("SELECT pf_function FROM dba_audit_policies WHERE policy_name = 'PH';")).toMatch(/FGA_HANDLER/);
  });

  it('a disabled policy records nothing, an enabled one again (witness)', () => {
    const { run } = readerLab();
    run("EXEC DBMS_FGA.ADD_POLICY('SYS', 'EMP', 'PS');");
    run("EXEC DBMS_FGA.DISABLE_POLICY('SYS', 'EMP', 'PS');");
    run('SELECT * FROM emp;');
    expect(fga(run)).toContain('no rows selected');
    run("EXEC DBMS_FGA.ENABLE_POLICY('SYS', 'EMP', 'PS', TRUE);");
    run('SELECT * FROM emp;');
    expect(fga(run)).toMatch(/PS\s+SELECT/);
  });

  it('DBA_FGA_AUDIT_TRAIL carries the documented columns and the unified trail stays out of it in mixed mode', () => {
    const { run } = readerLab();
    run("EXEC DBMS_FGA.ADD_POLICY('SYS', 'EMP', 'PU');");
    run('SELECT * FROM emp;');
    run('SET PAGESIZE 1000');
    expect(run('SELECT session_id, db_user, userhost, object_schema, object_name, scn, statementid, entryid, dbid FROM dba_fga_audit_trail;'))
      .toMatch(/DBA1\s+\S+\s+SYS\s+EMP/);
    expect(run("SELECT audit_type, fga_policy_name FROM unified_audit_trail WHERE fga_policy_name = 'PU';")).toContain('no rows selected');
  });
});

const count = (run: (sql: string) => string, where: string): number =>
  Number(/\b(\d+)\b/.exec(run(`SELECT COUNT(*) FROM dba_audit_trail WHERE ${where};`).split('\n').slice(-3).join('\n'))?.[1] ?? NaN);

describe('DBMS_AUDIT_MGMT keeps its contract', () => {
  it('cleanup needs INIT_CLEANUP, once, never for the unified trail, interval 1 to 999', () => {
    const { run } = lab();
    expect(run('EXEC DBMS_AUDIT_MGMT.CLEAN_AUDIT_TRAIL(DBMS_AUDIT_MGMT.AUDIT_TRAIL_AUD_STD, FALSE);')).toContain('ORA-46258');
    expect(run('EXEC DBMS_AUDIT_MGMT.INIT_CLEANUP(DBMS_AUDIT_MGMT.AUDIT_TRAIL_UNIFIED, 12);')).toContain('ORA-46250');
    expect(run('EXEC DBMS_AUDIT_MGMT.INIT_CLEANUP(DBMS_AUDIT_MGMT.AUDIT_TRAIL_AUD_STD, 1000);')).toContain('ORA-46251');
    expect(run('EXEC DBMS_AUDIT_MGMT.INIT_CLEANUP(DBMS_AUDIT_MGMT.AUDIT_TRAIL_AUD_STD, 12);')).toContain('PL/SQL procedure successfully completed.');
    expect(run('EXEC DBMS_AUDIT_MGMT.INIT_CLEANUP(DBMS_AUDIT_MGMT.AUDIT_TRAIL_AUD_STD, 12);')).toContain('ORA-46263');
    expect(run('EXEC DBMS_AUDIT_MGMT.INIT_CLEANUP(DBMS_AUDIT_MGMT.AUDIT_TRAIL_DB_STD, 12);')).toContain('ORA-46265');
    expect(run('EXEC DBMS_AUDIT_MGMT.DEINIT_CLEANUP(DBMS_AUDIT_MGMT.AUDIT_TRAIL_FGA_STD);')).toContain('ORA-46258');
    expect(run('EXEC DBMS_AUDIT_MGMT.CLEAN_AUDIT_TRAIL(DBMS_AUDIT_MGMT.AUDIT_TRAIL_UNIFIED, FALSE);')).toContain('PL/SQL procedure successfully completed.');
  });

  it('the last archive timestamp decides what is deleted, FALSE deletes everything, events are logged', () => {
    const { run } = readerLab();
    run('AUDIT TABLE;');
    run('CREATE TABLE m1 (id NUMBER);');
    run('CREATE TABLE m2 (id NUMBER);');
    expect(count(run, "obj_name IN ('M1', 'M2')")).toBe(2);
    run('EXEC DBMS_AUDIT_MGMT.INIT_CLEANUP(DBMS_AUDIT_MGMT.AUDIT_TRAIL_AUD_STD, 12);');
    run("EXEC DBMS_AUDIT_MGMT.SET_LAST_ARCHIVE_TIMESTAMP(DBMS_AUDIT_MGMT.AUDIT_TRAIL_AUD_STD, SYSTIMESTAMP - INTERVAL '1' DAY);");
    run('EXEC DBMS_AUDIT_MGMT.CLEAN_AUDIT_TRAIL(DBMS_AUDIT_MGMT.AUDIT_TRAIL_AUD_STD);');
    expect(count(run, "obj_name IN ('M1', 'M2')")).toBe(2);
    run("EXEC DBMS_AUDIT_MGMT.SET_LAST_ARCHIVE_TIMESTAMP(DBMS_AUDIT_MGMT.AUDIT_TRAIL_AUD_STD, SYSTIMESTAMP + INTERVAL '1' DAY);");
    run('EXEC DBMS_AUDIT_MGMT.CLEAN_AUDIT_TRAIL(DBMS_AUDIT_MGMT.AUDIT_TRAIL_AUD_STD);');
    expect(count(run, "obj_name IN ('M1', 'M2')")).toBe(0);
    run('CREATE TABLE m3 (id NUMBER);');
    run('EXEC DBMS_AUDIT_MGMT.CLEAN_AUDIT_TRAIL(DBMS_AUDIT_MGMT.AUDIT_TRAIL_AUD_STD, FALSE);');
    expect(count(run, "obj_name = 'M3'")).toBe(0);
    const events = run('SELECT audit_trail, delete_count, was_forced FROM dba_audit_mgmt_clean_events ORDER BY cleanup_time;');
    expect(events).toMatch(/STANDARD AUDIT TRAIL\s+0\s+NO/);
    expect(events).toMatch(/STANDARD AUDIT TRAIL\s+[1-9]\d*\s+NO/);
    expect(events).toMatch(/STANDARD AUDIT TRAIL\s+[1-9]\d*\s+YES/);
    expect(run('SELECT audit_trail FROM dba_audit_mgmt_last_arch_ts;')).toMatch(/STANDARD AUDIT TRAIL/);
    run('EXEC DBMS_AUDIT_MGMT.CLEAR_LAST_ARCHIVE_TIMESTAMP(DBMS_AUDIT_MGMT.AUDIT_TRAIL_AUD_STD);');
    expect(run('SELECT audit_trail FROM dba_audit_mgmt_last_arch_ts;')).toContain('no rows selected');
  });

  it('properties are range checked, stored, shown and cleared; the interval cannot be cleared', () => {
    const { run } = lab();
    expect(run('EXEC DBMS_AUDIT_MGMT.SET_AUDIT_TRAIL_PROPERTY(DBMS_AUDIT_MGMT.AUDIT_TRAIL_AUD_STD, DBMS_AUDIT_MGMT.DB_DELETE_BATCH_SIZE, 50);')).toContain('ORA-46251');
    run('EXEC DBMS_AUDIT_MGMT.SET_AUDIT_TRAIL_PROPERTY(DBMS_AUDIT_MGMT.AUDIT_TRAIL_AUD_STD, DBMS_AUDIT_MGMT.DB_DELETE_BATCH_SIZE, 500);');
    expect(run("SELECT parameter_value FROM dba_audit_mgmt_config_params WHERE parameter_name = 'DB AUDIT CLEAN BATCH SIZE' AND audit_trail = 'STANDARD AUDIT TRAIL';")).toMatch(/\b500\b/);
    run('EXEC DBMS_AUDIT_MGMT.CLEAR_AUDIT_TRAIL_PROPERTY(DBMS_AUDIT_MGMT.AUDIT_TRAIL_AUD_STD, DBMS_AUDIT_MGMT.DB_DELETE_BATCH_SIZE, TRUE);');
    expect(run("SELECT parameter_value FROM dba_audit_mgmt_config_params WHERE parameter_name = 'DB AUDIT CLEAN BATCH SIZE' AND audit_trail = 'STANDARD AUDIT TRAIL';")).toMatch(/\b10000\b/);
    expect(run('EXEC DBMS_AUDIT_MGMT.CLEAR_AUDIT_TRAIL_PROPERTY(DBMS_AUDIT_MGMT.AUDIT_TRAIL_AUD_STD, DBMS_AUDIT_MGMT.CLEAN_UP_INTERVAL);')).toContain('ORA-46257');
  });

  it('a purge job is a scheduler job; overlapping, unknown and duplicate names are refused; RUN_JOB purges', () => {
    const { run } = lab();
    run('AUDIT TABLE;');
    run('CREATE TABLE pj1 (id NUMBER);');
    run('EXEC DBMS_AUDIT_MGMT.INIT_CLEANUP(DBMS_AUDIT_MGMT.AUDIT_TRAIL_AUD_STD, 12);');
    expect(run("EXEC DBMS_AUDIT_MGMT.CREATE_PURGE_JOB(DBMS_AUDIT_MGMT.AUDIT_TRAIL_AUD_STD, 24, 'PURGE1', FALSE);")).toContain('PL/SQL procedure successfully completed.');
    expect(run("EXEC DBMS_AUDIT_MGMT.CREATE_PURGE_JOB(DBMS_AUDIT_MGMT.AUDIT_TRAIL_AUD_STD, 24, 'PURGE1B', FALSE);")).toContain('ORA-46252');
    expect(run("EXEC DBMS_AUDIT_MGMT.CREATE_PURGE_JOB(DBMS_AUDIT_MGMT.AUDIT_TRAIL_OS, 24, 'PURGE1', FALSE);")).toContain('ORA-46254');
    expect(run("EXEC DBMS_AUDIT_MGMT.CREATE_PURGE_JOB(DBMS_AUDIT_MGMT.AUDIT_TRAIL_ALL, 24, 'PURGE2', FALSE);")).toContain('ORA-46252');
    expect(run("SELECT job_name, job_status, audit_trail, use_last_archive_timestamp FROM dba_audit_mgmt_cleanup_jobs;"))
      .toMatch(/PURGE1\s+ENABLED\s+STANDARD AUDIT TRAIL\s+NO/);
    expect(run("SELECT repeat_interval FROM dba_scheduler_jobs WHERE job_name = 'PURGE1';")).toMatch(/INTERVAL=24/);
    run("EXEC DBMS_SCHEDULER.RUN_JOB('PURGE1');");
    expect(count(run, "obj_name = 'PJ1'")).toBe(0);
    run("EXEC DBMS_AUDIT_MGMT.SET_PURGE_JOB_STATUS('PURGE1', DBMS_AUDIT_MGMT.PURGE_JOB_DISABLE);");
    expect(run('SELECT job_status FROM dba_audit_mgmt_cleanup_jobs;')).toMatch(/DISABLED/);
    expect(run("EXEC DBMS_AUDIT_MGMT.DROP_PURGE_JOB('NOSUCH');")).toContain('ORA-46255');
    run("EXEC DBMS_AUDIT_MGMT.DROP_PURGE_JOB('PURGE1');");
    expect(run('SELECT job_name FROM dba_audit_mgmt_cleanup_jobs;')).toContain('no rows selected');
  });

  it('the unified trail is cleaned with the same package', () => {
    const { run } = readerLab();
    run('CREATE AUDIT POLICY cl ACTIONS SELECT ON sys.emp;');
    run('AUDIT POLICY cl;');
    run('CONNECT dba1/dba1');
    run('SELECT * FROM emp;');
    expect(run("SELECT COUNT(*) FROM unified_audit_trail WHERE unified_audit_policies = 'CL';")).toMatch(/\b1\b/);
    run('EXEC DBMS_AUDIT_MGMT.CLEAN_AUDIT_TRAIL(DBMS_AUDIT_MGMT.AUDIT_TRAIL_UNIFIED, FALSE);');
    expect(run("SELECT COUNT(*) FROM unified_audit_trail WHERE unified_audit_policies = 'CL';")).toMatch(/\b0\b/);
  });
});

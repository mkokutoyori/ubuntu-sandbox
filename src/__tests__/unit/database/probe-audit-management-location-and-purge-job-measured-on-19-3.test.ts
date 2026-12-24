/**
 * DBMS_AUDIT_MGMT measured on Oracle 19.3 (container, 2026-12-24): the numeric constants, the fourteen rows of
 * DBA_AUDIT_MGMT_CONFIG_PARAMS, SET_AUDIT_TRAIL_LOCATION and its refusals, the purge job owned by AUDSYS; the settings
 * stay in an exported lab.
 *
 * Before the change SET_AUDIT_TRAIL_LOCATION answered success whatever it was given and changed nothing, the view had eight
 * rows, the job belonged to SYS, and the constants were numbered 1 to 8. The timestamp argument was
 * evaluated by a query that landed in the trail. All 6 cases fall (git stash on the sources).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { typed } from '../../support/sqlplusTyping';

let server: LinuxServer;
let shell: SqlPlusSubShell;
const open = (on: LinuxServer): void => {
  shell = SqlPlusSubShell.create(on, ['/', 'as', 'sysdba']).subShell;
  typed(shell, 'SET FEEDBACK OFF PAGESIZE 0 LINESIZE 150');
};
const sql = (text: string): string => typed(shell, text);
const lines = (query: string): string[] => sql(query).split('\n').map(line => line.trim()).filter(line => line !== '');
const move = (trail: string, tablespace: string): string => sql(`EXEC DBMS_AUDIT_MGMT.SET_AUDIT_TRAIL_LOCATION(${trail}, '${tablespace}')`);
const LOCATIONS = "SELECT audit_trail || '|' || parameter_value FROM dba_audit_mgmt_config_params WHERE parameter_name = 'DB AUDIT TABLESPACE';";
const UNIFIED = 'DBMS_AUDIT_MGMT.AUDIT_TRAIL_UNIFIED';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'srv', 100, 100);
  open(server);
  sql("CREATE TABLESPACE zaud DATAFILE '/u01/app/oracle/oradata/ORCL/zaud01.dbf' SIZE 20M;");
});

describe('DBMS_AUDIT_MGMT', () => {
  it('lists the configuration of every trail', () => {
    expect(lines("SELECT parameter_name || '|' || parameter_value || '|' || audit_trail FROM dba_audit_mgmt_config_params;")).toEqual([
      'DB AUDIT TABLESPACE|SYSAUX|STANDARD AUDIT TRAIL', 'DB AUDIT TABLESPACE|SYSAUX|FGA AUDIT TRAIL', 'DB AUDIT TABLESPACE|SYSAUX|UNIFIED AUDIT TRAIL',
      'AUDIT FILE MAX SIZE|10000|OS AUDIT TRAIL', 'AUDIT FILE MAX SIZE|10000|XML AUDIT TRAIL', 'AUDIT FILE MAX AGE|5|OS AUDIT TRAIL', 'AUDIT FILE MAX AGE|5|XML AUDIT TRAIL',
      'DB AUDIT CLEAN BATCH SIZE|10000|STANDARD AUDIT TRAIL', 'DB AUDIT CLEAN BATCH SIZE|10000|FGA AUDIT TRAIL',
      'OS FILE CLEAN BATCH SIZE|1000|OS AUDIT TRAIL', 'OS FILE CLEAN BATCH SIZE|1000|XML AUDIT TRAIL',
      'AUDIT WRITE MODE|QUEUED WRITE MODE|UNIFIED AUDIT TRAIL', 'AUDIT FILE MAX SIZE|10000|UNIFIED AUDIT TRAIL', 'AUDIT FILE MAX AGE|5|UNIFIED AUDIT TRAIL',
    ]);
  });

  it('moves a trail by name or by number', () => {
    move(UNIFIED, 'zaud');
    move('3', 'ZAUD');
    expect(lines(LOCATIONS)).toEqual(['STANDARD AUDIT TRAIL|ZAUD', 'FGA AUDIT TRAIL|ZAUD', 'UNIFIED AUDIT TRAIL|ZAUD']);
    move('51', 'SYSAUX');
    expect(lines(LOCATIONS)[2]).toBe('UNIFIED AUDIT TRAIL|SYSAUX');
  });

  it('refuses a place that cannot hold a trail', () => {
    expect(move(UNIFIED, 'NIMPORTE')).toContain("ORA-46262: Audit table(s) cannot be moved to 'NIMPORTE' tablespace");
    expect(move(UNIFIED, 'TEMP')).toContain('ORA-46390: incorrect tablespace type used');
    expect(move(UNIFIED, '')).toContain("ORA-46250: Invalid value for argument 'AUDIT_TRAIL_LOCATION_VALUE'");
    expect(move('DBMS_AUDIT_MGMT.AUDIT_TRAIL_OS', 'SYSAUX')).toContain('ORA-38430: Operation "" not supported in the current release.');
    expect(lines(LOCATIONS)[2]).toBe('UNIFIED AUDIT TRAIL|SYSAUX');
  });

  it('gives the purge job to AUDSYS, and the job purges what is archived', () => {
    sql('CREATE USER zk IDENTIFIED BY zk;');
    expect(lines("SELECT action_name FROM unified_audit_trail WHERE object_name = 'ZK';")).toEqual(['CREATE USER']);
    sql(`EXEC DBMS_AUDIT_MGMT.SET_LAST_ARCHIVE_TIMESTAMP(${UNIFIED}, SYSTIMESTAMP + INTERVAL '1' MINUTE)`);
    sql(`EXEC DBMS_AUDIT_MGMT.CREATE_PURGE_JOB(${UNIFIED}, 24, 'MENAGE', TRUE)`);
    expect(lines("SELECT owner || '|' || job_type || '|' || comments || '|' || job_action FROM dba_scheduler_jobs WHERE job_name = 'MENAGE';"))
      .toEqual(["AUDSYS|PLSQL_BLOCK|Audit clean job = 'MENAGE'|BEGIN AUDSYS.DBMS_AUDIT_MGMT.CLEAN_AUDIT_TRAIL(51, TRUE, 1);  END;"]);
    sql("EXEC DBMS_SCHEDULER.RUN_JOB('AUDSYS.MENAGE')");
    expect(lines("SELECT action_name FROM unified_audit_trail WHERE object_name = 'ZK';")).toEqual([]);
  });

  it('does not record the queries it runs for itself', () => {
    sql('CREATE AUDIT POLICY zp ACTIONS SELECT;');
    sql('AUDIT POLICY zp;');
    sql('CONNECT / AS SYSDBA');
    sql('SELECT 1 FROM dual;');
    sql(`EXEC DBMS_AUDIT_MGMT.SET_LAST_ARCHIVE_TIMESTAMP(${UNIFIED}, SYSTIMESTAMP - INTERVAL '90' DAY)`);
    expect(lines("SELECT sql_text FROM unified_audit_trail WHERE object_name = 'DUAL';")).toEqual(['SELECT 1 FROM dual']);
  });

  it('keeps its settings in an exported lab', async () => {
    move(UNIFIED, 'ZAUD');
    sql(`EXEC DBMS_AUDIT_MGMT.CREATE_PURGE_JOB(${UNIFIED}, 24, 'MENAGE', TRUE)`);
    const exported = exportTopology('lab', new Map([[server.getId(), server]]), []);
    resetAllOracleInstances();
    const { deviceInstances } = await importTopology(JSON.parse(JSON.stringify(exported)));
    open([...deviceInstances.values()][0] as LinuxServer);
    expect(lines(LOCATIONS)[2]).toBe('UNIFIED AUDIT TRAIL|ZAUD');
    expect(lines('SELECT job_name FROM dba_audit_mgmt_cleanup_jobs;')).toEqual(['MENAGE']);
    expect(sql("EXEC DBMS_AUDIT_MGMT.DROP_PURGE_JOB('MENAGE')")).not.toContain('ORA-');
    expect(lines("SELECT job_name FROM dba_scheduler_jobs WHERE job_name = 'MENAGE';")).toEqual([]);
  });
});

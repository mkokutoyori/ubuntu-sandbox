/**
 * DBMS_SCHEDULER programs and schedules and the SQL*Plus slash, measured on Oracle Database Free 23.26.4 (docker) with one script run on both sides: a PL/SQL block ended by "/" ran
 * TWICE (the simulator ran it at its closing END; and the "/" re-ran the buffer: two rows inserted, "Procedure created." printed twice), CREATE_PROGRAM / CREATE_SCHEDULE /
 * DROP_PROGRAM / DROP_SCHEDULE did not exist (DBA_SCHEDULER_PROGRAMS and DBA_SCHEDULER_SCHEDULES were permanently empty and a job created with program_name/schedule_name lost both),
 * DROP_JOB of an unknown job was silent where Oracle says ORA-27475, and RUN_JOB with use_current_session raised nothing when the job failed (Oracle raises the job's error).
 * Discrimination (git stash of the tracked sources, 8 cases): 7 fall before the fix; the witness is a slash after a plain SQL statement, which re-runs it as SQL*Plus does.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nSET PAGESIZE 1000\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const count = async (query: string) => Number(/\d+/.exec((await sql(query)).replace(/-+/g, ''))![0]);
const lab = () => sql('CREATE USER zzs IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;', 'CREATE TABLE zzs.log (n NUMBER);', 'CREATE OR REPLACE PROCEDURE zzs.p1 AS BEGIN INSERT INTO zzs.log VALUES (1); COMMIT; END;', '/');

describe('the slash after a PL/SQL block', () => {
  it('runs an anonymous block once', async () => {
    await sql('CREATE TABLE system.c (n NUMBER);', 'BEGIN INSERT INTO system.c VALUES (1); END;', '/');
    expect(await count('SELECT COUNT(*) FROM system.c;')).toBe(1);
  });

  it('creates a unit once', async () => {
    const output = await sql('CREATE OR REPLACE PROCEDURE system.p AS BEGIN NULL; END;', '/');
    expect(output.match(/Procedure created\./g)?.length).toBe(1);
  });

  it('a multi-line block runs once on the slash', async () => {
    await sql('CREATE TABLE system.c (n NUMBER);', 'BEGIN', '  INSERT INTO system.c VALUES (1);', 'END;', '/');
    expect(await count('SELECT COUNT(*) FROM system.c;')).toBe(1);
  });

  it('a slash that follows another statement still re-runs it, as SQL*Plus does', async () => {
    await sql('CREATE TABLE system.c (n NUMBER);', 'INSERT INTO system.c VALUES (1)', '/', '/');
    expect(await count('SELECT COUNT(*) FROM system.c;')).toBe(2);
  });
});

describe('programs and schedules', () => {
  it('CREATE_PROGRAM and CREATE_SCHEDULE are listed with their attributes', async () => {
    await lab();
    await sql("BEGIN DBMS_SCHEDULER.CREATE_PROGRAM(program_name => 'zzs.prg1', program_type => 'STORED_PROCEDURE', program_action => 'zzs.p1', enabled => TRUE, comments => 'prg'); END;", '/');
    await sql("BEGIN DBMS_SCHEDULER.CREATE_SCHEDULE(schedule_name => 'zzs.sch1', repeat_interval => 'FREQ=MINUTELY;INTERVAL=5', comments => 'sch'); END;", '/');
    expect(flat(await sql("SELECT program_name, program_type, program_action, enabled, comments FROM dba_scheduler_programs WHERE owner = 'ZZS';"))).toMatch(/PRG1 STORED_PROCEDURE zzs\.p1 TRUE prg/);
    expect(flat(await sql("SELECT schedule_name, schedule_type, repeat_interval, comments FROM dba_scheduler_schedules WHERE owner = 'ZZS';"))).toMatch(/SCH1 CALENDAR FREQ=MINUTELY;INTERVAL=5 sch/);
  });

  it('a job built on them lists them, shows no type, action or interval of its own, and runs the program action', async () => {
    await lab();
    await sql("BEGIN DBMS_SCHEDULER.CREATE_PROGRAM(program_name => 'zzs.prg1', program_type => 'STORED_PROCEDURE', program_action => 'zzs.p1', enabled => TRUE); END;", '/');
    await sql("BEGIN DBMS_SCHEDULER.CREATE_SCHEDULE(schedule_name => 'zzs.sch1', repeat_interval => 'FREQ=DAILY'); END;", '/');
    await sql("BEGIN DBMS_SCHEDULER.CREATE_JOB(job_name => 'zzs.j2', program_name => 'zzs.prg1', schedule_name => 'zzs.sch1', enabled => FALSE); END;", '/');
    expect(flat(await sql("SELECT program_name, schedule_name, schedule_type FROM dba_scheduler_jobs WHERE owner = 'ZZS';"))).toMatch(/PRG1 SCH1 NAMED/);
    expect(flat(await sql("SELECT NVL(job_type, 'none'), NVL(repeat_interval, 'none') FROM dba_scheduler_jobs WHERE owner = 'ZZS';"))).toMatch(/none none/);
    await sql("BEGIN DBMS_SCHEDULER.RUN_JOB('zzs.j2', use_current_session => TRUE); END;", '/');
    expect(await count('SELECT COUNT(*) FROM zzs.log;')).toBe(1);
  });

  it('duplicates, dependents and unknown names raise ORA-27477, ORA-27479 and ORA-27476', async () => {
    await lab();
    await sql("BEGIN DBMS_SCHEDULER.CREATE_PROGRAM(program_name => 'zzs.prg1', program_type => 'PLSQL_BLOCK', program_action => 'BEGIN NULL; END;', enabled => TRUE); END;", '/');
    expect(await sql("BEGIN DBMS_SCHEDULER.CREATE_PROGRAM(program_name => 'zzs.prg1', program_type => 'PLSQL_BLOCK', program_action => 'BEGIN NULL; END;', enabled => TRUE); END;", '/')).toMatch(/ORA-27477: "ZZS"\."PRG1" already exists/);
    await sql("BEGIN DBMS_SCHEDULER.CREATE_JOB(job_name => 'zzs.j2', program_name => 'zzs.prg1', enabled => FALSE); END;", '/');
    expect(await sql("BEGIN DBMS_SCHEDULER.DROP_PROGRAM('zzs.prg1'); END;", '/')).toMatch(/ORA-27479: Cannot drop "ZZS"\."PRG1" because other objects depend on it/);
    expect(await sql("BEGIN DBMS_SCHEDULER.DROP_PROGRAM('zzs.prg1', force => TRUE); END;", '/')).not.toMatch(/ORA-/);
    expect(await sql("BEGIN DBMS_SCHEDULER.DROP_SCHEDULE('zzs.nosuch'); END;", '/')).toMatch(/ORA-27476: "ZZS"\."NOSUCH" does not exist/);
    expect(await sql("BEGIN DBMS_SCHEDULER.DROP_JOB('zzs.nosuch'); END;", '/')).toMatch(/ORA-27475: unknown job "ZZS"\."NOSUCH"/);
  });
});

describe('RUN_JOB', () => {
  it('raises the error of a failing job in the current session and logs the run once', async () => {
    await lab();
    await sql("BEGIN DBMS_SCHEDULER.CREATE_JOB(job_name => 'zzs.jbad', job_type => 'PLSQL_BLOCK', job_action => 'begin raise_application_error(-20001, ''boom''); end;', enabled => FALSE); END;", '/');
    expect(await sql("BEGIN DBMS_SCHEDULER.RUN_JOB('zzs.jbad', use_current_session => TRUE); END;", '/')).toMatch(/ORA-20001: boom/);
    expect(await count("SELECT COUNT(*) FROM dba_scheduler_job_run_details WHERE owner = 'ZZS' AND job_name = 'JBAD';")).toBe(1);
  });
});

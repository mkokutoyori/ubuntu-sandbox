/**
 * Who a PL/SQL unit is, measured on ora19x (19.9.1; captures kept beside the measurement scripts):
 * - in a procedure of SYS called by ZZC, USER and UID are the session's (ZZC), SYS_CONTEXT CURRENT_USER is the owner (SYS);
 * - a DML trigger of ZZC fired by another user runs with ZZC's rights and schema: its unqualified INSERT finds ZZC's table;
 * - after ALTER SESSION SET CURRENT_SCHEMA, USER and UID do not move, in PL/SQL as in SQL;
 * - in a DBMS_SCHEDULER job of ZZC, USER is SYS and CURRENT_USER and CURRENT_SCHEMA are ZZC.
 *
 * The job is created with a q'[...]' literal, which the built-in packages used to receive with its delimiters.
 *
 * Discriminated with `git stash push -- src/database`: the 4 measured cases fail. The WITNESS (outside any unit, USER, UID
 * and CURRENT_USER are the connected user) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const WHO = "user || '|' || uid || '|' || sys_context('userenv','session_user') || '|' || sys_context('userenv','current_user') || '|' || sys_context('userenv','current_schema')";

let server: LinuxServer;
let zzcId: string;
let otherId: string;

async function sqlplus(lines: string[]): Promise<string[]> {
  const body = ['SET LINESIZE 300 PAGESIZE 0 FEEDBACK OFF HEADING OFF', ...lines, 'EXIT'].join('\n');
  const out = String(await server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${body}\nEOF`));
  return out.split('\n').map((line) => line.trim()).filter((line) => line !== '');
}

beforeEach(async () => {
  resetCounters();
  MACAddress.resetCounter();
  resetDeviceCounters();
  Logger.reset();
  EquipmentRegistry.resetInstance();
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  await sqlplus([
    'CREATE USER zzc IDENTIFIED BY zzc;',
    'GRANT CREATE SESSION, CREATE TABLE, CREATE PROCEDURE, CREATE TRIGGER, CREATE JOB, UNLIMITED TABLESPACE TO zzc;',
    'CREATE USER other IDENTIFIED BY other;',
    'GRANT CREATE SESSION TO other;',
    'CREATE TABLE zzc.seen (who VARCHAR2(200));',
  ]);
  [zzcId, otherId] = await sqlplus(["SELECT user_id FROM dba_users WHERE username = 'ZZC';", "SELECT user_id FROM dba_users WHERE username = 'OTHER';"]);
});

describe('the user a PL/SQL unit sees, as 19c answers', () => {
  it('a procedure with its owner rights keeps USER and UID of the session and shows its owner as CURRENT_USER', async () => {
    expect(await sqlplus([
      `CREATE PROCEDURE sys.whoami AS v VARCHAR2(200); BEGIN DBMS_OUTPUT.PUT_LINE(${WHO}); SELECT ${WHO} INTO v FROM dual; DBMS_OUTPUT.PUT_LINE(v); END;`, '/',
      'GRANT EXECUTE ON sys.whoami TO zzc;',
      'CONNECT zzc/zzc',
      'SET SERVEROUTPUT ON',
      'EXEC sys.whoami',
    ])).toEqual([`ZZC|${zzcId}|ZZC|SYS|SYS`, `ZZC|${zzcId}|ZZC|SYS|SYS`]);
  });

  it('a DML trigger runs with the rights and in the schema of its owner', async () => {
    expect(await sqlplus([
      'CONNECT zzc/zzc',
      'CREATE TABLE items (n NUMBER);',
      `CREATE TRIGGER items_seen AFTER INSERT ON items FOR EACH ROW BEGIN INSERT INTO seen VALUES (${WHO}); END;`, '/',
      'GRANT INSERT ON items TO other;',
      'CONNECT other/other',
      'INSERT INTO zzc.items VALUES (1);',
      'COMMIT;',
      'CONNECT / AS SYSDBA',
      'SELECT who FROM zzc.seen;',
    ])).toEqual([`OTHER|${otherId}|OTHER|ZZC|ZZC`]);
  });

  it('CURRENT_SCHEMA does not move USER or UID in a PL/SQL block', async () => {
    expect(await sqlplus([
      'CONNECT other/other',
      'SET SERVEROUTPUT ON',
      'ALTER SESSION SET CURRENT_SCHEMA = zzc;',
      "BEGIN DBMS_OUTPUT.PUT_LINE(user || '|' || uid); END;", '/',
    ])).toEqual([`OTHER|${otherId}`]);
  });

  it('a scheduler job is a SYS session acting for the owner of the job', async () => {
    expect(await sqlplus([
      `BEGIN DBMS_SCHEDULER.CREATE_JOB(job_name => 'ZZC.WHO_JOB', job_type => 'PLSQL_BLOCK', job_action => q'[BEGIN INSERT INTO seen VALUES (${WHO}); COMMIT; END;]'); END;`, '/',
      "BEGIN DBMS_SCHEDULER.RUN_JOB('ZZC.WHO_JOB'); END;", '/',
      'SELECT who FROM zzc.seen;',
    ])).toEqual(['SYS|0|SYS|ZZC|ZZC']);
  });

  it('WITNESS — outside any unit the connected user answers every question', async () => {
    expect(await sqlplus(['CONNECT zzc/zzc', `SELECT ${WHO} FROM dual;`])).toEqual([`ZZC|${zzcId}|ZZC|ZZC|ZZC`]);
  });
});

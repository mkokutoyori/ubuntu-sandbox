/**
 * System triggers (AFTER LOGON, BEFORE LOGOFF, DDL, SERVERERROR, STARTUP, SHUTDOWN), measured on ora19x (19.9.1; captures
 * kept beside the measurement scripts):
 * - the body runs with the rights of its owner, USER stays the connected user, the ora_* attribute functions answer;
 * - a failing LOGON trigger refuses the connection (ORA-04088, ORA-00604 and the cause), its own work is undone, the stack
 *   goes to the alert log; a user with ADMINISTER DATABASE TRIGGER is admitted; a failing LOGOFF trigger prints its stack
 *   and '(with complications)', the transaction of the user is committed;
 * - a BEFORE DDL trigger that fails refuses the DDL, an AFTER one undoes it; a DDL that failed fires nothing;
 * - SERVERERROR fires for the error that reached the client, not for 1403 nor for a handled error;
 * - the dictionary gives AFTER EVENT, the events in catalogue order and the text as written; RENAME is ORA-25020;
 * - an exported topology carries them (not a measurement: the file must give back the database it was written from).
 *
 * The simulator recorded a firing and wrote an invented alert line, never running a body, and ALTER or DROP TRIGGER did
 * not find a system trigger.
 *
 * Discriminated with `git stash push -- src/database`: 15 of the 17 cases fail. The WITNESS and the
 * ADMINISTER DATABASE TRIGGER case (no trigger ran, so nobody was refused) pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { getOracleDatabase, resetAllOracleInstances } from '@/terminal/commands/database';

const EVENT = "ora_sysevent||'|'||ora_login_user||'|'||ora_dict_obj_type||'|'||ora_dict_obj_owner||'.'||ora_dict_obj_name";
const WITH_COMPLICATIONS = 'Version 19.3.0.0.0 (with complications)';

let server: LinuxServer;

async function client(connect: string, statements: readonly string[], options = '-s'): Promise<string> {
  const body = statements.join('\n').replaceAll('$', '\\$');
  return String(await server.executeCommand(`su - oracle -c "sqlplus ${options} ${connect} <<'EOF'\n${body}\nEOF"`));
}

const written = (text: string): string[] => text.split('\n').map((line) => line.trim()).filter((line) => line !== '');

async function dba(statements: readonly string[]): Promise<string[]> {
  return written(await client('/ as sysdba', ['SET PAGESIZE 0 FEEDBACK OFF LINESIZE 300', ...statements]));
}

async function zzc(statements: readonly string[], options = '-s'): Promise<string[]> {
  return written(await client('zzc/zzc', ['SET PAGESIZE 0 FEEDBACK OFF LINESIZE 300', ...statements], options));
}

const seen = (): Promise<string[]> => dba(['SELECT line FROM sys.zz_seen ORDER BY n;']);

const failing = (label: string, code: number, text: string): string[] => [
  `ORA-04088: error during execution of trigger '${label}'`,
  'ORA-00604: error occurred at recursive SQL level 1',
  `ORA-${code}: ${text}`,
  'ORA-06512: at line 1',
];

const recorder = (name: string, clause: string): string[] => [
  `CREATE TRIGGER ${name} ${clause} BEGIN INSERT INTO sys.zz_seen VALUES (sys.zz_order.NEXTVAL, ${EVENT}); END;`, '/',
];

beforeEach(async () => {
  resetCounters();
  MACAddress.resetCounter();
  resetDeviceCounters();
  Logger.reset();
  EquipmentRegistry.resetInstance();
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  getOracleDatabase(server.id);
  await dba([
    'CREATE USER zzc IDENTIFIED BY zzc;',
    'GRANT CREATE SESSION, CREATE TABLE, CREATE VIEW, CREATE PROCEDURE, CREATE TRIGGER, UNLIMITED TABLESPACE TO zzc;',
    'CREATE SEQUENCE sys.zz_order NOCACHE;',
    'CREATE TABLE sys.zz_seen (n NUMBER, line VARCHAR2(400));',
  ]);
});

describe('LOGON and LOGOFF triggers', () => {
  it('run their body with the rights of their owner while USER stays the connected user', async () => {
    const who = "ora_sysevent||'|'||user||'|'||SYS_CONTEXT('USERENV','SESSION_USER')||'|'||SYS_CONTEXT('USERENV','CURRENT_USER')||'|'||SYS_CONTEXT('USERENV','CURRENT_SCHEMA')";
    await dba([
      `CREATE TRIGGER zz_on AFTER LOGON ON DATABASE WHEN (ora_login_user = 'ZZC') BEGIN INSERT INTO zz_seen VALUES (zz_order.NEXTVAL, ${who}); COMMIT; END;`, '/',
      `CREATE TRIGGER zz_off BEFORE LOGOFF ON DATABASE WHEN (ora_login_user = 'ZZC') BEGIN INSERT INTO zz_seen VALUES (zz_order.NEXTVAL, ${who}); END;`, '/',
    ]);
    expect(await zzc(['SELECT 1 FROM dual;'])).toEqual(['1']);
    expect(await seen()).toEqual(['LOGON|ZZC|ZZC|SYS|SYS', 'LOGOFF|ZZC|ZZC|SYS|SYS']);
  });

  it('a LOGON trigger that fails refuses the connection, undoes its work and writes the alert log', async () => {
    await dba([
      `CREATE TRIGGER zz_on AFTER LOGON ON DATABASE WHEN (ora_login_user = 'ZZC') BEGIN INSERT INTO zz_seen VALUES (1, 'lost'); raise_application_error(-20001, 'no logon today'); END;`, '/',
    ]);
    const stack = failing('SYS.ZZ_ON', 20001, 'no logon today');
    expect(await zzc(['SELECT 1 FROM dual;'], '-s -L')).toEqual(['ERROR:', ...stack, 'SP2-0751: Unable to connect to Oracle.  Exiting SQL*Plus']);
    expect(await seen()).toEqual([]);
    expect(await dba(["SELECT COUNT(*) FROM v$session WHERE username = 'ZZC';"])).toEqual(['0']);
    const alert = getOracleDatabase(server.id).instance.getAlertLog().join('\n');
    expect(alert).toMatch(new RegExp(`Errors in file /\\S+/trace/ORCL_ora_\\d+\\.trc:\n${stack.join('\n')}`));
    expect(alert).not.toContain('fired on');
  });

  it('a user holding ADMINISTER DATABASE TRIGGER passes a failing LOGON trigger', async () => {
    await dba([
      `CREATE TRIGGER zz_on AFTER LOGON ON DATABASE WHEN (ora_login_user = 'ZZC') BEGIN raise_application_error(-20001, 'no logon today'); END;`, '/',
      'GRANT ADMINISTER DATABASE TRIGGER TO zzc;',
    ]);
    expect(await zzc(['SELECT 1 FROM dual;'])).toEqual(['1']);
  });

  it('an invalid LOGON trigger refuses the connection with ORA-04098', async () => {
    const created = await client('/ as sysdba', ['CREATE TRIGGER zz_on AFTER LOGON ON DATABASE', 'BEGIN', '  bogus_call;', 'END;', '/']);
    expect(written(created)).toEqual(['Warning: Trigger created with compilation errors.']);
    expect(await zzc([], '-s -L')).toEqual(['ERROR:', "ORA-04098: trigger 'SYS.ZZ_ON' is invalid and failed re-validation", 'SP2-0751: Unable to connect to Oracle.  Exiting SQL*Plus']);
    expect(await dba(["SELECT status FROM dba_objects WHERE object_name = 'ZZ_ON';"])).toEqual(['INVALID']);
  });

  it('a LOGOFF trigger that fails is reported at exit, the transaction of the user is kept', async () => {
    await dba([`CREATE TRIGGER zz_off BEFORE LOGOFF ON DATABASE WHEN (ora_login_user = 'ZZC') BEGIN INSERT INTO zz_seen VALUES (1, 'lost'); raise_application_error(-20002, 'no logoff today'); END;`, '/']);
    const text = await client('zzc/zzc', ['CREATE TABLE kept (n NUMBER);', 'INSERT INTO kept VALUES (1);', 'EXIT'], '');
    expect(text.slice(text.indexOf('SQL> ERROR:'))).toBe([
      'SQL> ERROR:', ...failing('SYS.ZZ_OFF', 20002, 'no logoff today'), '', '',
      'Disconnected from Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production', WITH_COMPLICATIONS,
    ].join('\n'));
    expect(await seen()).toEqual([]);
    expect(await dba(['SELECT COUNT(*) FROM zzc.kept;'])).toEqual(['1']);
  });
});

describe('DDL triggers', () => {
  it('name the event, its user and its object, and stay silent for a DDL that failed', async () => {
    await dba(recorder('zz_ddl', "AFTER CREATE OR ALTER OR DROP ON DATABASE WHEN (ora_login_user = 'ZZC')"));
    await zzc([
      'CREATE TABLE zz_a (n NUMBER);', 'ALTER TABLE zz_a ADD (m NUMBER);', 'CREATE VIEW zz_v AS SELECT n FROM zz_a;', 'TRUNCATE TABLE zz_a;',
      'CREATE TABLE zz_a (n NUMBER);', 'CREATE PROCEDURE zz_p AS BEGIN NULL; END;', '/', 'DROP PROCEDURE zz_p;', 'DROP VIEW zz_v;', 'DROP TABLE zz_a PURGE;',
    ]);
    expect(await seen()).toEqual([
      'CREATE|ZZC|TABLE|ZZC.ZZ_A', 'ALTER|ZZC|TABLE|ZZC.ZZ_A', 'CREATE|ZZC|VIEW|ZZC.ZZ_V', 'CREATE|ZZC|PROCEDURE|ZZC.ZZ_P',
      'DROP|ZZC|PROCEDURE|ZZC.ZZ_P', 'DROP|ZZC|VIEW|ZZC.ZZ_V', 'DROP|ZZC|TABLE|ZZC.ZZ_A',
    ]);
  });

  it('describe the objects outside a schema, the grants and the audits', async () => {
    await dba(recorder('zz_ddl', 'AFTER DDL ON DATABASE'));
    await dba([
      'CREATE USER zzx IDENTIFIED BY zzx;', 'CREATE ROLE zzrole;', 'GRANT CREATE SESSION TO zzx;', 'GRANT zzrole TO zzx;', 'REVOKE zzrole FROM zzx;', 'DROP ROLE zzrole;',
      'GRANT SELECT ON sys.zz_seen TO zzx;', 'CREATE PUBLIC SYNONYM zzsyn FOR sys.zz_seen;', 'DROP PUBLIC SYNONYM zzsyn;', 'CREATE SEQUENCE zzx.zzseq;',
      'DROP USER zzx CASCADE;', 'AUDIT CREATE SESSION;', 'NOAUDIT CREATE SESSION;', 'ALTER SYSTEM SET open_cursors = 301;',
    ]);
    expect(await seen()).toEqual([
      'CREATE|SYS|USER|.ZZX', 'CREATE|SYS|ROLE|.ZZROLE', 'GRANT|SYS|SYSTEM PRIVILEGE|.', 'GRANT|SYS|ROLE PRIVILEGE|.', 'REVOKE|SYS|ROLE PRIVILEGE|.', 'DROP|SYS|ROLE|.ZZROLE',
      'GRANT|SYS|OBJECT PRIVILEGE|SYS.ZZ_SEEN', 'CREATE|SYS|SYNONYM|PUBLIC.ZZSYN', 'DROP|SYS|SYNONYM|PUBLIC.ZZSYN', 'CREATE|SYS|SEQUENCE|ZZX.ZZSEQ',
      'DROP|SYS|SEQUENCE|ZZX.ZZSEQ', 'DROP|SYS|USER|.ZZX', 'AUDIT|SYS||.', 'NOAUDIT|SYS||.',
    ]);
  });

  it('a BEFORE trigger that fails refuses the DDL, an AFTER trigger that fails undoes it', async () => {
    await zzc(['CREATE TABLE zz_b (n NUMBER);', 'INSERT INTO zz_b VALUES (7);', 'COMMIT;']);
    const drop = async (timing: string, code: number, text: string): Promise<string[]> => {
      await dba([`CREATE OR REPLACE TRIGGER zz_bef ${timing} DROP ON DATABASE WHEN (ora_login_user = 'ZZC') BEGIN raise_application_error(-${code}, '${text}'); END;`, '/']);
      return (await client('zzc/zzc', ['DROP TABLE zz_b PURGE;', 'SELECT n FROM zz_b;'])).split('\n').filter((line) => line.trim() !== '');
    };
    expect((await drop('BEFORE', 20010, 'no drop of ZZ_B')).slice(0, 7)).toEqual([
      'DROP TABLE zz_b PURGE', '*', 'ERROR at line 1:', ...failing('SYS.ZZ_BEF', 20010, 'no drop of ZZ_B'),
    ]);
    const after = await drop('AFTER', 20011, 'after drop');
    expect(after.slice(0, 7)).toEqual(['DROP TABLE zz_b PURGE', '           *', 'ERROR at line 1:', ...failing('SYS.ZZ_BEF', 20011, 'after drop')]);
    expect(after.at(-1)?.trim()).toBe('7');
    expect(await zzc(['CREATE TABLE zz_later (n NUMBER);', "SELECT table_name FROM user_tables ORDER BY 1;"])).toEqual(['ZZ_B', 'ZZ_LATER']);
  });

  it('a schema trigger answers for its schema only, and an invalid one blocks the DDL but not its own removal', async () => {
    await zzc(['CREATE TRIGGER zz_md AFTER DDL ON SCHEMA BEGIN bogus_call; END;', '/']);
    await dba(['CREATE TABLE elsewhere (n NUMBER);']);
    expect(await zzc(['CREATE TABLE zz_blocked (n NUMBER);', 'DROP TRIGGER zz_md;', 'CREATE TABLE zz_blocked (n NUMBER);', 'SELECT table_name FROM user_tables;'])).toEqual([
      'CREATE TABLE zz_blocked (n NUMBER)', '*', 'ERROR at line 1:', "ORA-04098: trigger 'ZZC.ZZ_MD' is invalid and failed re-validation", 'ZZ_BLOCKED',
    ]);
  });
});

describe('SERVERERROR, STARTUP and SHUTDOWN triggers', () => {
  it('SERVERERROR sees the error that reached the client, not a handled one nor a missing row', async () => {
    await dba([
      `CREATE TRIGGER zz_err AFTER SERVERERROR ON DATABASE BEGIN INSERT INTO zz_seen VALUES (zz_order.NEXTVAL, ora_server_error(1)||'|'||ora_server_error_depth); END;`, '/',
    ]);
    await zzc([
      'SELECT * FROM nope;', 'SELECT 1/0 FROM dual;', "BEGIN raise_application_error(-20005, 'custom'); END;", '/', 'BEGIN RAISE no_data_found; END;', '/',
      'BEGIN RAISE no_data_found; EXCEPTION WHEN OTHERS THEN NULL; END;', '/', 'INSERT INTO zz_nothere VALUES (1);',
    ]);
    expect(await seen()).toEqual(['942|1', '1476|1', '20005|2', '942|1']);
  });

  it('a SERVERERROR trigger that fails puts its own stack before the error', async () => {
    await dba([`CREATE TRIGGER zz_err AFTER SERVERERROR ON DATABASE BEGIN raise_application_error(-20012, 'in servererror'); END;`, '/']);
    expect((await client('zzc/zzc', ['SELECT * FROM nope;'])).split('\n').filter((line) => line.trim() !== '')).toEqual([
      'SELECT * FROM nope', '              *', 'ERROR at line 1:', ...failing('SYS.ZZ_ERR', 20012, 'in servererror'), 'ORA-00942: table or view does not exist',
    ]);
  });

  it('SHUTDOWN IMMEDIATE and STARTUP fire as SYS, a failure only reaches the alert log', async () => {
    await dba([...recorder('zz_down', 'BEFORE SHUTDOWN ON DATABASE'), ...recorder('zz_up', 'AFTER STARTUP ON DATABASE')]);
    await dba(['SHUTDOWN IMMEDIATE', 'STARTUP']);
    expect(await seen()).toEqual(['SHUTDOWN|SYS||.', 'STARTUP|SYS||.']);
    await dba([
      `CREATE OR REPLACE TRIGGER zz_down BEFORE SHUTDOWN ON DATABASE BEGIN raise_application_error(-20021, 'shutdown refused'); END;`, '/',
      'TRUNCATE TABLE zz_seen;', 'SHUTDOWN IMMEDIATE', 'STARTUP',
    ]);
    expect(await seen()).toEqual(['STARTUP|SYS||.']);
    expect(getOracleDatabase(server.id).instance.getAlertLog().join('\n')).toContain(failing('SYS.ZZ_DOWN', 20021, 'shutdown refused').join('\n'));
  });
});

describe('the dictionary and the commands of system triggers', () => {
  it('DBA_TRIGGERS and USER_SOURCE describe the trigger as it was written', async () => {
    await zzc(['create or replace trigger zz_mix after logon or create on schema begin null; end;', '/']);
    await dba(['CREATE TRIGGER zz_d AFTER SERVERERROR ON DATABASE WHEN (ora_login_user = \'ZZC\') BEGIN NULL; END;', '/']);
    expect(await dba([
      `SELECT trigger_name||'|'||trigger_type||'|'||triggering_event||'|'||base_object_type||'|'||table_owner||'|'||table_name||'|'||status||'|'||when_clause||'|'||description FROM dba_triggers WHERE trigger_name IN ('ZZ_MIX', 'ZZ_D') ORDER BY 1;`,
      "SELECT text FROM dba_source WHERE name = 'ZZ_MIX';",
    ])).toEqual([
      expect.stringMatching(/^ZZ_D\|AFTER EVENT\|ERROR \|DATABASE *\|SYS\|\|ENABLED\|ora_login_user = 'ZZC'\|zz_d AFTER SERVERERROR ON DATABASE$/),
      expect.stringMatching(/^ZZ_MIX\|AFTER EVENT\|LOGON OR CREATE \|SCHEMA *\|ZZC\|\|ENABLED\|\|zz_mix after logon or create on schema$/),
      'trigger zz_mix after logon or create on schema begin null; end;',
    ]);
  });

  it('ALTER TRIGGER disables it, its renaming is refused, DROP TRIGGER removes it', async () => {
    await dba(recorder('zz_ddl', 'AFTER CREATE ON DATABASE'));
    expect(await dba([
      'ALTER TRIGGER zz_ddl DISABLE;', 'CREATE TABLE unseen (n NUMBER);', "SELECT status FROM dba_triggers WHERE trigger_name = 'ZZ_DDL';",
      'ALTER TRIGGER zz_ddl RENAME TO zz_ddl2;', 'DROP TRIGGER zz_ddl;', 'DROP TRIGGER zz_ddl;', 'CREATE TRIGGER zz_mix3 BEFORE SERVERERROR OR LOGOFF ON SCHEMA BEGIN NULL; END;', '/',
    ])).toEqual([
      'DISABLED',
      'ALTER TRIGGER zz_ddl RENAME TO zz_ddl2', '*', 'ERROR at line 1:', 'ORA-25020: renaming system triggers is not allowed',
      'DROP TRIGGER zz_ddl', '*', 'ERROR at line 1:', "ORA-04080: trigger 'ZZ_DDL' does not exist",
      'CREATE TRIGGER zz_mix3 BEFORE SERVERERROR OR LOGOFF ON SCHEMA BEGIN NULL; END;', '*', 'ERROR at line 1:', 'ORA-30500: database open triggers and server error triggers cannot have BEFORE type',
    ]);
    expect(await seen()).toEqual([]);
  });

  it('a topology exported and reopened keeps its system triggers, without firing them while it is restored', async () => {
    await dba([...recorder('zz_ddl', "AFTER CREATE ON DATABASE WHEN (ora_login_user = 'ZZC')"), ...recorder('zz_all', 'AFTER DDL ON DATABASE'), 'ALTER TRIGGER zz_all DISABLE;', 'CREATE PROCEDURE zzc.later AS BEGIN NULL; END;', '/']);
    const file = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), []))) as TopologyExport;
    resetAllOracleInstances();
    const { deviceInstances } = await importTopology(file);
    server = [...deviceInstances.values()][0] as LinuxServer;
    expect(await seen()).toEqual([]);
    expect(await dba(["SELECT trigger_name||' '||status FROM dba_triggers WHERE trigger_name LIKE 'ZZ%' ORDER BY 1;"])).toEqual(['ZZ_ALL DISABLED', 'ZZ_DDL ENABLED']);
    await zzc(['CREATE TABLE zz_a (n NUMBER);']);
    expect(await seen()).toEqual(['CREATE|ZZC|TABLE|ZZC.ZZ_A']);
  });

  it('outside a trigger the event functions answer the session and nothing else', async () => {
    expect(await zzc(["SELECT ora_sysevent||'|'||ora_login_user||'|'||ora_dict_obj_name||'|'||ora_instance_num||'|'||ora_database_name||'|'||ora_client_ip_address||'|'||ora_server_error(1)||'|'||ora_server_error_depth FROM dual;"]))
      .toEqual(['|ZZC||1|ORCL||0|0']);
  });

  it('WITNESS — a DML trigger and a DDL without any system trigger behave as before', async () => {
    expect(await zzc([
      'CREATE TABLE t (n NUMBER);', 'CREATE TABLE copy (n NUMBER);', 'CREATE TRIGGER t_copy AFTER INSERT ON t FOR EACH ROW BEGIN INSERT INTO copy VALUES (:NEW.n); END;', '/',
      'INSERT INTO t VALUES (3);', 'SELECT n FROM copy;', 'DROP TABLE t PURGE;', 'SELECT table_name FROM user_tables;',
    ])).toEqual(['3', 'COPY']);
  });
});

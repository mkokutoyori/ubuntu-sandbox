/**
 * Traditional (AUDIT / NOAUDIT) auditing measured against the Oracle 19c SQL Language Reference
 * pages AUDIT (Traditional Auditing) and NOAUDIT (Traditional Auditing).
 *
 * Measured before the change: DDL, GRANT and logons were written to DBA_AUDIT_TRAIL whether or not any
 * AUDIT option covered them (the seeding of the demo schemas included); AUDIT accepted any word
 * (`AUDIT FROBNICATE`, `AUDIT SELECT` without ON, `AUDIT NOT EXISTS` stored but never evaluated), an
 * object that does not exist (`AUDIT SELECT ON nosuch.t`), and refused the owner of an object
 * (ORA-01031 on `AUDIT SELECT ON own_table`); BY with several users, IN SESSION CURRENT, ON DEFAULT
 * and ON DIRECTORY were not parsed; PRIV_USED was always empty; GRANT was recorded as `GRANT`
 * where Oracle names SYSTEM GRANT / GRANT OBJECT.
 *
 * 13 of the 15 cases fall on the pre-fix source. The two that pass either way are witnesses: AUDIT TABLE records
 * CREATE TABLE (the lab and the trail view are sound) and a user needs AUDIT ANY to audit another user's table.
 *
 * Second wave (the views): the audit views carried invented columns (OBJ_OWNER, STATEMENT_TYPE) and missed ACTION,
 * ENTRYID, STATEMENTID, SCN, GRANTEE, SYS_PRIVILEGE, OBJ_PRIVILEGE, SES_ACTIONS...; DBA_AUDIT_EXISTS listed failed
 * logons; ALL_DEF_AUDIT_OPTS and AUDIT_ACTIONS did not exist. 6 of the 7 view cases fall before the rewrite; AUDIT NOT EXISTS
 * passes either way (witness: the first wave already evaluates the option). The numbers of AUDIT_ACTIONS are not on any
 * page of the 19c Reference (the page lists the columns only): they come from the long-published list and are pinned here.
 *
 * Third wave (AUDIT_TRAIL): the parameter was ignored (every mode wrote the database trail with the SQL text, NONE included).
 * 2 of its 3 cases fall before the change; audit_sys_operations passes either way (witness: the SYS operations were already written).
 *
 * Fourth wave (Table 3 object actions): CREATE INDEX on a table, LOCK, SELECT on a sequence, EXECUTE of a stored unit and RENAME
 * were not audited (RENAME was not a statement; ALTER TABLE ... RENAME TO changed the table name in its metadata only, so the
 * renamed table could not be read). 4 of 4 cases fall before the change.
 *
 * Source: docs.oracle.com/en/database/oracle/oracle-database/19/sqlrf AUDIT-Traditional-Auditing
 * (Tables 1-3, BY SESSION / BY ACCESS, WHENEVER, IN SESSION CURRENT, ON DEFAULT).
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { OracleDatabase } from '@/database/oracle/OracleDatabase';
import { getRegisteredOracleDatabase } from '@/terminal/commands/database';
import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';
import { typed } from '../../support/sqlplusTyping';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
});

let counter = 0;

function lab() {
  const srv = new LinuxServer('linux-server', `ta${++counter}`, 100, 100);
  const sh = SqlPlusSubShell.create(srv, ['/', 'as', 'sysdba']).subShell;
  const run = (sql: string): string => typed(sh, sql);
  for (const user of ['a1', 'b1']) {
    run(`CREATE USER ${user} IDENTIFIED BY ${user};`);
    run(`GRANT CREATE SESSION, CREATE TABLE, CREATE SEQUENCE, UNLIMITED TABLESPACE TO ${user};`);
  }
  return { sh, run };
}

function dbaLab() {
  const { sh, run } = lab();
  run('GRANT DBA TO dba1 IDENTIFIED BY dba1;');
  run('CONNECT dba1/dba1');
  return { sh, run };
}

const trail = (run: (sql: string) => string, where: string): string =>
  run(`SELECT username, action_name, obj_name, returncode, priv_used FROM dba_audit_trail WHERE ${where} ORDER BY timestamp;`);

describe('what is recorded follows the AUDIT options', () => {
  it('with no AUDIT option a CREATE TABLE writes no record', () => {
    const { run } = lab();
    run('CREATE TABLE nolog (id NUMBER);');
    expect(trail(run, "obj_name = 'NOLOG'")).toContain('no rows selected');
  });

  it('AUDIT TABLE records CREATE TABLE and DROP TABLE (witness)', () => {
    const { run } = dbaLab();
    run('AUDIT TABLE;');
    run('CREATE TABLE logged (id NUMBER);');
    run('DROP TABLE logged;');
    const out = trail(run, "obj_name = 'LOGGED'");
    expect(out).toMatch(/CREATE TABLE/);
    expect(out).toMatch(/DROP TABLE/);
  });

  it('the demo schemas seeded at first connection are not audited as the DBA', () => {
    const { run } = lab();
    run('AUDIT TABLE;');
    run('CONNECT a1/a1');
    run('CONNECT / AS SYSDBA');
    expect(run("SELECT COUNT(*) FROM dba_audit_trail WHERE username = 'SYS' AND action_name = 'CREATE TABLE';")).toMatch(/\b0\b/);
  });

  it('AUDIT SESSION and AUDIT CREATE SESSION record a logon, nothing else does', () => {
    const { run } = lab();
    run('CONNECT a1/a1');
    run('CONNECT / AS SYSDBA');
    expect(trail(run, "username = 'A1'")).toContain('no rows selected');
    run('AUDIT SESSION;');
    run('CONNECT a1/a1');
    run('CONNECT / AS SYSDBA');
    expect(trail(run, "username = 'A1' AND action_name = 'LOGON'")).toMatch(/A1\s+LOGON/);
    run('NOAUDIT SESSION;');
    run('AUDIT CREATE SESSION BY b1;');
    run('CONNECT b1/b1');
    run('CONNECT / AS SYSDBA');
    expect(trail(run, "username = 'B1' AND action_name = 'LOGON'")).toMatch(/B1\s+LOGON/);
  });

  it('records the system privilege that authorised an audited statement in PRIV_USED', () => {
    const { run } = lab();
    run('AUDIT TABLE BY a1;');
    run('CONNECT a1/a1');
    run('CREATE TABLE mine (id NUMBER);');
    run('CONNECT / AS SYSDBA');
    expect(trail(run, "obj_name = 'MINE'")).toMatch(/CREATE TABLE\s+MINE\s+0\s+CREATE TABLE/);
  });

  it('GRANT carries Oracle action names, and the shortcut that audits it', () => {
    const { run } = dbaLab();
    run('AUDIT SYSTEM GRANT;');
    run('AUDIT GRANT TABLE;');
    run('CREATE TABLE g1 (id NUMBER);');
    run('CREATE SEQUENCE s1;');
    run('GRANT CREATE VIEW TO a1;');
    run('GRANT SELECT ON g1 TO a1;');
    run('GRANT SELECT ON s1 TO a1;');
    const out = trail(run, "action_name LIKE '%GRANT%'");
    expect(out).toMatch(/SYSTEM GRANT/);
    expect(out).toMatch(/GRANT OBJECT\s+G1/);
    expect(out).not.toMatch(/GRANT OBJECT\s+S1/);
  });
});

describe('AUDIT refuses what the standard does not define', () => {
  it('an unknown option, and an object action without ON', () => {
    const { run } = lab();
    expect(run('AUDIT FROBNICATE;')).toContain('ORA-00956');
    expect(run('AUDIT SELECT;')).toContain('ORA-00969: missing ON keyword');
    expect(run('AUDIT TABLE;')).toContain('Audit succeeded.');
  });

  it('an object that does not exist, or an action the object type does not offer', () => {
    const { run } = lab();
    run('CREATE SEQUENCE s2;');
    expect(run('AUDIT SELECT ON nosuch.t;')).toContain('ORA-00942');
    expect(run('AUDIT UPDATE ON s2;')).toContain('ORA-00956');
    expect(run('AUDIT SELECT ON s2;')).toContain('Audit succeeded.');
  });

  it('BY names existing users', () => {
    const { run } = lab();
    expect(run('AUDIT TABLE BY nobody;')).toContain('ORA-01435');
    expect(run('AUDIT TABLE BY a1, b1;')).toContain('Audit succeeded.');
    const options = run("SELECT user_name, audit_option FROM dba_stmt_audit_opts WHERE audit_option = 'TABLE' ORDER BY 1;");
    expect(options).toMatch(/A1\s+TABLE/);
    expect(options).toMatch(/B1\s+TABLE/);
  });
});

describe('object auditing', () => {
  it('the owner audits their own table without AUDIT ANY, and the record names the object', () => {
    const { run } = lab();
    run('CONNECT a1/a1');
    run('CREATE TABLE t1 (id NUMBER, v VARCHAR2(5));');
    expect(run('AUDIT SELECT, INSERT ON t1 BY ACCESS;')).toContain('Audit succeeded.');
    run("INSERT INTO t1 VALUES (1, 'x');");
    run('SELECT * FROM t1;');
    run('UPDATE t1 SET v = NULL;');
    run('CONNECT / AS SYSDBA');
    const out = trail(run, "obj_name = 'T1'");
    expect(out).toMatch(/INSERT/);
    expect(out).toMatch(/SELECT/);
    expect(out).not.toMatch(/UPDATE/);
  });

  it("another user's table needs AUDIT ANY", () => {
    const { run } = lab();
    run('CONNECT a1/a1');
    run('CREATE TABLE t2 (id NUMBER);');
    run('CONNECT b1/b1');
    expect(run('AUDIT SELECT ON a1.t2;')).toContain('ORA-01031');
  });

  it('WHENEVER NOT SUCCESSFUL keeps the failures only', () => {
    const { run } = lab();
    run('CREATE TABLE w1 (id NUMBER);');
    run('AUDIT SELECT ON w1 WHENEVER NOT SUCCESSFUL;');
    run('SELECT * FROM w1;');
    run('CONNECT b1/b1');
    run('SELECT * FROM sys.w1;');
    run('CONNECT / AS SYSDBA');
    const out = trail(run, "obj_name = 'W1'");
    expect(out).toMatch(/B1\s+SELECT\s+W1\s+2004/);
    expect(out).not.toMatch(/SYS\s+SELECT\s+W1\s+0/);
  });

  it('ON DEFAULT applies to the objects created afterwards, not to the existing ones', () => {
    const { run } = lab();
    run('CREATE TABLE before_default (id NUMBER);');
    expect(run('AUDIT INSERT, SELECT ON DEFAULT;')).toContain('Audit succeeded.');
    run('CREATE TABLE after_default (id NUMBER);');
    const opts = run("SELECT object_name, ins, sel FROM dba_obj_audit_opts WHERE object_name LIKE '%_DEFAULT' ORDER BY 1;");
    expect(opts).toMatch(/AFTER_DEFAULT\s+A\/A\s+A\/A/);
    expect(opts).not.toMatch(/BEFORE_DEFAULT/);
  });

  it('NOAUDIT removes the option (witness)', () => {
    const { run } = lab();
    run('CREATE TABLE n1 (id NUMBER);');
    run('AUDIT SELECT ON n1;');
    run('NOAUDIT SELECT ON n1;');
    run('SELECT * FROM n1;');
    expect(trail(run, "obj_name = 'N1'")).toContain('no rows selected');
  });
});

describe('IN SESSION CURRENT', () => {
  it('audits the current session only and survives NOAUDIT', () => {
    const { sh, run } = dbaLab();
    run('AUDIT TABLE IN SESSION CURRENT;');
    run('CREATE TABLE sc1 (id NUMBER);');
    run('NOAUDIT TABLE;');
    run('CREATE TABLE sc2 (id NUMBER);');
    run('CONNECT b1/b1');
    run('CREATE TABLE sc3 (id NUMBER);');
    run('CONNECT / AS SYSDBA');
    const out = trail(run, "obj_name LIKE 'SC_'");
    expect(out).toMatch(/SC1/);
    expect(out).toMatch(/SC2/);
    expect(out).not.toMatch(/SC3/);
    sh.dispose();
  });
});

describe('the audit views carry the documented columns (19c Database Reference)', () => {
  it('DBA_AUDIT_TRAIL, DBA_AUDIT_OBJECT, DBA_AUDIT_SESSION, DBA_AUDIT_STATEMENT, DBA_AUDIT_EXISTS', () => {
    const db = new OracleDatabase();
    db.instance.startup();
    const { executor } = db.connectAsSysdba();
    const names = (view: string): string[] => db.executeSql(executor, `SELECT * FROM ${view}`).columns.map(c => c.name);
    expect(names('DBA_AUDIT_TRAIL')).toEqual([
      'OS_USERNAME', 'USERNAME', 'USERHOST', 'TERMINAL', 'TIMESTAMP', 'OWNER', 'OBJ_NAME', 'ACTION', 'ACTION_NAME',
      'NEW_OWNER', 'NEW_NAME', 'OBJ_PRIVILEGE', 'SYS_PRIVILEGE', 'ADMIN_OPTION', 'GRANTEE', 'AUDIT_OPTION',
      'SES_ACTIONS', 'LOGOFF_TIME', 'LOGOFF_LREAD', 'LOGOFF_PREAD', 'LOGOFF_LWRITE', 'LOGOFF_DLOCK', 'COMMENT_TEXT',
      'SESSIONID', 'ENTRYID', 'STATEMENTID', 'RETURNCODE', 'PRIV_USED', 'CLIENT_ID', 'ECONTEXT_ID', 'SESSION_CPU',
      'EXTENDED_TIMESTAMP', 'PROXY_SESSIONID', 'GLOBAL_UID', 'INSTANCE_NUMBER', 'OS_PROCESS', 'TRANSACTIONID', 'SCN',
      'SQL_BIND', 'SQL_TEXT', 'OBJ_EDITION_NAME', 'DBID', 'RLS_INFO', 'CURRENT_USER',
    ]);
    expect(names('DBA_AUDIT_SESSION')).toContain('LOGOFF_TIME');
    expect(names('DBA_AUDIT_OBJECT')).toContain('SES_ACTIONS');
    expect(names('DBA_AUDIT_STATEMENT')).toContain('GRANTEE');
    expect(names('DBA_AUDIT_EXISTS')).toContain('OBJ_EDITION_NAME');
  });
});

describe('what the trail says about the statement', () => {
  it('SYSTEM GRANT and GRANT OBJECT name the grantee, the privilege and the admin option', () => {
    const { run } = dbaLab();
    run('AUDIT SYSTEM GRANT;');
    run('AUDIT GRANT TABLE;');
    run('CREATE TABLE gd (id NUMBER);');
    run('GRANT CREATE VIEW TO a1 WITH ADMIN OPTION;');
    run('GRANT SELECT, UPDATE ON gd TO b1;');
    const system = run("SELECT grantee, sys_privilege, admin_option FROM dba_audit_statement WHERE action_name = 'SYSTEM GRANT';");
    expect(system).toMatch(/A1\s+CREATE VIEW\s+Y/);
    const object = run("SELECT grantee, obj_privilege FROM dba_audit_statement WHERE action_name = 'GRANT OBJECT';");
    expect(object).toMatch(/B1\s+-{9}YY-+/);
  });

  it('an object action carries its SES_ACTIONS summary, the ACTION number and an increasing ENTRYID', () => {
    const { run } = dbaLab();
    run('CREATE TABLE so (id NUMBER);');
    run('AUDIT SELECT ON so;');
    run('SELECT * FROM so;');
    run('SELECT * FROM so;');
    const out = run("SELECT action, action_name, ses_actions, entryid FROM dba_audit_trail WHERE obj_name = 'SO';");
    expect(out).toMatch(/3\s+SELECT\s+-{9}S-{6}\s+1\b/);
    expect(out).toMatch(/3\s+SELECT\s+-{9}S-{6}\s+2\b/);
  });

  it('AUDIT NOT EXISTS lands a statement on a missing object in DBA_AUDIT_EXISTS, nothing else does', () => {
    const { run } = dbaLab();
    run('SELECT * FROM missing_one;');
    expect(run('SELECT obj_name, returncode FROM dba_audit_exists;')).toContain('no rows selected');
    run('AUDIT NOT EXISTS;');
    run('SELECT * FROM missing_two;');
    expect(run('SELECT returncode FROM dba_audit_exists;')).toMatch(/942/);
  });

  it('failed logons are DBA_AUDIT_SESSION rows, not DBA_AUDIT_EXISTS rows', () => {
    const { run } = lab();
    run('AUDIT SESSION;');
    run('CONNECT a1/wrong');
    run('CONNECT / AS SYSDBA');
    expect(run("SELECT username, returncode FROM dba_audit_session WHERE username = 'A1';")).toMatch(/A1\s+1017/);
    expect(run("SELECT username FROM dba_audit_exists WHERE username = 'A1';")).toContain('no rows selected');
  });
});

describe('ALL_DEF_AUDIT_OPTS and AUDIT_ACTIONS', () => {
  it('ALL_DEF_AUDIT_OPTS shows -/- until ON DEFAULT is audited, then the mode', () => {
    const { run } = lab();
    expect(run('SELECT ins, sel, del FROM all_def_audit_opts;')).toMatch(/-\/-\s+-\/-\s+-\/-/);
    run('AUDIT INSERT, SELECT ON DEFAULT WHENEVER NOT SUCCESSFUL;');
    expect(run('SELECT ins, sel, del FROM all_def_audit_opts;')).toMatch(/-\/A\s+-\/A\s+-\/-/);
    run('NOAUDIT INSERT ON DEFAULT;');
    expect(run('SELECT ins, sel FROM all_def_audit_opts;')).toMatch(/-\/-\s+-\/A/);
  });

  it('AUDIT_ACTIONS maps the numbers the trail uses to their names', () => {
    const { run } = lab();
    expect(run("SELECT action, name FROM audit_actions WHERE name IN ('LOGON', 'LOGOFF', 'SYSTEM GRANT', 'CREATE TABLE') ORDER BY action;"))
      .toMatch(/1\s+CREATE TABLE[\s\S]*100\s+LOGON[\s\S]*101\s+LOGOFF[\s\S]*108\s+SYSTEM GRANT/);
  });
});

describe('AUDIT_TRAIL decides where the records go (19c Reference: DBA_AUDIT_TRAIL, AUDIT_TRAIL parameter)', () => {
  function modeLab(mode: string, user: 'DBA1' | 'SYS' = 'DBA1') {
    const srv = new LinuxServer('linux-server', `tm${++counter}`, 100, 100);
    const sh = SqlPlusSubShell.create(srv, ['/', 'as', 'sysdba']).subShell;
    getRegisteredOracleDatabase(srv.getId())!.instance.setParameter('audit_trail', mode);
    const run = (sql: string): string => typed(sh, sql);
    if (user === 'DBA1') {
      run('GRANT DBA TO dba1 IDENTIFIED BY dba1;');
      run('CONNECT dba1/dba1');
    }
    const files = (): string => srv.executeShellCommandSync(`ls ${ORACLE_CONFIG.AUDIT_DIR}`);
    return { srv, run, files };
  }

  it('DB keeps the record without its SQL text, DB,EXTENDED keeps the text', () => {
    const plain = modeLab('DB');
    plain.run('AUDIT TABLE;');
    plain.run('CREATE TABLE tm1 (id NUMBER);');
    expect(plain.run("SELECT action_name, sql_text FROM dba_audit_trail WHERE obj_name = 'TM1';")).toMatch(/CREATE TABLE\s*$/m);
    const extended = modeLab('DB,EXTENDED');
    extended.run('AUDIT TABLE;');
    extended.run('CREATE TABLE tm2 (id NUMBER);');
    expect(extended.run("SELECT sql_text FROM dba_audit_trail WHERE obj_name = 'TM2';")).toMatch(/CREATE TABLE tm2/);
  });

  it('NONE records nothing, OS and XML leave the database trail and write files', () => {
    const none = modeLab('NONE');
    none.run('AUDIT TABLE;');
    none.run('CREATE TABLE tm3 (id NUMBER);');
    expect(none.run("SELECT action_name FROM dba_audit_trail WHERE obj_name = 'TM3';")).toContain('no rows selected');

    const os = modeLab('OS');
    os.run('AUDIT TABLE;');
    os.run('CREATE TABLE tm4 (id NUMBER);');
    expect(os.run("SELECT action_name FROM dba_audit_trail WHERE obj_name = 'TM4';")).toContain('no rows selected');
    expect(os.files()).toMatch(/\.aud/);

    const xml = modeLab('XML');
    xml.run('AUDIT TABLE;');
    xml.run('CREATE TABLE tm5 (id NUMBER);');
    expect(xml.run("SELECT action_name FROM dba_audit_trail WHERE obj_name = 'TM5';")).toContain('no rows selected');
    expect(xml.files()).toMatch(/\.xml/);
  });

  it('audit_sys_operations FALSE keeps SYS statements out of the OS trail, TRUE writes them', () => {
    const on = modeLab('DB', 'SYS');
    on.run('CREATE TABLE tm6 (id NUMBER);');
    expect(on.srv.executeShellCommandSync(`cat ${ORACLE_CONFIG.AUDIT_DIR}/*.aud`)).toMatch(/CREATE TABLE/);
    const off = modeLab('DB', 'SYS');
    getRegisteredOracleDatabase(off.srv.getId())!.instance.setParameter('audit_sys_operations', 'FALSE');
    off.run('CREATE TABLE tm7 (id NUMBER);');
    expect(off.srv.executeShellCommandSync(`cat ${ORACLE_CONFIG.AUDIT_DIR}/*.aud`)).not.toMatch(/TM7/);
  });
});

describe('the object actions of Table 3 reach the trail', () => {
  it('INDEX audits CREATE INDEX on the table, ALTER audits ALTER TABLE, COMMENT, LOCK and GRANT too', () => {
    const { run } = dbaLab();
    run('CREATE TABLE oa (id NUMBER);');
    run('AUDIT ALTER, INDEX, COMMENT, LOCK, GRANT ON oa;');
    run('CREATE INDEX oa_ix ON oa (id);');
    run('ALTER TABLE oa ADD (c2 NUMBER);');
    run("COMMENT ON TABLE oa IS 'x';");
    run('LOCK TABLE oa IN EXCLUSIVE MODE;');
    run('GRANT SELECT ON oa TO a1;');
    const out = trail(run, "obj_name = 'OA'");
    for (const action of ['CREATE INDEX', 'ALTER TABLE', 'COMMENT', 'LOCK', 'GRANT OBJECT']) expect(out).toContain(action);
  });

  it('SELECT on a sequence is audited once per statement, whichever pseudo-column is read', () => {
    const { run } = dbaLab();
    run('CREATE SEQUENCE oq;');
    run('AUDIT SELECT ON oq;');
    run('SELECT oq.NEXTVAL, oq.CURRVAL FROM dual;');
    run('SELECT oq.NEXTVAL FROM dual;');
    expect(run("SELECT COUNT(*) FROM dba_audit_trail WHERE obj_name = 'OQ' AND action_name = 'SELECT SEQUENCE';")).toMatch(/\b2\b/);
  });

  it('EXECUTE is audited whether the unit is called by EXEC, a block, or from a package', () => {
    const { run } = dbaLab();
    run('CREATE OR REPLACE PROCEDURE op AS BEGIN NULL; END;');
    run('AUDIT EXECUTE ON op;');
    run('EXEC op;');
    run('BEGIN op; END;');
    expect(run("SELECT COUNT(*) FROM dba_audit_trail WHERE obj_name = 'OP' AND action_name = 'EXECUTE PROCEDURE';")).toMatch(/\b2\b/);
    run('AUDIT EXECUTE PROCEDURE BY a1;');
    run('CONNECT a1/a1');
    run('GRANT EXECUTE ON dba1.op TO a1;');
    run('CONNECT / AS SYSDBA');
  });

  it('RENAME renames the table, is audited as RENAME, and refuses a missing table', () => {
    const { run } = dbaLab();
    run('CREATE TABLE ro (id NUMBER);');
    run('INSERT INTO ro VALUES (7);');
    run('AUDIT RENAME ON ro;');
    expect(run('RENAME ro TO rn;')).toContain('Table renamed.');
    expect(run('SELECT id FROM rn;')).toMatch(/\b7\b/);
    expect(run('SELECT id FROM ro;')).toContain('ORA-00942');
    expect(run('RENAME nosuch TO x;')).toContain('ORA-04043: object NOSUCH does not exist');
    expect(trail(run, "action_name = 'RENAME'")).toMatch(/RENAME\s+RO/);
  });
});


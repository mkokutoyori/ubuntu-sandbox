/**
 * Unified auditing measured against the Oracle 19c SQL Language Reference (CREATE AUDIT POLICY, ALTER AUDIT POLICY,
 * AUDIT/NOAUDIT/DROP (Unified Auditing)), the Security Guide (predefined policies) and the Database Reference
 * (AUDIT_UNIFIED_POLICIES, AUDIT_UNIFIED_ENABLED_POLICIES, AUDIT_UNIFIED_CONTEXTS, AUDITABLE_SYSTEM_ACTIONS,
 * UNIFIED_AUDIT_TRAIL).
 *
 * Measured before the change: CREATE AUDIT POLICY accepted any word, any object and ignored WHEN, EVALUATE PER,
 * ONLY TOPLEVEL, CONTAINER and COMPONENT (the last two raised a syntax error); PRIVILEGES and ACTIONS were merged in one list;
 * ROLES meant "users holding the role";
 * the duplicate and missing-policy errors carried ORA-46361 and ORA-46365, which are other messages; AUDIT POLICY BY
 * accepted users that do not exist, EXCEPT after BY, a second BY USERS WITH GRANTED ROLES (syntax error) and WHENEVER
 * (syntax error); NOAUDIT EXCEPT, ALTER AUDIT POLICY and AUDIT CONTEXT did not exist; DROP removed an enabled policy;
 * no predefined policy existed (ORA_LOGON_FAILURES and ORA_SECURECONFIG are enabled on a new database);
 * UNIFIED_AUDIT_TRAIL was a mix of the classic trail and of logon traces, with columns of its own (OS_USER,
 * STATEMENT_TYPE) and a policy name written in SYSTEM_PRIVILEGE_USED.
 *
 * 19 of the 22 cases fall before the change. The three that pass either way are witnesses: `ACTIONS UPDATE, DELETE ON t` covers
 * both actions on t and nothing elsewhere, a policy that is never enabled records nothing, a policy BY a user leaves other
 * users out.
 *
 * The case on privileged logons read the Security Guide's list of mandatorily audited activities as covering every SYSDBA logon;
 * that list covers the top-level statements of administrative users only until the database opens. A 19.9 capture (SYSDBA,
 * SYSOPER and SYSBACKUP connections, then DBMS_AUDIT_MGMT.FLUSH_UNIFIED_AUDIT_TRAIL) shows no LOGON or LOGOFF row for them, and
 * the 23.26 reference of probe-oracle-security-vs-real-oracle shows none either: the case now asks for no row.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { OracleDatabase } from '@/database/oracle/OracleDatabase';
import { typed } from '../../support/sqlplusTyping';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
});

let counter = 0;

function lab() {
  const srv = new LinuxServer('linux-server', `ua${++counter}`, 100, 100);
  const sh = SqlPlusSubShell.create(srv, ['/', 'as', 'sysdba']).subShell;
  const run = (sql: string): string => typed(sh, sql);
  run('CREATE TABLE emp (id NUMBER, sal NUMBER);');
  run('INSERT INTO emp VALUES (1, 10);');
  run('COMMIT;');
  for (const user of ['a1', 'b1']) {
    run(`CREATE USER ${user} IDENTIFIED BY ${user};`);
    run(`GRANT CREATE SESSION, SELECT ANY TABLE TO ${user};`);
    run(`GRANT SELECT, UPDATE, DELETE ON sys.emp TO ${user};`);
  }
  return { sh, run };
}

function auditedByA1(run: (sql: string) => string, statements: readonly string[]): void {
  run('CONNECT a1/a1');
  for (const statement of statements) run(statement);
  run('CONNECT / AS SYSDBA');
}

const unified = (run: (sql: string) => string, where: string): string =>
  run(`SELECT dbusername, action_name, return_code, unified_audit_policies, system_privilege_used FROM unified_audit_trail WHERE ${where} ORDER BY entry_id;`);

describe('predefined policies', () => {
  it('ORA_LOGON_FAILURES and ORA_SECURECONFIG are enabled on a new database, the others are not', () => {
    const { run } = lab();
    run('SET PAGESIZE 1000');
    const enabled = run('SELECT policy_name, enabled_option, entity_name, success, failure FROM audit_unified_enabled_policies ORDER BY 1;');
    expect(enabled).toMatch(/ORA_LOGON_FAILURES\s+BY USER\s+ALL USERS\s+NO\s+YES/);
    expect(enabled).toMatch(/ORA_SECURECONFIG\s+BY USER\s+ALL USERS\s+YES\s+YES/);
    expect(enabled).not.toMatch(/ORA_ACCOUNT_MGMT/);
    const defined = run("SELECT DISTINCT policy_name, common FROM audit_unified_policies WHERE policy_name LIKE 'ORA_%' ORDER BY 1;");
    for (const name of ['ORA_ACCOUNT_MGMT', 'ORA_CIS_RECOMMENDATIONS', 'ORA_DATABASE_PARAMETER', 'ORA_RAS_POLICY_MGMT', 'ORA_RAS_SESSION_MGMT']) {
      expect(defined).toMatch(new RegExp(`${name}\\s+NO`));
    }
  });

  it('a failed logon is recorded by ORA_LOGON_FAILURES, a successful ordinary logon is not', () => {
    const { run } = lab();
    run('CONNECT a1/wrong');
    run('CONNECT a1/a1');
    run('CONNECT / AS SYSDBA');
    const out = unified(run, "dbusername = 'A1'");
    expect(out).toMatch(/A1\s+LOGON\s+1017\s+ORA_LOGON_FAILURES/);
    expect(out).not.toMatch(/A1\s+LOGON\s+0\b/);
  });

  it('ORA_SECURECONFIG records a privileged statement, with the privilege used', () => {
    const { run } = lab();
    run('CREATE USER adm IDENTIFIED BY adm;');
    run('GRANT CREATE SESSION, CREATE USER TO adm;');
    run('CONNECT adm/adm');
    run('CREATE USER zed IDENTIFIED BY zed;');
    run('CONNECT / AS SYSDBA');
    expect(unified(run, "action_name = 'CREATE USER' AND dbusername = 'ADM'")).toMatch(/ADM\s+CREATE USER\s+0\s+ORA_SECURECONFIG\s+CREATE USER/);
  });

  it('a privileged logon of an open database leaves no LOGON row (19c capture)', () => {
    const { run } = lab();
    expect(unified(run, "action_name = 'LOGON' AND dbusername = 'SYS'")).toContain('no rows selected');
  });
});

describe('CREATE AUDIT POLICY validates what it stores', () => {
  it('an unknown privilege, an unknown action, a missing object, an action the object type lacks, a duplicate', () => {
    const { run } = lab();
    run('CREATE SEQUENCE sq1;');
    expect(run('CREATE AUDIT POLICY v1 PRIVILEGES NOT A PRIVILEGE;')).toContain('ORA-46355');
    expect(run('CREATE AUDIT POLICY v2 ACTIONS FROBNICATE;')).toContain('ORA-46356');
    expect(run('CREATE AUDIT POLICY v3 ACTIONS SELECT ON sys.nosuch;')).toContain('ORA-00942');
    expect(run('CREATE AUDIT POLICY v4 ACTIONS UPDATE ON sys.sq1;')).toContain('ORA-46359');
    expect(run('CREATE AUDIT POLICY v5 ACTIONS SELECT ON sys.emp;')).toContain('Audit policy created.');
    expect(run('CREATE AUDIT POLICY v5 ACTIONS SELECT ON sys.emp;')).toContain('ORA-46358');
    expect(run('CREATE AUDIT POLICY v6 COMPONENT = DATAPUMP;')).toContain('ORA-');
  });

  it('component actions: valid ones are stored, invalid ones refused', () => {
    const { run } = lab();
    expect(run('CREATE AUDIT POLICY dp1 ACTIONS COMPONENT = DATAPUMP EXPORT, IMPORT;')).toContain('Audit policy created.');
    expect(run('CREATE AUDIT POLICY dp2 ACTIONS COMPONENT = DATAPUMP EXPLODE;')).toContain('ORA-00956');
    expect(run("SELECT audit_option, audit_option_type FROM audit_unified_policies WHERE policy_name = 'DP1' ORDER BY 1;"))
      .toMatch(/EXPORT\s+DATAPUMP ACTION[\s\S]*IMPORT\s+DATAPUMP ACTION/);
  });

  it('the policy catalogue lists privileges, actions, object actions, roles with their types', () => {
    const { run } = lab();
    run('CREATE AUDIT POLICY cat1 PRIVILEGES CREATE ANY TABLE ACTIONS UPDATE ON sys.emp, DELETE ON sys.emp, LOGON ROLES dba;');
    const out = run("SELECT audit_option, audit_option_type, object_name FROM audit_unified_policies WHERE policy_name = 'CAT1' ORDER BY 1;");
    expect(out).toMatch(/CREATE ANY TABLE\s+SYSTEM PRIVILEGE/);
    expect(out).toMatch(/DELETE\s+OBJECT ACTION\s+EMP/);
    expect(out).toMatch(/UPDATE\s+OBJECT ACTION\s+EMP/);
    expect(out).toMatch(/LOGON\s+STANDARD ACTION/);
    expect(out).toMatch(/DBA\s+ROLE PRIVILEGE/);
  });
});

describe('what a policy records', () => {
  it('ACTIONS UPDATE ON t, DELETE ON t covers both actions on t and nothing elsewhere', () => {
    const { run } = lab();
    run('CREATE TABLE other (id NUMBER);');
    run('CREATE AUDIT POLICY od ACTIONS UPDATE ON sys.emp, DELETE ON sys.emp;');
    run('AUDIT POLICY od;');
    run('GRANT UPDATE ON other TO a1;');
    auditedByA1(run, ['UPDATE sys.emp SET sal = 1;', 'DELETE FROM sys.emp;', 'UPDATE sys.other SET id = 1;']);
    const out = unified(run, "unified_audit_policies = 'OD'");
    expect(out).toMatch(/UPDATE/);
    expect(out).toMatch(/DELETE/);
    expect(unified(run, "object_name = 'OTHER'")).toContain('no rows selected');
  });

  it('a policy never enabled records nothing; BY a user leaves the others out (witness)', () => {
    const { run } = lab();
    run('CREATE AUDIT POLICY ne ACTIONS UPDATE ON sys.emp;');
    run('UPDATE sys.emp SET sal = 2;');
    expect(unified(run, "unified_audit_policies = 'NE'")).toContain('no rows selected');
    run('AUDIT POLICY ne BY a1;');
    run('UPDATE sys.emp SET sal = 3;');
    run('CONNECT a1/a1');
    run('UPDATE sys.emp SET sal = 4;');
    run('CONNECT / AS SYSDBA');
    const out = unified(run, "unified_audit_policies = 'NE'");
    expect(out).toMatch(/A1\s+UPDATE/);
    expect(out).not.toMatch(/\bSYS\s+UPDATE/);
  });

  it('WHEN evaluates the condition: only the session user it names is recorded', () => {
    const { run } = lab();
    run("CREATE AUDIT POLICY wh ACTIONS UPDATE ON sys.emp WHEN 'SYS_CONTEXT(''USERENV'', ''SESSION_USER'') = ''A1''' EVALUATE PER STATEMENT;");
    run('AUDIT POLICY wh;');
    run('UPDATE sys.emp SET sal = 5;');
    run('CONNECT a1/a1');
    run('UPDATE sys.emp SET sal = 6;');
    run('CONNECT b1/b1');
    run('UPDATE sys.emp SET sal = 7;');
    run('CONNECT / AS SYSDBA');
    const out = unified(run, "unified_audit_policies = 'WH'");
    expect(out).toMatch(/A1\s+UPDATE/);
    expect(out).not.toMatch(/B1\s+UPDATE/);
    expect(out).not.toMatch(/\bSYS\s+UPDATE/);
  });

  it('a condition made of anything but the allowed functions is refused (ORA-46368)', () => {
    const { run } = lab();
    expect(run("CREATE AUDIT POLICY bad ACTIONS UPDATE ON sys.emp WHEN 'TO_CHAR(SYSDATE) = ''x''' EVALUATE PER SESSION;")).toContain('ORA-46368');
  });

  it('PRIVILEGES records the use of the privilege when it is the one that authorised the statement', () => {
    const { run } = lab();
    run('CREATE TABLE a1.t9 (id NUMBER);');
    run('CREATE AUDIT POLICY pr PRIVILEGES SELECT ANY TABLE;');
    run('AUDIT POLICY pr BY b1;');
    run('CONNECT b1/b1');
    run('SELECT * FROM a1.t9;');
    run('CONNECT / AS SYSDBA');
    expect(unified(run, "unified_audit_policies = 'PR'")).toMatch(/B1\s+SELECT\s+0\s+PR\s+SELECT ANY TABLE/);
  });

  it('PRIVILEGES does not record a statement a direct object grant authorised, as the reference answers', () => {
    const { run } = lab();
    run('CREATE AUDIT POLICY pr PRIVILEGES SELECT ANY TABLE;');
    run('AUDIT POLICY pr BY b1;');
    run('CONNECT b1/b1');
    run('SELECT * FROM sys.emp;');
    run('CONNECT / AS SYSDBA');
    expect(unified(run, "unified_audit_policies = 'PR'")).toMatch(/no rows selected/);
  });

  it('WHENEVER NOT SUCCESSFUL records the failures only', () => {
    const { run } = lab();
    run('CREATE AUDIT POLICY wf ACTIONS SELECT ON sys.emp;');
    run('AUDIT POLICY wf WHENEVER NOT SUCCESSFUL;');
    run('SELECT * FROM sys.emp;');
    run('CREATE USER c1 IDENTIFIED BY c1;');
    run('GRANT CREATE SESSION TO c1;');
    run('CONNECT c1/c1');
    run('SELECT * FROM sys.emp;');
    run('CONNECT / AS SYSDBA');
    const out = unified(run, "unified_audit_policies = 'WF'");
    expect(out).toMatch(/C1\s+SELECT\s+2004/);
    expect(out).not.toMatch(/\bSYS\s+SELECT\s+0/);
  });

  it('ONLY TOPLEVEL leaves the recursive statements of a PL/SQL block out', () => {
    const { run } = lab();
    run('CREATE AUDIT POLICY tl ACTIONS UPDATE ON sys.emp ONLY TOPLEVEL;');
    run('AUDIT POLICY tl;');
    auditedByA1(run, ['UPDATE sys.emp SET sal = 8;', 'BEGIN UPDATE sys.emp SET sal = 9; END;']);
    const out = run("SELECT sql_text FROM unified_audit_trail WHERE unified_audit_policies = 'TL';");
    expect(out).toMatch(/sal = 8/);
    expect(out).not.toMatch(/sal = 9/);
  });

  it('ROLES audits the privileges the role carries, not the users who hold it', () => {
    const { run } = lab();
    run('CREATE ROLE reader;');
    run('GRANT SELECT ANY TABLE TO reader;');
    run('CREATE AUDIT POLICY rl ROLES reader;');
    run('AUDIT POLICY rl;');
    run('CREATE USER d1 IDENTIFIED BY d1;');
    run('GRANT CREATE SESSION, reader TO d1;');
    run('CREATE TABLE a1.t9 (id NUMBER);');
    run('CONNECT d1/d1');
    run('SELECT * FROM a1.t9;');
    run('CONNECT / AS SYSDBA');
    run('SELECT * FROM sys.emp;');
    const out = unified(run, "unified_audit_policies = 'RL'");
    expect(out).toMatch(/D1\s+SELECT/);
    expect(out).not.toMatch(/\bSYS\s+SELECT/);
  });
});

describe('enabling, altering, dropping', () => {
  it('BY and EXCEPT exclude one another, NOAUDIT EXCEPT is refused, a missing policy or user is named', () => {
    const { run } = lab();
    run('CREATE AUDIT POLICY en1 ACTIONS UPDATE ON sys.emp;');
    run('AUDIT POLICY en1 BY a1;');
    expect(run('AUDIT POLICY en1 EXCEPT b1;')).toContain('ORA-46350');
    run('CREATE AUDIT POLICY en2 ACTIONS UPDATE ON sys.emp;');
    run('AUDIT POLICY en2 EXCEPT a1;');
    expect(run('AUDIT POLICY en2 BY b1;')).toContain('ORA-46351');
    expect(run('NOAUDIT POLICY en2 EXCEPT a1;')).toContain('ORA-46352');
    expect(run('AUDIT POLICY nosuch;')).toContain('ORA-46357');
    expect(run('NOAUDIT POLICY nosuch;')).toContain('ORA-46357');
    expect(run('AUDIT POLICY en1 BY nobody;')).toContain('ORA-01435');
  });

  it('BY USERS WITH GRANTED ROLES enables the policy for the role holders', () => {
    const { run } = lab();
    run('CREATE ROLE clerk;');
    run('GRANT clerk TO a1;');
    run('CREATE AUDIT POLICY gr ACTIONS UPDATE ON sys.emp;');
    expect(run('AUDIT POLICY gr BY USERS WITH GRANTED ROLES clerk;')).toContain('Audit succeeded.');
    expect(run("SELECT enabled_option, entity_name, entity_type FROM audit_unified_enabled_policies WHERE policy_name = 'GR';"))
      .toMatch(/BY GRANTED ROLE\s+CLERK\s+ROLE/);
    run('CONNECT a1/a1');
    run('UPDATE sys.emp SET sal = 11;');
    run('CONNECT b1/b1');
    run('UPDATE sys.emp SET sal = 12;');
    run('CONNECT / AS SYSDBA');
    const out = unified(run, "unified_audit_policies = 'GR'");
    expect(out).toMatch(/A1\s+UPDATE/);
    expect(out).not.toMatch(/B1\s+UPDATE/);
  });

  it('an enabled policy cannot be dropped; NOAUDIT BY removes one user at a time', () => {
    const { run } = lab();
    run('CREATE AUDIT POLICY dr ACTIONS UPDATE ON sys.emp;');
    run('AUDIT POLICY dr BY a1, b1;');
    expect(run('DROP AUDIT POLICY dr;')).toContain('ORA-46361');
    run('NOAUDIT POLICY dr BY a1;');
    expect(run("SELECT entity_name FROM audit_unified_enabled_policies WHERE policy_name = 'DR';")).toMatch(/B1/);
    expect(run('DROP AUDIT POLICY dr;')).toContain('ORA-46361');
    run('NOAUDIT POLICY dr BY b1;');
    expect(run('DROP AUDIT POLICY dr;')).toContain('Audit Policy dropped.');
  });

  it('ALTER AUDIT POLICY adds and drops options, a condition, ONLY TOPLEVEL; the same option cannot be both', () => {
    const { run } = lab();
    run('CREATE AUDIT POLICY al ACTIONS UPDATE ON sys.emp;');
    expect(run('ALTER AUDIT POLICY al ADD ACTIONS DELETE ON sys.emp ADD PRIVILEGES CREATE ANY TABLE;')).toContain('Audit policy altered.');
    expect(run("SELECT audit_option FROM audit_unified_policies WHERE policy_name = 'AL' ORDER BY 1;"))
      .toMatch(/CREATE ANY TABLE[\s\S]*DELETE[\s\S]*UPDATE/);
    expect(run('ALTER AUDIT POLICY al DROP ACTIONS DELETE ON sys.emp;')).toContain('Audit policy altered.');
    expect(run("SELECT COUNT(*) FROM audit_unified_policies WHERE policy_name = 'AL' AND audit_option = 'DELETE';")).toMatch(/\b0\b/);
    expect(run("ALTER AUDIT POLICY al CONDITION 'UID = 102' EVALUATE PER STATEMENT;")).toContain('Audit policy altered.');
    expect(run("SELECT DISTINCT audit_condition, condition_eval_opt FROM audit_unified_policies WHERE policy_name = 'AL';"))
      .toMatch(/UID = 102\s+STATEMENT/);
    run('ALTER AUDIT POLICY al CONDITION DROP;');
    expect(run("SELECT DISTINCT condition_eval_opt FROM audit_unified_policies WHERE policy_name = 'AL';")).toMatch(/NONE/);
    run('ALTER AUDIT POLICY al ADD ONLY TOPLEVEL;');
    expect(run("SELECT DISTINCT audit_only_toplevel FROM audit_unified_policies WHERE policy_name = 'AL';")).toMatch(/YES/);
    expect(run('ALTER AUDIT POLICY al ADD ACTIONS SELECT ON sys.emp DROP ACTIONS SELECT ON sys.emp;')).toContain('ORA-46360');
    expect(run('ALTER AUDIT POLICY nosuch ADD ACTIONS SELECT ON sys.emp;')).toContain('ORA-46357');
  });

  it('AUDIT CONTEXT lists the attribute in AUDIT_UNIFIED_CONTEXTS, NOAUDIT CONTEXT removes it', () => {
    const { run } = lab();
    run('AUDIT CONTEXT NAMESPACE userenv ATTRIBUTES current_user, db_name BY a1;');
    expect(run('SELECT namespace, attribute, user_name FROM audit_unified_contexts ORDER BY 2;'))
      .toMatch(/USERENV\s+CURRENT_USER\s+A1[\s\S]*USERENV\s+DB_NAME\s+A1/);
    run('NOAUDIT CONTEXT NAMESPACE userenv ATTRIBUTES current_user BY a1;');
    expect(run('SELECT attribute FROM audit_unified_contexts;')).not.toMatch(/CURRENT_USER/);
  });
});

describe('the dictionary around the trail', () => {
  it('AUDITABLE_SYSTEM_ACTIONS lists the standard and the component actions', () => {
    const { run } = lab();
    const out = run("SELECT component, name FROM auditable_system_actions WHERE name IN ('LOGON', 'EXPORT', 'CREATE TABLE', 'HTTP') ORDER BY 2;");
    expect(out).toMatch(/Standard\s+CREATE TABLE/);
    expect(out).toMatch(/Datapump\s+EXPORT/);
    expect(out).toMatch(/Standard\s+LOGON/);
    expect(out).toMatch(/Protocol\s+HTTP/);
  });

  it('UNIFIED_AUDIT_TRAIL has the documented column names and does not mirror the classic trail', () => {
    const db = new OracleDatabase();
    db.instance.startup();
    const { executor } = db.connectAsSysdba();
    const names = db.executeSql(executor, 'SELECT * FROM UNIFIED_AUDIT_TRAIL').columns.map(c => c.name);
    for (const name of ['AUDIT_TYPE', 'OS_USERNAME', 'DBUSERNAME', 'ENTRY_ID', 'STATEMENT_ID', 'EVENT_TIMESTAMP_UTC', 'SYSTEM_PRIVILEGE_USED', 'UNIFIED_AUDIT_POLICIES',
      'FGA_POLICY_NAME', 'DV_RULE_SET_NAME', 'OLS_POLICY_NAME', 'RMAN_OPERATION', 'DP_TEXT_PARAMETERS1', 'SOURCE']) {
      expect(names).toContain(name);
    }
    expect(names).not.toContain('OS_USER');
    expect(names).not.toContain('STATEMENT_TYPE');
    db.executeSql(executor, 'AUDIT TABLE');
    db.executeSql(executor, 'CREATE USER c9 IDENTIFIED BY c9');
    db.executeSql(executor, 'GRANT CREATE SESSION, CREATE TABLE TO c9');
    db.executeSql(db.connect('C9', 'c9').executor, 'CREATE TABLE classic_only (id NUMBER)');
    expect(db.executeSql(executor, "SELECT * FROM UNIFIED_AUDIT_TRAIL WHERE OBJECT_NAME = 'CLASSIC_ONLY'").rows.length).toBe(0);
    expect(db.executeSql(executor, "SELECT * FROM DBA_AUDIT_TRAIL WHERE OBJ_NAME = 'CLASSIC_ONLY'").rows.length).toBeGreaterThan(0);
  });
});

describe('the Data Pump component (CREATE AUDIT POLICY ... ACTIONS COMPONENT = DATAPUMP)', () => {
  it('expdp and impdp are recorded with the job parameters when the policy covers them, and not otherwise', () => {
    const srv = new LinuxServer('linux-server', `dp${++counter}`, 100, 100);
    const sys = SqlPlusSubShell.create(srv, ['/', 'as', 'sysdba']).subShell;
    const run = (sql: string): string => typed(sys, sql);
    srv.executeShellCommandSync('expdp system/oracle SCHEMAS=HR DUMPFILE=before.dmp LOGFILE=before.log');
    expect(run("SELECT audit_type FROM unified_audit_trail WHERE audit_type = 'Datapump';")).toContain('no rows selected');
    run('CREATE AUDIT POLICY dpol ACTIONS COMPONENT = DATAPUMP EXPORT, IMPORT;');
    run('AUDIT POLICY dpol;');
    srv.executeShellCommandSync('expdp system/oracle SCHEMAS=HR DUMPFILE=hr.dmp LOGFILE=hr.log');
    srv.executeShellCommandSync('impdp system/oracle SCHEMAS=HR DUMPFILE=hr.dmp LOGFILE=imp.log TABLE_EXISTS_ACTION=REPLACE');
    const out = run("SELECT dbusername, action_name, unified_audit_policies, dp_text_parameters1 FROM unified_audit_trail WHERE audit_type = 'Datapump' ORDER BY entry_id;");
    expect(out).toMatch(/SYSTEM\s+EXPORT\s+DPOL\s+JOB_TYPE=SCHEMA/);
    expect(out).toMatch(/SYSTEM\s+IMPORT\s+DPOL\s+JOB_TYPE=SCHEMA;TABLE EXISTS=REPLACE/);
  });
});

describe('contexts captured with the record, and the USER_ views of the trail', () => {
  it('AUDIT CONTEXT puts the attribute value in APPLICATION_CONTEXTS of the records a policy writes', () => {
    const { run } = lab();
    run('CREATE AUDIT POLICY cx ACTIONS UPDATE ON sys.emp;');
    run('AUDIT POLICY cx;');
    run('AUDIT CONTEXT NAMESPACE userenv ATTRIBUTES session_user, db_name;');
    auditedByA1(run, ['UPDATE sys.emp SET sal = 3;']);
    const out = run("SELECT application_contexts FROM unified_audit_trail WHERE unified_audit_policies = 'CX';");
    expect(out).toMatch(/\(USERENV,SESSION_USER=A1\)/);
    expect(out).toMatch(/\(USERENV,DB_NAME=\w+\)/);
    run('NOAUDIT CONTEXT NAMESPACE userenv ATTRIBUTES session_user, db_name;');
    auditedByA1(run, ['UPDATE sys.emp SET sal = 4;']);
    expect(run("SELECT COUNT(*) FROM unified_audit_trail WHERE unified_audit_policies = 'CX' AND application_contexts IS NULL;")).toMatch(/\b1\b/);
  });

  it('USER_AUDIT_TRAIL shows the records of the user and of the objects the user owns, not the others', () => {
    const { run } = lab();
    run('CREATE USER u1 IDENTIFIED BY u1;');
    run('CREATE USER u2 IDENTIFIED BY u2;');
    run('GRANT CREATE SESSION, CREATE TABLE, UNLIMITED TABLESPACE TO u1, u2;');
    run('AUDIT TABLE;');
    run('CONNECT u1/u1');
    run('CREATE TABLE mine (id NUMBER);');
    run('CONNECT u2/u2');
    run('CREATE TABLE theirs (id NUMBER);');
    expect(run('SELECT obj_name FROM user_audit_trail;')).toMatch(/THEIRS/);
    expect(run('SELECT obj_name FROM user_audit_trail;')).not.toMatch(/MINE/);
    expect(run('SELECT obj_name FROM user_audit_object;')).toMatch(/THEIRS/);
    expect(run('SELECT action_name FROM user_audit_session;')).toBeDefined();
    expect(run('SELECT action_name FROM user_audit_statement;')).toBeDefined();
  });
});


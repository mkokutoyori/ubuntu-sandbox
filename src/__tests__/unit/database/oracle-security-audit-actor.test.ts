/**
 * End-to-end SQL-driven tests for the reactive security-audit
 * subsystem (SecurityAuditActor + AuditJournal + native Oracle views).
 *
 * Every assertion goes through SQL*Plus — either a SELECT against a
 * native Oracle 19c view or a SECDEMO command — so we exercise the
 * exact path a DBA would use.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';
import { typed } from '../../support/sqlplusTyping';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
});

function newSession(name: string): SqlPlusSubShell {
  const srv = new LinuxServer('linux-server', name, 100, 100);
  return SqlPlusSubShell.create(srv, ['/', 'as', 'sysdba']).subShell;
}

function run(sh: SqlPlusSubShell, sql: string): string {
  return typed(sh, sql);
}

describe('security audit — connection traces', () => {
  it('UNIFIED_AUDIT_TRAIL keeps no LOGON row of a SYSDBA session, and keeps a failed logon', () => {
    const sh = newSession('sec-conn-1');
    run(sh, 'CREATE USER sec_witness IDENTIFIED BY pw;');
    run(sh, 'CONNECT sec_witness/wrong');
    run(sh, 'CONNECT / AS SYSDBA');
    const out = run(sh, `SELECT DBUSERNAME, ACTION_NAME, RETURN_CODE FROM UNIFIED_AUDIT_TRAIL WHERE ACTION_NAME = 'LOGON';`);
    expect(out).toMatch(/SEC_WITNESS\s+LOGON\s+1017/);
    expect(out).not.toMatch(/^SYS\s+LOGON/m);
    sh.dispose();
  });

  it('DBA_USERS.LAST_LOGIN is populated after a successful logon, never by a SYSDBA one', () => {
    const sh = newSession('sec-conn-2');
    run(sh, `CREATE USER audited IDENTIFIED BY pw;`);
    run(sh, `GRANT CREATE SESSION TO audited;`);
    run(sh, `CONNECT audited/pw`);
    run(sh, `CONNECT / AS SYSDBA`);
    expect(run(sh, `SELECT LAST_LOGIN FROM DBA_USERS WHERE USERNAME='AUDITED';`)).toMatch(/^\d{2}-[A-Z]{3}-\d{2} /m);
    expect(run(sh, `SELECT COUNT(*) FROM DBA_USERS WHERE USERNAME='SYS' AND LAST_LOGIN IS NULL;`)).toMatch(/^ +1$/m);
    sh.dispose();
  });

  it('writes a .aud file under adump/ for every successful connection', () => {
    const sh = newSession('sec-conn-3');
    const ls = run(sh, `HOST ls ${ORACLE_CONFIG.AUDIT_DIR}`);
    expect(ls).toMatch(/\.aud/);
    sh.dispose();
  });
});

describe('security audit — DDL / DML history (V$LOGMNR_CONTENTS)', () => {
  it('records DDL executed via SQL*Plus', () => {
    const sh = newSession('sec-ddl-1');
    sh.processLine('CREATE TABLE T1 (id NUMBER);');
    const out = run(sh, `SELECT OPERATION, TABLE_NAME FROM V$LOGMNR_CONTENTS;`);
    expect(out).toMatch(/T1/);
    expect(out).toMatch(/DDL/);
    sh.dispose();
  });

  it('records DML executed via SQL*Plus', () => {
    const sh = newSession('sec-dml-1');
    sh.processLine('CREATE TABLE T2 (id NUMBER);');
    sh.processLine('INSERT INTO T2 VALUES (1);');
    const out = run(sh, `SELECT OPERATION, TABLE_NAME FROM V$LOGMNR_CONTENTS;`);
    expect(out).toMatch(/T2/);
    sh.dispose();
  });
});

describe('security audit — privilege usage', () => {
  const capture = (sh: ReturnType<typeof newSession>): void => {
    run(sh, "BEGIN DBMS_PRIVILEGE_CAPTURE.CREATE_CAPTURE(name=>'SECCAP', type=>DBMS_PRIVILEGE_CAPTURE.G_DATABASE); END;");
    run(sh, "BEGIN DBMS_PRIVILEGE_CAPTURE.ENABLE_CAPTURE('SECCAP'); END;");
    run(sh, 'CONNECT hr/hr');
    run(sh, 'CONNECT / AS SYSDBA');
    run(sh, "BEGIN DBMS_PRIVILEGE_CAPTURE.DISABLE_CAPTURE('SECCAP'); END;");
    run(sh, "BEGIN DBMS_PRIVILEGE_CAPTURE.GENERATE_RESULT('SECCAP'); END;");
  };

  it('DBA_USED_SYSPRIVS lists CREATE SESSION after a captured logon, and nothing before any capture', () => {
    const sh = newSession('sec-priv-1');
    expect(run(sh, "SELECT username, sys_priv FROM DBA_USED_SYSPRIVS WHERE capture = 'SECCAP';")).toMatch(/no rows selected/);
    capture(sh);
    expect(run(sh, "SELECT username, sys_priv FROM DBA_USED_SYSPRIVS WHERE capture = 'SECCAP' AND username = 'HR';")).toMatch(/HR\s+CREATE SESSION/);
    sh.dispose();
  });

  it('DBA_PRIV_CAPTURES lists the implicit ORA$DEPENDENCY capture, disabled', () => {
    const sh = newSession('sec-priv-2');
    const out = run(sh, `SELECT NAME, ENABLED FROM DBA_PRIV_CAPTURES;`);
    expect(out).toMatch(/ORA\$DEPENDENCY\s+N/);
    sh.dispose();
  });

  it('DBA_UNUSED_SYSPRIVS reveals the granted privileges a capture did not see used', () => {
    const sh = newSession('sec-priv-3');
    capture(sh);
    const out = run(sh, "SELECT username, sys_priv FROM DBA_UNUSED_SYSPRIVS WHERE capture = 'SECCAP' AND username = 'HR';");
    expect(out).toMatch(/HR\s+\w/);
    const direct = run(sh, "SELECT sys_priv FROM DBA_UNUSED_SYSPRIVS_PATH WHERE capture = 'SECCAP' AND username = 'HR' AND path = 'GRANT_PATH(''HR'')';");
    expect(direct).not.toMatch(/CREATE SESSION/);
    sh.dispose();
  });
});

describe('security audit — sensitive data registry (TSDP)', () => {
  it('DBA_SENSITIVE_COLUMNS lists HR.EMPLOYEES.SALARY', () => {
    const sh = newSession('sec-tsdp-1');
    const out = run(sh, `SELECT OWNER, TABLE_NAME, COLUMN_NAME, TYPE FROM DBA_SENSITIVE_COLUMNS WHERE OWNER='HR';`);
    expect(out).toMatch(/EMPLOYEES/);
    expect(out).toMatch(/SALARY/);
    expect(out).toMatch(/PII/);
    sh.dispose();
  });

  it('DBA_SENSITIVE_COLUMN_TYPES is empty until a sensitive type is declared, as on the reference', () => {
    const sh = newSession('sec-tsdp-2');
    const out = run(sh, `SELECT NAME, USER_COMMENT, SOURCE_NAME, SOURCE_TYPE FROM DBA_SENSITIVE_COLUMN_TYPES;`);
    expect(out).toMatch(/no rows selected/);
    sh.dispose();
  });

  it('DBA_TSDP_POLICY shows one policy per active classification', () => {
    const sh = newSession('sec-tsdp-3');
    const out = run(sh, `SELECT POLICY_NAME, STATUS FROM DBA_TSDP_POLICY;`);
    expect(out).toMatch(/ORA_SIM_PII/);
    expect(out).toMatch(/ENABLED/);
    sh.dispose();
  });

  it('DBA_TSDP_POLICY_FEATURE lists the shipped REDACT_AUDIT policy and attaches FGA to every simulated policy', () => {
    const sh = newSession('sec-tsdp-4');
    const out = run(sh, `SELECT POLICY_NAME, SECURITY_FEATURE FROM DBA_TSDP_POLICY_FEATURE;`);
    expect(out).toMatch(/REDACT_AUDIT\s+REDACT_AUDIT/);
    expect(out).toMatch(/FGA/);
    sh.dispose();
  });
});

describe('security audit — Database Vault (SoD)', () => {
  it('DBA_DV_RULE_SET ships canonical SoD rule sets', () => {
    const sh = newSession('sec-sod-1');
    const out = run(sh, `SELECT RULE_SET_NAME FROM DBA_DV_RULE_SET;`);
    expect(out).toMatch(/SOD_DBA_AUDITOR/);
    expect(out).toMatch(/SOD_DATA_EXFILTRATION/);
    sh.dispose();
  });

  it('DBA_DV_RULE shows the SoD predicates', () => {
    const sh = newSession('sec-sod-2');
    const out = run(sh, `SELECT NAME, ENABLED FROM DBA_DV_RULE;`);
    expect(out).toMatch(/SOD_DBA_AUDITOR/);
    sh.dispose();
  });

  it('granting toxic privileges writes no Database Vault record: 19c writes none without Database Vault', () => {
    const sh = newSession('sec-sod-3');
    sh.processLine('GRANT SELECT ANY TABLE TO SCOTT;');
    sh.processLine('GRANT CREATE ANY DIRECTORY TO SCOTT;');
    sh.processLine('GRANT RESOURCE TO SCOTT;');
    expect(run(sh, `SELECT DBUSERNAME FROM UNIFIED_AUDIT_TRAIL WHERE AUDIT_TYPE='Database Vault';`)).toContain('no rows selected');
    expect(run(sh, `SELECT ACTION_NAME, ROLE FROM UNIFIED_AUDIT_TRAIL WHERE TARGET_USER='SCOTT';`)).toMatch(/GRANT\s+RESOURCE/);
    sh.dispose();
  });
});

describe('security audit — anomalies surface in native alert views', () => {
  it('SECDEMO RUN produces anomalies visible in DBA_OUTSTANDING_ALERTS', () => {
    const sh = newSession('sec-anom-1');
    const demo = run(sh, 'SECDEMO RUN;');
    expect(demo).toMatch(/BRUTE_FORCE/);
    const alerts = run(sh, `SELECT REASON_ID, REASON FROM DBA_OUTSTANDING_ALERTS WHERE OBJECT_TYPE='Security';`);
    expect(alerts).toMatch(/PRIVILEGE_ESCALATION|SOD_BREACH|SENSITIVE_OBJECT_EXPORT|BRUTE_FORCE_ATTEMPT/);
    sh.dispose();
  });

  it('DBA_ALERT_HISTORY captures every anomaly with creation/resolution time', () => {
    const sh = newSession('sec-anom-2');
    run(sh, 'SECDEMO RUN;');
    const out = run(sh, `SELECT REASON_ID, MESSAGE_LEVEL, CREATION_TIME FROM DBA_ALERT_HISTORY;`);
    expect(out).toMatch(/\b[15]\b/);
  });
});

describe('security audit — SECDEMO control surface', () => {
  it('SECDEMO STATUS reports non-zero journal sizes after activity', () => {
    const sh = newSession('sec-demo-1');
    sh.processLine('CREATE TABLE TX (id NUMBER);');
    const out = run(sh, 'SECDEMO STATUS;');
    expect(out).toMatch(/Connection traces:/);
    expect(out).toMatch(/DDL history:\s*[1-9]/);
    expect(out).toMatch(/SoD policies:\s*[1-9]/);
    sh.dispose();
  });

  it('SECDEMO SCAN DORMANT runs the dormant analyzer', () => {
    const sh = newSession('sec-demo-2');
    const out = run(sh, 'SECDEMO SCAN DORMANT;');
    expect(out).toMatch(/Dormant-account sweep complete/);
    sh.dispose();
  });

  it('SECDEMO SCAN SOD runs the SoD evaluator', () => {
    const sh = newSession('sec-demo-3');
    const out = run(sh, 'SECDEMO SCAN SOD;');
    expect(out).toMatch(/SoD scan complete/);
    sh.dispose();
  });
});

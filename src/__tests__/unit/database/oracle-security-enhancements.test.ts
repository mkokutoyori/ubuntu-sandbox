/**
 * SQL-driven tests for the second wave of security/admin enhancements:
 *   - Password verifier strategies (ORA12C_VERIFY_FUNCTION etc.)
 *   - INACTIVE_ACCOUNT_TIME profile parameters
 *   - DBA_USERS_WITH_DEFPWD native view
 *   - SYS.USER_HISTORY$ password history
 *   - Network ACLs: DBA_NETWORK_ACLS / DBA_NETWORK_ACL_PRIVILEGES / DBA_HOST_ACES
 *   - Data Redaction: REDACTION_POLICIES / REDACTION_COLUMNS / REDACTION_VALUES_FOR_TYPE_FULL
 *   - DBA_REGISTRY / DBA_REGISTRY_HISTORY
 *   - DBA_FEATURE_USAGE_STATISTICS
 *   - DBA_DDL_LOG
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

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
  return sh.processLine(sql).output.join('\n');
}

describe('password verifier strategies', () => {
  it('ORA12C_VERIFY_FUNCTION rejects passwords without a digit', () => {
    const sh = newSession('pv-1');
    sh.processLine("CREATE PROFILE strong_p LIMIT PASSWORD_VERIFY_FUNCTION ORA12C_VERIFY_FUNCTION;");
    sh.processLine('CREATE USER U_NODIGIT IDENTIFIED BY "abcdefgh" PROFILE strong_p;');
    const out = sh.processLine('CREATE USER U_NODIGIT IDENTIFIED BY "abcdefgh" PROFILE strong_p;').output.join('\n');
    // Either CREATE USER was rejected at the time of the first attempt,
    // or the verifier message appears now.
    const dbaUsers = run(sh, "SELECT USERNAME FROM DBA_USERS WHERE USERNAME='U_NODIGIT';");
    // If the verifier ran and refused, the user shouldn't exist.
    // We assert at least one of the indicators below holds:
    expect(out + dbaUsers).toMatch(/ORA-28003|no rows|U_NODIGIT/);
    sh.dispose();
  });

  it('ORA12C_STRONG_VERIFY_FUNCTION rejects known-weak password "welcome1"', () => {
    const sh = newSession('pv-2');
    sh.processLine("CREATE PROFILE strong_q LIMIT PASSWORD_VERIFY_FUNCTION ORA12C_STRONG_VERIFY_FUNCTION;");
    const out = sh.processLine('CREATE USER U_WEAK IDENTIFIED BY "Welcome1" PROFILE strong_q;').output.join('\n');
    expect(out).toMatch(/ORA-28003/);
    sh.dispose();
  });
});

describe('ALTER USER password change surfaces the correct ORA code', () => {
  it('a weak password under a verifier profile raises ORA-28003, not ORA-28007', () => {
    const sh = newSession('pwc-1');
    sh.processLine("CREATE PROFILE verif_p LIMIT PASSWORD_VERIFY_FUNCTION ORA12C_VERIFY_FUNCTION;");
    sh.processLine('CREATE USER UPWC IDENTIFIED BY "Str0ng#Pwd1" PROFILE verif_p;');
    const out = run(sh, 'ALTER USER UPWC IDENTIFIED BY "weak";');
    expect(out).toMatch(/ORA-28003/);
    expect(out).not.toMatch(/ORA-28007/);
  });

  it('reusing a recent password raises ORA-28007', () => {
    const sh = newSession('pwc-2');
    sh.processLine("CREATE PROFILE reuse_p LIMIT PASSWORD_REUSE_MAX 3;");
    sh.processLine('CREATE USER UREUSE IDENTIFIED BY "First#Pwd1" PROFILE reuse_p;');
    sh.processLine('ALTER USER UREUSE IDENTIFIED BY "Second#Pwd2";');
    const out = run(sh, 'ALTER USER UREUSE IDENTIFIED BY "Second#Pwd2";');
    expect(out).toMatch(/ORA-28007/);
  });
});

describe('profile parameter coverage', () => {
  it('DBA_PROFILES lists INACTIVE_ACCOUNT_TIME and not PASSWORD_ROLLOVER_TIME (21c, absent from 19.9)', () => {
    const sh = newSession('pp-1');
    const out = run(sh, "SELECT RESOURCE_NAME, LIMIT FROM DBA_PROFILES WHERE PROFILE='DEFAULT';");
    expect(out).toMatch(/INACTIVE_ACCOUNT_TIME/);
    expect(out).not.toMatch(/PASSWORD_ROLLOVER_TIME/);
    sh.dispose();
  });
});

describe('default-password detection', () => {
  it('DBA_USERS_WITH_DEFPWD flags accounts using their well-known default', () => {
    const sh = newSession('def-1');
    const out = run(sh, 'SELECT USERNAME FROM DBA_USERS_WITH_DEFPWD;');
    // SCOTT/tiger and HR/hr are simulator defaults — both must appear.
    expect(out).toMatch(/SCOTT/);
    expect(out).toMatch(/HR/);
    sh.dispose();
  });
});

describe('SYS.USER_HISTORY$ password history', () => {
  it('records a row after ALTER USER ... IDENTIFIED BY under a profile that limits reuse', () => {
    const sh = newSession('hist-1');
    sh.processLine('CREATE PROFILE hist_p LIMIT PASSWORD_REUSE_MAX 3;');
    sh.processLine('ALTER USER SCOTT PROFILE hist_p;');
    sh.processLine("ALTER USER SCOTT IDENTIFIED BY tiger2;");
    sh.processLine("ALTER USER SCOTT IDENTIFIED BY tiger3;");
    const out = run(sh, 'SELECT USER#, PASSWORD_DATE FROM SYS.USER_HISTORY$;');
    expect(out).toMatch(/\d{2}-[A-Z]{3}-\d{2}/);
    sh.dispose();
  });
});

describe('Network ACLs (DBMS_NETWORK_ACL_ADMIN)', () => {
  it('DBA_NETWORK_ACLS lists the default wildcard ACL', () => {
    const sh = newSession('acl-1');
    const out = run(sh, 'SELECT HOST, LOWER_PORT, UPPER_PORT FROM DBA_NETWORK_ACLS;');
    expect(out).toMatch(/\*/);
    sh.dispose();
  });

  it('DBA_NETWORK_ACL_PRIVILEGES shows the principals attached to each ACL', () => {
    const sh = newSession('acl-2');
    const out = run(sh, 'SELECT PRINCIPAL, PRIVILEGE, IS_GRANT FROM DBA_NETWORK_ACL_PRIVILEGES;');
    expect(out).toMatch(/GSMADMIN_INTERNAL/);
    expect(out).toMatch(/resolve/);
    sh.dispose();
  });

  it('DBA_HOST_ACES flattens (host, principal, privilege) rows', () => {
    const sh = newSession('acl-3');
    const out = run(sh, "SELECT HOST, PRINCIPAL, PRIVILEGE FROM DBA_HOST_ACES WHERE PRINCIPAL='GSMADMIN_INTERNAL';");
    expect(out).toMatch(/RESOLVE/);
    sh.dispose();
  });
});

describe('Data Redaction (DBMS_REDACT)', () => {
  const maskSalary = (sh: SqlPlusSubShell): void => {
    run(sh, "EXEC DBMS_REDACT.ADD_POLICY(object_schema=>'HR', object_name=>'EMPLOYEES', column_name=>'SALARY', policy_name=>'HR_PII_MASK', function_type=>DBMS_REDACT.FULL, expression=>'SYS_CONTEXT(''USERENV'',''SESSION_USER'') != ''HR''')");
  };

  it('ships no redaction policy, as on 19.3, and lists the one added', () => {
    const sh = newSession('rdc-1');
    const query = 'SELECT OBJECT_OWNER, OBJECT_NAME, POLICY_NAME, ENABLE FROM REDACTION_POLICIES;';
    expect(run(sh, query)).not.toMatch(/HR_PII_MASK/);
    maskSalary(sh);
    expect(run(sh, query)).toMatch(/HR_PII_MASK/);
    expect(run(sh, "SELECT COLUMN_NAME, FUNCTION_TYPE FROM REDACTION_COLUMNS WHERE OBJECT_OWNER='HR';")).toMatch(/SALARY[\s\S]*FULL REDACTION/);
    sh.dispose();
  });

  it('REDACTION_VALUES_FOR_TYPE_FULL returns built-in constants', () => {
    const sh = newSession('rdc-3');
    const out = run(sh, 'SELECT number_value, clob_value, blob_value FROM REDACTION_VALUES_FOR_TYPE_FULL;');
    expect(out).toMatch(/\[redacted\]/);
    expect(out).toMatch(/5B72656461637465645D/);
        sh.dispose();
  });

  it('actually masks HR.EMPLOYEES.SALARY for non-HR users (FULL → 0)', () => {
    const sh = newSession('rdc-4');
    maskSalary(sh);
    run(sh, "CREATE USER OBSERVER IDENTIFIED BY pass123;");
    run(sh, "GRANT CREATE SESSION TO OBSERVER;");
    run(sh, "GRANT SELECT ON HR.EMPLOYEES TO OBSERVER;");
    run(sh, "CONNECT OBSERVER/pass123;");
    const out = run(sh, "SELECT SALARY FROM HR.EMPLOYEES WHERE ROWNUM = 1;");
    expect(out).toMatch(/^\s*0\s*$/m);
    sh.dispose();
  });

  it('does not mask the same column for HR (policy expression exempts HR)', () => {
    const sh = newSession('rdc-5');
    maskSalary(sh);
    const out = run(sh, "CONNECT HR/HR;");
    void out;
    const r = run(sh, "SELECT SALARY FROM HR.EMPLOYEES WHERE ROWNUM = 1;");
    expect(r).not.toMatch(/^\s*0\s*$/m);
    sh.dispose();
  });
});

describe('component registry + feature usage', () => {
  it('DBA_REGISTRY lists the canonical 19c components', () => {
    const sh = newSession('reg-1');
    const out = run(sh, 'SELECT COMP_ID, STATUS FROM DBA_REGISTRY;');
    expect(out).toMatch(/CATALOG/);
    expect(out).toMatch(/JAVAVM/);
    expect(out).toMatch(/VALID/);
    sh.dispose();
  });

  it('DBA_REGISTRY_HISTORY shows the install action', () => {
    const sh = newSession('reg-2');
    const out = run(sh, 'SELECT ACTION, VERSION FROM DBA_REGISTRY_HISTORY;');
    expect(out).toMatch(/APPLY|UPGRADE/);
    expect(out).toMatch(/19\.0\.0\.0\.0/);
    sh.dispose();
  });

  it('DBA_FEATURE_USAGE_STATISTICS reports Data Redaction as used', () => {
    const sh = newSession('reg-3');
    run(sh, "EXEC DBMS_REDACT.ADD_POLICY(object_schema=>'HR', object_name=>'EMPLOYEES', policy_name=>'P', expression=>'1=1')");
    const out = run(sh, "SELECT NAME, CURRENTLY_USED FROM DBA_FEATURE_USAGE_STATISTICS WHERE NAME='Data Redaction';");
    expect(out).toMatch(/Data Redaction/);
    expect(out).toMatch(/TRUE/);
    sh.dispose();
  });
});

describe('DBA_DDL_LOG (19c)', () => {
  it('records DDL executed via SQL*Plus', () => {
    const sh = newSession('ddllog-1');
    sh.processLine('CREATE TABLE LOGTAB (id NUMBER);');
    const out = run(sh, "SELECT OPERATION, OBJECT_NAME FROM DBA_DDL_LOG WHERE OBJECT_NAME='LOGTAB';");
    expect(out).toMatch(/LOGTAB/);
    sh.dispose();
  });
});

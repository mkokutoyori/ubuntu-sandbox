/**
 * DBMS_PRIVILEGE_CAPTURE (privilege analysis) against a real Oracle. Reference: Oracle Database Free 23.26.4 (PDB FREEPDB1): the
 * same blocks and the same sessions typed in SQL*Plus. The expected values below are what that database answered:
 * ORA-47930/47931/47932/47933/47936/47937/47951 for the lifecycle errors, a capture records only while enabled, DBA_USED_* appear only
 * after GENERATE_RESULT, a ROLE capture sees the privileges used through its roles only, the unused privileges of a role are listed
 * with GRANT_PATH('<role>'), a re-generation replaces the result, a capture cannot be dropped while enabled.
 * Before the change DBMS_PRIVILEGE_CAPTURE did not exist and the views projected a fake always-on capture: 8 of the 9 cases fall (git stash). The one that
 * passes either way is the zero-count case 'ignores a privilege used through a direct grant', a refusal-type check; its witness is the case before it,
 * built in the same lab, which reads the positive row.
 * The last case is a variant of the real run (there CREATE VIEW was granted to the user directly and USED_ROLE was the user; here it comes through
 * a role and USED_ROLE is the role, which the role-capture run of the same database confirms).
 * Known difference: Oracle also records internal reads of SYS.DUAL through PUBLIC for the sessions it captures; the simulator records
 * only the privileges a statement checks, so the DATABASE capture of those rows is not compared.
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

const sysdba = (name: string) => {
  const shell = SqlPlusSubShell.create(new LinuxServer('linux-server', name, 100, 100), ['/', 'as', 'sysdba']).subShell;
  shell.processLine('SET FEEDBACK ON');
  return shell;
};
const run = (sh: ReturnType<typeof sysdba>, sql: string): string => typed(sh, sql);
const countIs = (out: string, n: number): boolean => new RegExp(`-+\\s*\\n\\s*${n}\\s*\\n`).test(out);
const capture = (action: string, args: string): string => `BEGIN DBMS_PRIVILEGE_CAPTURE.${action}(${args}); END;`;

function lab(name: string) {
  const sh = sysdba(name);
  run(sh, 'CREATE USER zzo IDENTIFIED BY "Aa1234";');
  run(sh, 'GRANT CREATE SESSION, CREATE TABLE, UNLIMITED TABLESPACE TO zzo;');
  run(sh, 'CREATE USER zzv IDENTIFIED BY "Aa1234";');
  run(sh, 'GRANT CREATE SESSION TO zzv;');
  run(sh, 'CREATE ROLE zzrole;');
  run(sh, 'GRANT SELECT ANY TABLE, CREATE VIEW TO zzrole;');
  run(sh, 'GRANT zzrole TO zzv;');
  run(sh, 'CREATE TABLE zzo.t1 (id NUMBER);');
  run(sh, 'GRANT SELECT ON zzo.t1 TO zzv;');
  return sh;
}

function roleCaptureRun(sh: ReturnType<typeof sysdba>): void {
  run(sh, capture('CREATE_CAPTURE', "name=>'ZZC1', type=>DBMS_PRIVILEGE_CAPTURE.G_ROLE, roles=>role_name_list('ZZROLE')"));
  run(sh, capture('ENABLE_CAPTURE', "'ZZC1', 'RUN1'"));
  run(sh, 'CONNECT zzv/Aa1234');
  run(sh, 'SELECT COUNT(*) FROM zzo.t1;');
  run(sh, 'CREATE VIEW zzv.v1 AS SELECT 1 x FROM zzo.t1;');
  run(sh, 'CONNECT / AS SYSDBA');
  run(sh, capture('DISABLE_CAPTURE', "'ZZC1'"));
  run(sh, capture('GENERATE_RESULT', "'ZZC1'"));
}

describe('DBMS_PRIVILEGE_CAPTURE against a real Oracle', () => {
  it('WITNESS: the implicit ORA$DEPENDENCY capture is listed and disabled', () => {
    const sh = sysdba('pc-0');
    expect(run(sh, "SELECT name, enabled FROM dba_priv_captures WHERE name = 'ORA$DEPENDENCY';")).toMatch(/ORA\$DEPENDENCY\s+N/);
    sh.dispose();
  });

  it('a capture named twice is refused with ORA-47930, a missing one with ORA-47931', () => {
    const sh = sysdba('pc-1');
    run(sh, capture('CREATE_CAPTURE', "name=>'ZZC1', type=>DBMS_PRIVILEGE_CAPTURE.G_DATABASE"));
    expect(run(sh, capture('CREATE_CAPTURE', "name=>'ZZC1', type=>DBMS_PRIVILEGE_CAPTURE.G_DATABASE"))).toContain('ORA-47930');
    for (const action of ['ENABLE_CAPTURE', 'DISABLE_CAPTURE', 'GENERATE_RESULT', 'DROP_CAPTURE']) {
      expect(run(sh, capture(action, "'NOPE'"))).toContain('ORA-47931');
    }
    sh.dispose();
  });

  it('the parameters are validated: type ORA-47951, condition ORA-47951, roles on a database capture ORA-47937, unknown role ORA-01919', () => {
    const sh = sysdba('pc-2');
    expect(run(sh, capture('CREATE_CAPTURE', "name=>'ZZC9', type=>99"))).toContain('ORA-47951');
    expect(run(sh, capture('CREATE_CAPTURE', "name=>'ZZC9', type=>DBMS_PRIVILEGE_CAPTURE.G_CONTEXT"))).toContain('ORA-47951');
    expect(run(sh, capture('CREATE_CAPTURE', "name=>'ZZC9', type=>DBMS_PRIVILEGE_CAPTURE.G_DATABASE, roles=>role_name_list('DBA')"))).toContain('ORA-47937');
    expect(run(sh, capture('CREATE_CAPTURE', "name=>'ZZC9', type=>DBMS_PRIVILEGE_CAPTURE.G_ROLE, roles=>role_name_list('NOROLE')"))).toContain('ORA-01919');
    sh.dispose();
  });

  it('the lifecycle errors: enabled twice 47933, disabled twice 47936, generated while enabled 47932, dropped while enabled 47932', () => {
    const sh = sysdba('pc-3');
    run(sh, capture('CREATE_CAPTURE', "name=>'ZZC1', type=>DBMS_PRIVILEGE_CAPTURE.G_DATABASE"));
    run(sh, capture('ENABLE_CAPTURE', "'ZZC1'"));
    expect(run(sh, capture('ENABLE_CAPTURE', "'ZZC1'"))).toContain('ORA-47933');
    expect(run(sh, capture('GENERATE_RESULT', "'ZZC1'"))).toContain('ORA-47932');
    expect(run(sh, capture('DROP_CAPTURE', "'ZZC1'"))).toContain('ORA-47932');
    run(sh, capture('DISABLE_CAPTURE', "'ZZC1'"));
    expect(run(sh, capture('DISABLE_CAPTURE', "'ZZC1'"))).toContain('ORA-47936');
    expect(run(sh, capture('DROP_CAPTURE', "'ZZC1'"))).not.toMatch(/ORA-/);
    sh.dispose();
  });

  it('a role capture lists the privilege used through the role and its GRANT_PATH', () => {
    const sh = lab('pc-4');
    roleCaptureRun(sh);
    const used = run(sh, "SELECT username, used_role, sys_priv FROM dba_used_sysprivs WHERE capture = 'ZZC1';");
    expect(used).toMatch(/ZZV\s+ZZROLE\s+CREATE VIEW/);
    expect(used).toMatch(/1 row selected/);
    expect(run(sh, "SELECT path FROM dba_used_sysprivs_path WHERE capture = 'ZZC1';")).toContain("GRANT_PATH('ZZV', 'ZZROLE')");
    sh.dispose();
  });

  it('a role capture ignores a privilege used through a direct grant', () => {
    const sh = lab('pc-5');
    roleCaptureRun(sh);
    expect(countIs(run(sh, "SELECT COUNT(*) FROM dba_used_objprivs WHERE capture = 'ZZC1';"), 0)).toBe(true);
    sh.dispose();
  });

  it('the unused privileges of the role are listed with the role path, after a generation only', () => {
    const sh = lab('pc-6');
    run(sh, capture('CREATE_CAPTURE', "name=>'ZZC1', type=>DBMS_PRIVILEGE_CAPTURE.G_ROLE, roles=>role_name_list('ZZROLE')"));
    expect(countIs(run(sh, "SELECT COUNT(*) FROM dba_unused_sysprivs WHERE capture = 'ZZC1';"), 0)).toBe(true);
    run(sh, capture('ENABLE_CAPTURE', "'ZZC1'"));
    run(sh, capture('DISABLE_CAPTURE', "'ZZC1'"));
    run(sh, capture('GENERATE_RESULT', "'ZZC1'"));
    const unused = run(sh, "SELECT rolename, sys_priv FROM dba_unused_sysprivs WHERE capture = 'ZZC1' ORDER BY 2;");
    expect(unused).toMatch(/ZZROLE\s+CREATE VIEW/);
    expect(unused).toMatch(/ZZROLE\s+SELECT ANY TABLE/);
    expect(run(sh, "SELECT path FROM dba_unused_privs WHERE capture = 'ZZC1' AND sys_priv = 'SELECT ANY TABLE';")).toContain("GRANT_PATH('ZZROLE')");
    sh.dispose();
  });

  it('a second generation replaces the result and a dropped capture takes its result with it', () => {
    const sh = lab('pc-7');
    roleCaptureRun(sh);
    run(sh, capture('GENERATE_RESULT', "'ZZC1'"));
    expect(countIs(run(sh, "SELECT COUNT(*) FROM dba_used_privs WHERE capture = 'ZZC1';"), 1)).toBe(true);
    run(sh, capture('DROP_CAPTURE', "'ZZC1'"));
    expect(countIs(run(sh, "SELECT COUNT(*) FROM dba_used_privs WHERE capture = 'ZZC1';"), 0)).toBe(true);
    expect(countIs(run(sh, "SELECT COUNT(*) FROM dba_priv_captures WHERE name = 'ZZC1';"), 0)).toBe(true);
    sh.dispose();
  });

  it('a database capture records the system privileges and the object privilege a user exercised, once enabled only', () => {
    const sh = lab('pc-8');
    run(sh, capture('CREATE_CAPTURE', "name=>'ZZC1', type=>DBMS_PRIVILEGE_CAPTURE.G_DATABASE"));
    run(sh, 'CONNECT zzv/Aa1234');
    run(sh, 'SELECT COUNT(*) FROM zzo.t1;');
    run(sh, 'CONNECT / AS SYSDBA');
    run(sh, capture('ENABLE_CAPTURE', "'ZZC1'"));
    run(sh, 'CONNECT zzv/Aa1234');
    run(sh, 'CREATE VIEW zzv.v1 AS SELECT 1 x FROM zzo.t1;');
    run(sh, 'SELECT COUNT(*) FROM zzo.t1;');
    run(sh, 'CONNECT / AS SYSDBA');
    run(sh, capture('DISABLE_CAPTURE', "'ZZC1'"));
    run(sh, capture('GENERATE_RESULT', "'ZZC1'"));
    const sys = run(sh, "SELECT used_role, sys_priv FROM dba_used_sysprivs WHERE capture = 'ZZC1' AND username = 'ZZV' ORDER BY 2;");
    expect(sys).toMatch(/ZZROLE\s+CREATE VIEW/);
    expect(sys).toMatch(/ZZV\s+CREATE SESSION/);
    expect(run(sh, "SELECT used_role, obj_priv, object_owner, object_name FROM dba_used_objprivs WHERE capture = 'ZZC1' AND username = 'ZZV' AND object_name = 'T1';")).toMatch(/ZZV\s+SELECT\s+ZZO\s+T1/);
    sh.dispose();
  });
});

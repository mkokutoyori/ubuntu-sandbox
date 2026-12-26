/**
 * What a privilege received through a role is worth in a stored unit, a view and a privilege analysis, measured on Oracle 19.3 (container
 * ora19, scripts r27/r28/r29): a named PL/SQL unit, AUTHID CURRENT_USER included, compiles with roles disabled (PL/SQL: ORA-00942, or
 * ORA-01031 when another privilege on the table was granted directly); CREATE VIEW over a table reached through a role answers ORA-01031;
 * an anonymous block and a plain SELECT keep the roles. ROLE_TAB_PRIVS lists the column grants. DBA_UNUSED_SYSPRIVS names only the accounts
 * seen by a G_CONTEXT capture, leaves ROLENAME empty for them, names the captured role itself in a G_ROLE capture, and is free of doubles.
 * A table out of reach is ORA-00942, except for the holder of one of sixteen ANY privileges (script r31), who reads ORA-01031.
 * Without the fix 8 of the 10 cases fall. Two pass either way: the WITNESS, which proves that the role does open the table, so the
 * refusals of the other cases come from the unit and not from the lab, and the CREATE ANY VIEW line, a non-regression of ORA-00942.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { typed } from '../../support/sqlplusTyping';

let shell: ReturnType<typeof SqlPlusSubShell.create>['subShell'];
const run = (sql: string): string => typed(shell, sql);

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
  shell = SqlPlusSubShell.create(new LinuxServer('linux-server', 'roles', 100, 100), ['/', 'as', 'sysdba']).subShell;
  for (const line of [
    'SET FEEDBACK ON', 'CREATE USER zh IDENTIFIED BY zh QUOTA 1M ON users;', 'CREATE TABLE zh.clients (a NUMBER, nom VARCHAR2(9), courriel VARCHAR2(9));',
    'CREATE ROLE zrec;', 'GRANT SELECT, INSERT, UPDATE (nom, courriel) ON zh.clients TO zrec;',
    'CREATE USER zl IDENTIFIED BY zl;', 'GRANT CREATE SESSION, CREATE PROCEDURE, CREATE VIEW, zrec TO zl;', 'CONNECT zl/zl',
  ]) run(line);
});

const PROCEDURE = (rights: string): string =>
  `CREATE OR REPLACE PROCEDURE p ${rights} IS n NUMBER; BEGIN SELECT COUNT(*) INTO n FROM zh.clients; END;`;

function capture(type: string, extra: string): void {
  run('CONNECT / AS SYSDBA');
  run(`EXEC DBMS_PRIVILEGE_CAPTURE.CREATE_CAPTURE(name=>'C1', type=>DBMS_PRIVILEGE_CAPTURE.${type}, ${extra})`);
  run("EXEC DBMS_PRIVILEGE_CAPTURE.ENABLE_CAPTURE('C1')");
  run('CONNECT zl/zl');
  run('CONNECT / AS SYSDBA');
  run("EXEC DBMS_PRIVILEGE_CAPTURE.DISABLE_CAPTURE('C1')");
  run("EXEC DBMS_PRIVILEGE_CAPTURE.GENERATE_RESULT('C1')");
}

describe('a privilege received through a role, as measured on 19.3', () => {
  it('WITNESS: opens the table to a SELECT and to an anonymous block', () => {
    expect(run('SELECT COUNT(*) FROM zh.clients;')).toMatch(/^\s+0$/m);
    expect(run('DECLARE n NUMBER; BEGIN SELECT COUNT(*) INTO n FROM zh.clients; END;')).toContain('PL/SQL procedure successfully completed.');
  });

  it.each(['', 'AUTHID CURRENT_USER'])('is ignored when a procedure is compiled (%s)', (rights) => {
    expect(run(PROCEDURE(rights))).toContain('Warning: Procedure created with compilation errors.');
    expect(run('SHOW ERRORS')).toContain('PL/SQL: ORA-00942: table or view does not exist');
  });

  it('answers ORA-01031 at compilation when another privilege was granted directly', () => {
    run('CONNECT / AS SYSDBA');
    run('GRANT UPDATE ON zh.clients TO zl;');
    run('CONNECT zl/zl');
    run(PROCEDURE(''));
    expect(run('SHOW ERRORS')).toContain('PL/SQL: ORA-01031: insufficient privileges');
    expect(run('CREATE OR REPLACE PROCEDURE q IS BEGIN UPDATE zh.clients SET a = 1; END;')).toContain('Procedure created.');
  });

  it('does not let a view be created', () => {
    expect(run('CREATE OR REPLACE VIEW v AS SELECT * FROM zh.clients;')).toContain('ORA-01031: insufficient privileges');
  });

  it('is listed column by column in ROLE_TAB_PRIVS', () => {
    run('CONNECT / AS SYSDBA');
    const listed = run("SELECT column_name || ':' || privilege AS droit FROM role_tab_privs WHERE role = 'ZREC' ORDER BY 1;");
    expect(listed).toMatch(/:INSERT[\s\S]*:SELECT[\s\S]*COURRIEL:UPDATE[\s\S]*NOM:UPDATE/);
  });

  it('is reported unused for the accounts a context capture saw, without a role name', () => {
    capture('G_CONTEXT', "condition=>'SYS_CONTEXT(''USERENV'',''SESSION_USER'')=''ZL'''");
    const unused = run("SELECT username || ':' || rolename || ':' || sys_priv AS droit FROM dba_unused_sysprivs WHERE capture = 'C1' ORDER BY 1;");
    expect(unused).toMatch(/ZL::CREATE PROCEDURE\s+ZL::CREATE VIEW/);
    expect(unused).toContain('2 rows selected.');
  });

  it('is reported under the captured role, even when an inner role carries it', () => {
    run('CONNECT / AS SYSDBA');
    for (const line of ['CREATE ROLE zouter;', 'GRANT zrec TO zouter;', 'GRANT CREATE TABLE TO zrec;']) run(line);
    capture('G_ROLE', "roles=>role_name_list('ZOUTER')");
    expect(run("SELECT rolename || ':' || sys_priv AS droit FROM dba_unused_sysprivs WHERE capture = 'C1';")).toMatch(/^ZOUTER:CREATE TABLE$/m);
  });

  it.each([['CREATE ANY TABLE', 'ORA-01031'], ['CREATE ANY VIEW', 'ORA-00942']])('WITH %s: a table out of reach answers %s', (privilege, code) => {
    run('CONNECT / AS SYSDBA');
    run('REVOKE zrec FROM zl;');
    run(`GRANT ${privilege} TO zl;`);
    run('CONNECT zl/zl');
    expect(run('SELECT COUNT(*) FROM zh.clients;')).toContain(code);
  });
});

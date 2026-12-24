/*
 * Measured on the 19.3 container (utlpwdmg.sql, DBA_SOURCE of the shipped functions, a site function, REPLACE, NO AUTHENTICATION).
 * Before: the shipped functions followed invented rules with the reason glued to ORA-28003, a site function was stored and never called,
 * a missing or ill-typed one was accepted, REPLACE was parsed and ignored, ALTER USER ... NO AUTHENTICATION was refused,
 * @?/rdbms/admin/utlpwdmg.sql did not open and DBA_USERS_WITH_DEFPWD listed SYS and SYSTEM for a password that is not in DEFAULT_PWD$.
 * SQL*Plus had no PASSWORD command. 10 of 11 cases fail before; the witness (no function, any password) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { createSQLPlusSession, resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});

const sql = async (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 120 pagesize 60\n${lines.join('\n')}\nEXIT\nEOF`);
const REFUSED = 'ORA-28003: password verification for the specified password failed';

async function reasons(verifier: string, attempts: readonly (readonly [string, string])[]): Promise<string[]> {
  const out = await sql(`CREATE PROFILE zp LIMIT PASSWORD_VERIFY_FUNCTION ${verifier};`,
    ...attempts.map(([user, password]) => `CREATE USER ${user} IDENTIFIED BY "${password}" PROFILE zp;`));
  return out.split('\n').flatMap((line, index, all) => (line === REFUSED ? [all[index + 1].trimEnd()] : line === 'User created.' ? ['created'] : []));
}

describe('password verification on 19.3', () => {
  it('ORA12C_VERIFY_FUNCTION states its reason on a second line', async () => {
    expect(await reasons('ora12c_verify_function', [
      ['zr', 'court'], ['zr', '12345678#'], ['zr', 'aaaaaaa#'], ['zr', 'Abcdefgh1'], ['zr', 'zr-montagne-2026'], ['zr', 'rz-montagne-2026'],
      ['zr', 'ORCL-montagne-2026'], ['zr', 'Oracle-montagne-2026'], ['zr', 'Abcdefgh1#'],
    ])).toEqual([
      'ORA-20000: password length less than 8 bytes', 'ORA-20000: password must contain 1 or more letters', 'ORA-20000: password must contain 1 or more digits',
      'ORA-20000: password must contain 1 or more special characters', 'ORA-20000: password contains the user name', 'ORA-20000: password contains the user name in reverse',
      'ORA-20000: password contains the server name', 'ORA-20000: password too simple', 'created',
    ]);
  });
  it('the strong and STIG functions count each kind of character', async () => {
    expect(await reasons('ora12c_strong_verify_function', [['zr', 'aaaaaaa#'], ['zr', 'aaaaaaaaa#'], ['zr', 'AAaaaaaaa#'], ['zr', 'AAaaaa22aa#']])).toEqual([
      'ORA-20000: password length less than 9 bytes', 'ORA-20000: password must contain 2 or more uppercase characters',
      'ORA-20000: password must contain 2 or more digits', 'ORA-20000: password must contain 2 or more special characters',
    ]);
  });
  it('the 11g function keeps its own list and numbers', async () => {
    expect(await reasons('verify_function_11g', [['zr', 'abcdefgh'], ['zr', 'abcdefg1'], ['zorgueil', 'zorgueil1'], ['zorgueil', 'oracle12'], ['zorgueil', 'ocsid123']])).toEqual([
      'ORA-20000: password must contain 1 or more digits', 'ORA-20006: Password too simple', 'ORA-20005: Password same as or similar to username',
      'ORA-20006: Password too simple', 'created',
    ]);
  });
  it('a site function decides, and its own error follows ORA-28003', async () => {
    const out = await sql(
      'CREATE OR REPLACE FUNCTION zf(username VARCHAR2, password VARCHAR2, old_password VARCHAR2) RETURN BOOLEAN IS', 'BEGIN',
      "  IF LENGTH(password) < 12 THEN raise_application_error(-20001, 'Douze caracteres au moins'); END IF;",
      "  IF INSTR(LOWER(password), 'sapin') > 0 THEN RETURN FALSE; END IF;", '  RETURN TRUE;', 'END;', '/',
      'CREATE PROFILE zp LIMIT PASSWORD_VERIFY_FUNCTION zf;',
      'CREATE USER zq IDENTIFIED BY court PROFILE zp;', 'CREATE USER zq IDENTIFIED BY "sapinsapinsapin" PROFILE zp;', 'CREATE USER zq IDENTIFIED BY "montagne-2026" PROFILE zp;',
      'DROP FUNCTION zf;', 'CREATE USER zr IDENTIFIED BY "montagne-2026" PROFILE zp;');
    expect(out).toContain(`${REFUSED}\nORA-20001: Douze caracteres au moins\n`);
    expect(out).toContain(`${REFUSED}\n\n`);
    expect(out.match(/^User created\.$/gm)).toHaveLength(1);
    expect(out).toContain('ORA-07443: function for password verification not found');
  });
  it('a missing or ill-typed function is refused by CREATE PROFILE', async () => {
    const out = await sql('CREATE PROFILE zp LIMIT PASSWORD_VERIFY_FUNCTION zorglub;',
      'CREATE OR REPLACE FUNCTION zbad(a VARCHAR2) RETURN NUMBER IS BEGIN RETURN 1; END;', '/', 'CREATE PROFILE zp LIMIT PASSWORD_VERIFY_FUNCTION zbad;');
    expect(out).toContain('ORA-07443: function ZORGLUB not found');
    expect(out).toContain('ORA-28004: invalid argument for function specified in PASSWORD_VERIFY_FUNCTION ZBAD');
  });
  it('a user states the old password, which is compared', async () => {
    const out = await sql('CREATE PROFILE zp LIMIT PASSWORD_VERIFY_FUNCTION ora12c_verify_function;',
      'CREATE USER zk IDENTIFIED BY "Abcdefgh1#" PROFILE zp;', 'GRANT CREATE SESSION TO zk;', 'CONNECT zk/"Abcdefgh1#"',
      'ALTER USER zk IDENTIFIED BY "Abcdefgh2#";', 'ALTER USER zk IDENTIFIED BY "Zorglub-7-xyz" REPLACE "faux";',
      'ALTER USER zk IDENTIFIED BY "Abcdefgh2#" REPLACE "Abcdefgh1#";', 'ALTER USER zk IDENTIFIED BY "Zorglub-7-xyz" REPLACE "Abcdefgh1#";');
    expect(out).toContain('ORA-28221: REPLACE not specified');
    expect(out).toContain('ORA-28008: invalid old password');
    expect(out).toContain('ORA-20000: new password should differ from the old password by three or more characters');
    expect(out.match(/^User altered\.$/gm)).toHaveLength(1);
  });
  it('NO AUTHENTICATION closes the password door', async () => {
    const out = await sql('CREATE USER zn IDENTIFIED BY zn;', 'GRANT CREATE SESSION TO zn;', 'ALTER USER zn NO AUTHENTICATION;', 'CONNECT zn/zn', 'CONNECT / AS SYSDBA',
      "SELECT authentication_type, account_status, password_versions FROM dba_users WHERE username = 'ZN';");
    expect(out).toContain('ORA-01017');
    expect(out).toMatch(/^NONE\s+OPEN\s*$/m);
  });
  it('utlpwdmg.sql opens from the Oracle home and arms the DEFAULT profile', async () => {
    const out = await sql('@?/rdbms/admin/utlpwdmg.sql', "SELECT limit FROM dba_profiles WHERE profile = 'DEFAULT' AND resource_name IN ('PASSWORD_LIFE_TIME', 'PASSWORD_VERIFY_FUNCTION');",
      '@?/rdbms/admin/nexiste');
    expect(out).toMatch(/^Profile altered\.$/m);
    expect(out).toMatch(/^180$/m);
    expect(out).toMatch(/^ORA12C_VERIFY_FUNCTION$/m);
    expect(out).toMatch(/SP2-0310: unable to open file "\/u01\/.*\/rdbms\/admin\/nexiste\.sql"/);
  });
  it('only a password of DEFAULT_PWD$ is reported', async () => {
    const out = await sql('CREATE USER oe IDENTIFIED BY oe;', 'CREATE USER bi IDENTIFIED BY bi;', 'SELECT username FROM dba_users_with_defpwd;');
    expect(out).toMatch(/^OE$/m);
    expect(out).not.toMatch(/^(BI|SYS|SYSTEM)$/m);
  });
  it('PASSWORD asks without echo, and a here-document has nobody to answer', async () => {
    const out = await sql('PASSWORD', 'x', 'PASSWORD zl', 'CONNECT /NOLOG');
    expect(out).toContain("Changing password for SYS\nOld password: \nNew password: \nRetype new password: \nERROR:\nORA-00988: missing or invalid password(s)\n\n\nPassword unchanged\n");
    expect(out).toContain("Changing password for zl\nNew password: \nRetype new password: \nERROR:");
    const session = createSQLPlusSession(server.id, ['/', 'as', 'sysdba']).session;
    const typed = (...lines: string[]) => lines.flatMap(line => session.processLine(line).output);
    typed('CREATE USER zl IDENTIFIED BY compta;', 'CREATE USER zm IDENTIFIED BY zm;', 'GRANT CREATE SESSION TO zl;');
    expect(typed('password zl', 'abc', 'abd')).toEqual(['Changing password for zl', 'SP2-0650: New passwords do not match', 'Password unchanged']);
    expect(typed('password zl', 'neuf', 'neuf')).toEqual(['Changing password for zl', 'Password changed']);
    expect(typed('password zorglub', 'a', 'a')).toEqual(['Changing password for zorglub', 'ERROR:', 'ORA-01017: invalid username/password; logon denied', '', '', 'Password unchanged']);
    expect(typed('connect zl/neuf', 'password', 'faux', 'y', 'y').slice(-6)).toEqual(['Changing password for ZL', 'ERROR:', 'ORA-28008: invalid old password', '', '', 'Password unchanged']);
    expect(typed('passw', 'neuf', 'y', 'y')).toEqual(['Changing password for ZL', 'Password changed']);
    expect(typed('password zm', 'a', 'a')).toContain('ORA-01031: insufficient privileges');
  });
  it('witness: without a function any password is taken', async () => {
    expect(await sql('CREATE USER zr IDENTIFIED BY a;')).toContain('User created.');
  });
});

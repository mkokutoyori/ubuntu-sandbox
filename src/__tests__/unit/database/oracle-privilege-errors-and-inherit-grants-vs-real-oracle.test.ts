/**
 * Batteries b30/b33/b34/b36 against Oracle Database Free 23.26.4 (docker): CREATE USER grants INHERIT PRIVILEGES on the user to PUBLIC (DBA_TAB_PRIVS, USER_TAB_PRIVS_MADE, USER_TAB_PRIVS; gone with DROP USER), USER_TAB_PRIVS lists the grants the user receives,
 * makes or owns, an object seen through another privilege answers ORA-41900 (missing READ/INSERT/UPDATE/DELETE/COMMENT privilege) with the caret under the table name instead of ORA-01031 (kept for TRUNCATE/DROP/GRANT... with a caret under the table),
 * a role unknown to a user without GRANT ANY ROLE is ORA-01924, SET ROLE with an unknown role is ORA-01924 with its catalogue wording and a caret under the role, ORA-01750 and ORA-00990 carry a caret. A PL/SQL statement keeps its closing semicolon in the error echo (not pinned here).
 * Discrimination (git stash -- src/database): 8 of 9 cases fail before; the witness (the lab is built and a grantee reads the table) passes either way.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\n+/g, '\n').replace(/virtual column\nexpression/, 'virtual column expression');


const lab = [
  'create user c##z_a identified by "Abcd#1234" quota unlimited on users;', 'create user c##z_b identified by "Abcd#1234";', 'grant create session, create table to c##z_a;', 'grant create session to c##z_b;',
  'connect c##z_a/"Abcd#1234"', 'create table t (id number, v varchar2(10));', 'insert into t values (1,\'a\');', 'commit;', 'grant insert on t to c##z_b;', 'connect c##z_b/"Abcd#1234"',
];

describe('privilege errors and INHERIT PRIVILEGES grants', () => {
  it('WITNESS: the grantee can insert', async () => {
    expect(await sql(...lab, "insert into c##z_a.t values (2,'b');")).toContain('1 row created.');
  });
  it('CREATE USER grants INHERIT PRIVILEGES to PUBLIC, DROP USER removes it', async () => {
    const out = await sql('create user c##z_a identified by "Abcd#1234";', "select 'X'||grantee||'|'||owner||'|'||table_name||'|'||grantor||'|'||type||'X' from dba_tab_privs where privilege='INHERIT PRIVILEGES' and table_name='C##Z_A';",
      'drop user c##z_a;', "select 'X'||count(*)||'X' from dba_tab_privs where table_name='C##Z_A';");
    expect(out).toContain('XPUBLIC|SYS|C##Z_A|C##Z_A|USERX');
    expect(out).toContain('X0X');
  });
  it('USER_TAB_PRIVS lists what the user receives', async () => {
    const out = await sql(...lab, "select 'X'||owner||'|'||table_name||'|'||privilege||'X' from user_tab_privs order by 1;");
    expect(out).toContain('XC##Z_A|T|INSERTX');
    expect(out).toContain('XSYS|C##Z_B|INHERIT PRIVILEGESX');
  });
  it('a select without the privilege is ORA-41900 under the table name', async () => {
    const statement = 'select * from c##z_a.t';
    expect(await sql(...lab, `${statement};`)).toContain(`${statement}\n${' '.repeat(statement.indexOf('.t') + 1)}*\nERROR at line 1:\nORA-41900: missing READ privilege on "C##Z_A"."T"`);
  });
  it('update and delete name their privilege', async () => {
    const out = await sql(...lab, "update c##z_a.t set v='x';", 'delete from c##z_a.t;');
    expect(out).toContain('ORA-41900: missing UPDATE privilege on "C##Z_A"."T"');
    expect(out).toContain('ORA-41900: missing DELETE privilege on "C##Z_A"."T"');
  });
  it('TRUNCATE stays ORA-01031 with a caret under the table', async () => {
    const statement = 'truncate table c##z_a.t';
    expect(await sql(...lab, `${statement};`)).toContain(`${statement}\n${' '.repeat(statement.indexOf('.t') + 1)}*\nERROR at line 1:\nORA-01031: insufficient privileges`);
  });
  it('SET ROLE with an unknown role is ORA-01924 with a caret under the role', async () => {
    expect(await sql(...lab, 'set role nope;')).toContain('set role nope\n         *\nERROR at line 1:\nORA-01924: Role "NOPE" not granted or does not exist.');
  });
  it('GRANT of an unknown role by a user without GRANT ANY ROLE is ORA-01924', async () => {
    expect(await sql(...lab, 'grant nope to c##z_a;')).toContain('ORA-01924: Role "NOPE" not granted or does not exist.');
  });
  it('REVOKE of a column privilege is ORA-01750 with a caret under the parenthesis', async () => {
    const statement = 'revoke update (v) on c##z_a.t from c##z_b';
    expect(await sql(...lab, `${statement};`)).toContain(`${statement}\n${' '.repeat(statement.indexOf('('))}*\nERROR at line 1:\nORA-01750`);
  });
});

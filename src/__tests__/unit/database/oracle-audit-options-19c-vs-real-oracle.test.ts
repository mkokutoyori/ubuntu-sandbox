/**
 * AUDIT / NOAUDIT measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), batteries b94-b100: an unknown option is ORA-00956 "missing or invalid auditing option" (caret under it), an object verb without ON is ORA-00969 (caret under the next word), auditing CREATE X also records CREATE ANY X, ALL expands to the 35 statement options and ALL PRIVILEGES to 235 privileges, NOAUDIT ALL leaves the privileges, SESSION is stored as CREATE SESSION, SYSTEM_PRIVILEGE_MAP has the 257 rows of 19c and a 23ai-only privilege (CREATE DOMAIN) is ORA-00990.
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before; the witness (AUDIT CREATE TABLE is accepted) passes either way.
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



const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\n${lines.join('\n')}\nEXIT\nEOF`);
const withUser = (...lines: string[]) => sql('create user c##z_u identified by x;', ...lines);
const count = (out: string) => Number(/^\s*(\d+)\s*$/m.exec(out)?.[1]);

describe('AUDIT options vs a real Oracle 19c', () => {
  it('witness: AUDIT CREATE TABLE is accepted', async () => {
    expect(await withUser('audit create table by c##z_u;')).toContain('Audit succeeded.');
  });
  it('an unknown option is ORA-00956 with the caret under it', async () => {
    expect(await sql('audit nope;')).toContain('audit nope\n      *\nERROR at line 1:\nORA-00956: missing or invalid auditing option');
  });
  it('an object verb without ON is ORA-00969 at the next word', async () => {
    expect(await sql('audit select nope;')).toContain('audit select nope\n             *\nERROR at line 1:\nORA-00969: missing ON keyword');
    expect(await sql('audit table nope;')).toContain('ORA-00933: SQL command not properly ended');
  });
  it('AUDIT CREATE VIEW also records CREATE ANY VIEW and NOAUDIT removes both', async () => {
    const out = await withUser('audit create view by c##z_u;', "select count(*) from dba_priv_audit_opts where user_name='C##Z_U';", 'noaudit create view by c##z_u;', "select count(*) from dba_priv_audit_opts where user_name='C##Z_U';");
    expect([...out.matchAll(/^\s*(\d+)\s*$/gm)].map(m => Number(m[1]))).toEqual([2, 0]);
  });
  it('AUDIT ALL records the 35 statement options, NOAUDIT ALL keeps the privileges', async () => {
    const out = await withUser('audit create view by c##z_u;', 'audit all by c##z_u;', "select count(*) from dba_stmt_audit_opts where user_name='C##Z_U';", 'noaudit all by c##z_u;', "select audit_option from dba_stmt_audit_opts where user_name='C##Z_U' order by 1;");
    expect(out).toContain('37');
    expect(out).toContain('CREATE ANY VIEW');
    expect(out).not.toContain('ALTER SYSTEM');
  });
  it('AUDIT SESSION is stored as CREATE SESSION', async () => {
    const out = await withUser('audit session by c##z_u;', "select audit_option from dba_stmt_audit_opts where user_name='C##Z_U';");
    expect(out).toContain('CREATE SESSION');
  });
  it('SYSTEM_PRIVILEGE_MAP has the 257 rows of 19c', async () => {
    expect(count(await sql('select count(*) from system_privilege_map;'))).toBe(257);
  });
  it('a 23ai-only privilege is refused', async () => {
    expect(await withUser('grant create domain to c##z_u;')).toContain('ORA-00990: missing or invalid privilege');
  });
});

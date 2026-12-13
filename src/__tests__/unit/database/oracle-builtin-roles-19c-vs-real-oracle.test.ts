/**
 * Built-in roles measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b101: the grants of the Oracle-maintained roles were the ones captured on Oracle Free 23ai (RESOURCE had CREATE VIEW, CREATE SYNONYM and the 23ai property-graph and analytic-view privileges; DBA held 287 privileges). They are now the 19c ones: RESOURCE holds 8 privileges, CONNECT 2, DBA 235 and 17 roles, and the role list is the 89 roles of the 19c dictionary.
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; the witness (CONNECT holds CREATE SESSION) passes either way.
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
const number = (out: string) => Number(/^\s*(\d+)\s*$/m.exec(out)?.[1]);

describe('built-in roles vs a real Oracle 19c', () => {
  it('witness: CONNECT holds CREATE SESSION', async () => {
    expect(await sql("select privilege from dba_sys_privs where grantee='CONNECT';")).toContain('CREATE SESSION');
  });
  it('RESOURCE holds the 8 privileges of 19c', async () => {
    expect(number(await sql("select count(*) from dba_sys_privs where grantee='RESOURCE';"))).toBe(8);
    expect(await sql("select privilege from dba_sys_privs where grantee='RESOURCE';")).not.toContain('CREATE VIEW');
  });
  it('DBA holds 235 privileges and 17 roles', async () => {
    expect(number(await sql("select count(*) from dba_sys_privs where grantee='DBA';"))).toBe(235);
    expect(number(await sql("select count(*) from dba_role_privs where grantee='DBA';"))).toBe(17);
  });
  it('SYS holds 235 privileges', async () => {
    expect(number(await sql("select count(*) from dba_sys_privs where grantee='SYS';"))).toBe(235);
  });
  it('a 23ai-only role is not listed', async () => {
    expect(await sql("select role from dba_roles where role in ('GRAPH_ADMINISTRATOR','DB_DEVELOPER_ROLE','SQL_FIREWALL_ADMIN');")).toContain('no rows selected');
  });
});

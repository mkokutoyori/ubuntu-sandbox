/*
 * Measured on Oracle 19c (19.9, q301-q303): DBSNMP ships with AUTHENTICATION_TYPE NONE, no PASSWORD_CHANGE_DATE and no
 * EXPIRY_DATE (the simulator gave it a password); DBA_USERS_WITH_DEFPWD.PRODUCT is NULL for the accounts it lists
 * (the simulator printed YES). 2 of 3 cases fail before; the witness (SYS keeps a password) passes either way.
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


const sql = async (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

describe('shipped accounts', () => {
  it('witness: SYS authenticates by password', async () => {
    expect(await sql("select authentication_type from dba_users where username = 'SYS';")).toContain('PASSWORD');
  });
  it('DBSNMP has no password', async () => {
    const out = await sql("select authentication_type||'|'||nvl(to_char(expiry_date),'-')||'|'||nvl(to_char(password_change_date),'-') from dba_users where username = 'DBSNMP';");
    expect(out).toContain('NONE|-|-');
  });
  it('PRODUCT is null', async () => {
    expect(await sql('select count(*) from dba_users_with_defpwd where product is not null;')).toMatch(/^\s+0$/m);
  });
});

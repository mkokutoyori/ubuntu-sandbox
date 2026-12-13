/**
 * Oracle-maintained accounts measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b108: DBA_USERS lists 36 ORACLE_MAINTAINED accounts (ANONYMOUS, CTXSYS, XDB, WMSYS, GSMUSER, SYSBACKUP…), all LOCKED (ANONYMOUS, CTXSYS and XS$NULL EXPIRED & LOCKED), DBSNMP included; the simulator listed 3.
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; the witness (SYS is OPEN) passes either way.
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

describe('Oracle-maintained accounts', () => {
  it('lists XDB, WMSYS and CTXSYS as maintained', async () => {
    const out = await sql("select username from dba_users where oracle_maintained = 'Y' and username in ('XDB','WMSYS','CTXSYS') order by 1;");
    expect(out).toContain('CTXSYS');
    expect(out).toContain('WMSYS');
    expect(out).toContain('XDB');
  });
  it('counts 36 maintained accounts', async () => {
    expect(await sql("select count(*) from dba_users where oracle_maintained = 'Y';")).toMatch(/\b36\b/);
  });
  it('locks DBSNMP', async () => {
    expect(await sql("select account_status from dba_users where username = 'DBSNMP';")).toContain('LOCKED');
  });
  it('shows CTXSYS as expired and locked', async () => {
    expect(await sql("select account_status from dba_users where username = 'CTXSYS';")).toContain('EXPIRED & LOCKED');
  });
  it('witness: SYS is open', async () => {
    expect(await sql("select account_status from dba_users where username = 'SYS';")).toMatch(/\bOPEN\b/);
  });
});

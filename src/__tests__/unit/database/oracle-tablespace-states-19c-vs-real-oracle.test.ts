/**
 * Tablespace states measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b109: the datafiles of SYSTEM report ONLINE_STATUS / STATUS 'SYSTEM', DATABASE_PROPERTIES carries DEFAULT_TBS_TYPE = SMALLFILE, taking a READ ONLY tablespace OFFLINE or ONLINE leaves it READ ONLY, and RESIZE of a datafile of a read-only tablespace is refused with ORA-02495.
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; the witness (a read-write tablespace resizes) passes either way.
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

describe('tablespace states', () => {
  it('reports SYSTEM datafiles as SYSTEM', async () => {
    expect(await sql("select online_status from dba_data_files where tablespace_name = 'SYSTEM';")).toContain('SYSTEM');
    expect(await sql("select status from v$datafile where name like '%system01%';")).toContain('SYSTEM');
  });
  it('carries DEFAULT_TBS_TYPE', async () => {
    expect(await sql("select property_value from database_properties where property_name = 'DEFAULT_TBS_TYPE';")).toContain('SMALLFILE');
  });
  it('keeps READ ONLY through OFFLINE and ONLINE', async () => {
    const out = await sql(
      "create tablespace c##z_ts datafile '/tmp/c##z_ts01.dbf' size 5m;",
      'alter tablespace c##z_ts read only;',
      'alter tablespace c##z_ts offline;',
      "select status from dba_tablespaces where tablespace_name = 'C##Z_TS';",
      'alter tablespace c##z_ts online;',
      "select status from dba_tablespaces where tablespace_name = 'C##Z_TS';",
    );
    expect(out).not.toContain('OFFLINE\n');
    expect(out.match(/READ ONLY/g)?.length).toBe(2);
  });
  it('refuses a resize in a read-only tablespace', async () => {
    const out = await sql(
      "create tablespace c##z_ts datafile '/tmp/c##z_ts01.dbf' size 5m;",
      'alter tablespace c##z_ts read only;',
      "alter database datafile '/tmp/c##z_ts01.dbf' resize 10m;",
    );
    expect(out).toContain('ORA-02495: cannot resize file /tmp/c##z_ts01.dbf, tablespace C##Z_TS is read only');
  });
  it('witness: a read-write tablespace resizes', async () => {
    const out = await sql(
      "create tablespace c##z_ts datafile '/tmp/c##z_ts01.dbf' size 5m;",
      "alter database datafile '/tmp/c##z_ts01.dbf' resize 10m;",
    );
    expect(out).toContain('Database altered.');
  });
});

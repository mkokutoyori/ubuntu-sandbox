/**
 * Columns of dictionary relations measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), batteries b45/b46: an unknown column of a dictionary view or synonym (TAB) is resolved before the query runs and ORA-00904 names the last one (TABLETYPE),
 * DESC TAB shows TNAME NOT NULL and DESC CAT TABLE_NAME NOT NULL.
 * Discrimination (git stash -- src/database): 3 of 4 cases fail before; the witness (a valid column list) passes either way.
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

const lab = (...lines: string[]) => sql('set linesize 200', 'create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', ...lines);

describe('19c dictionary relations', () => {
  it('WITNESS: valid TAB columns', async () => {
    expect(await lab('select tname, tabtype from tab;')).toContain('no rows selected');
  });
  it('the last unknown column of TAB is named', async () => {
    expect(await lab('select table_name, tabletype from tab;')).toContain(`select table_name, tabletype from tab\n${' '.repeat(19)}*\nERROR at line 1:\nORA-00904: "TABLETYPE": invalid identifier`);
  });
  it('DESC TAB marks TNAME NOT NULL', async () => {
    expect(await lab('desc tab')).toMatch(/TNAME\s+NOT NULL VARCHAR2\(128\)/);
  });
  it('DESC CAT marks TABLE_NAME NOT NULL', async () => {
    expect(await lab('desc cat')).toMatch(/TABLE_NAME\s+NOT NULL VARCHAR2\(128\)/);
  });
});

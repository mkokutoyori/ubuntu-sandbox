/**
 * NOT NULL columns of the dictionary views against Oracle Database Free 23.26.4 (docker): DESCRIBE of USER_TABLES and the other DBA_ / ALL_ / USER_ views marks the columns Oracle declares NOT NULL (TABLE_NAME of USER_TABLES, OWNER of DBA_TABLES,
 * 879 columns of 309 views, views/realNotNullColumns.json, measured from DBA_TAB_COLUMNS); the simulator printed none.
 * Discrimination (git stash -- src/database): 3 of 4 cases fail before; the witness (a nullable column) passes either way.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nSET LINESIZE 200\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');

describe('NOT NULL columns of dictionary views', () => {
  it('WITNESS: a nullable column carries no NOT NULL', async () => {
    expect(flat(await sql('DESC user_tables'))).toMatch(/TABLESPACE_NAME VARCHAR2\(30\)/);
  });
  it('USER_TABLES.TABLE_NAME is NOT NULL', async () => {
    expect(flat(await sql('DESC user_tables'))).toMatch(/TABLE_NAME NOT NULL VARCHAR2\(128\)/);
  });
  it('DBA_TABLES.OWNER and TABLE_NAME are NOT NULL', async () => {
    const out = flat(await sql('DESC dba_tables'));
    expect(out).toMatch(/OWNER NOT NULL VARCHAR2\(128\)/);
    expect(out).toMatch(/TABLE_NAME NOT NULL VARCHAR2\(128\)/);
  });
  it('DBA_USERS.USERNAME is NOT NULL', async () => {
    expect(flat(await sql('DESC dba_users'))).toMatch(/USERNAME NOT NULL VARCHAR2\(128\)/);
  });
});

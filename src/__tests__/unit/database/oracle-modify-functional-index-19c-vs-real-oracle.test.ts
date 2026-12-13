/**
 * ALTER TABLE MODIFY of a column covered by a functional or descending index against a real Oracle 19.9 (non-CDB ORCLCDB): ORA-30556
 * whenever the column is in a DESC index key or inside an index expression (upper(m)), even for a mere widening; a column in a plain
 * index (k) and one only touched by NOT NULL are modified normally. 2 of 4 fail before; the plain-index and NOT NULL cases are witnesses.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);
const setup = 'create user c##z_t identified by x quota unlimited on users;\ngrant create session, create table to c##z_t;\nconnect c##z_t/x\ncreate table t (n varchar2(20), m varchar2(20), k number);\ncreate index i on t (n desc);\ncreate index j on t (upper(m));\ncreate index l on t (k);';

describe('MODIFY and functional indexes as 19c', () => {
  it('refuses a column in a DESC index with ORA-30556', async () => {
    expect(await sql(setup, 'alter table t modify (n varchar2(30));')).toContain('ORA-30556');
  });
  it('refuses a column inside an index expression with ORA-30556', async () => {
    expect(await sql(setup, 'alter table t modify (m varchar2(30));')).toContain('ORA-30556');
  });
  it('witness: a column of a plain index is widened', async () => {
    const out = await sql(setup, 'alter table t modify (k number(10));');
    expect(out).toContain('Table altered.');
    expect(out).not.toContain('ORA-30556');
  });
  it('witness: NOT NULL on an indexed column is allowed', async () => {
    expect(await sql(setup, 'alter table t modify (n not null);')).not.toContain('ORA-30556');
  });
});

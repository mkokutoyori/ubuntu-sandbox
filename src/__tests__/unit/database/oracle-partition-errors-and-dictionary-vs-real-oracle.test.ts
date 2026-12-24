/**
 * Partition errors and dictionary against Oracle Database Free 23.26.4 (docker), b98 battery: the caret of ORA-02149 (DROP PARTITION) and ORA-14074 (ADD PARTITION below the last bound) sits on the partition name,
 * the caret of ORA-14400 (insert with no partition for the key) on the table name; HIGH_VALUE of USER_TAB_PARTITIONS and USER_TAB_SUBPARTITIONS is a LONG.
 * Discrimination (git stash -- src/database): 5 of 6 cases fail before; the witness (the ORA-02149 message) passes either way.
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
const flat = (text: string) => text.replace(/\s+/g, ' ');
const caretLine = (out: string, echoed: string) => { const lines = out.split('\n'); return lines[lines.indexOf(echoed) + 1]; };
const TABLE = 'CREATE TABLE z_pt (id NUMBER, d DATE) PARTITION BY RANGE (d) (PARTITION p1 VALUES LESS THAN (DATE \'2024-01-01\'), PARTITION p2 VALUES LESS THAN (DATE \'2025-01-01\'));';

describe('partition errors and dictionary', () => {
  it('WITNESS: ORA-02149 message', async () => {
    expect(await sql(TABLE, 'ALTER TABLE z_pt DROP PARTITION p9;')).toContain('ORA-02149: Specified partition does not exist');
  });
  it('ORA-02149 caret on the partition name', async () => {
    const out = await sql(TABLE, 'ALTER TABLE z_pt DROP PARTITION p9;');
    expect(caretLine(out, 'ALTER TABLE z_pt DROP PARTITION p9')).toBe(`${' '.repeat(32)}*`);
  });
  it('ORA-14074 caret on the partition name', async () => {
    const out = await sql(TABLE, "ALTER TABLE z_pt ADD PARTITION px VALUES LESS THAN (DATE '2020-01-01');");
    expect(caretLine(out, "ALTER TABLE z_pt ADD PARTITION px VALUES LESS THAN (DATE '2020-01-01')")).toBe(`${' '.repeat(31)}*`);
  });
  it('ORA-14400 caret on the table name', async () => {
    const out = await sql("CREATE TABLE z_lt (id NUMBER, r VARCHAR2(5)) PARTITION BY LIST (r) (PARTITION pa VALUES ('A'));", "INSERT INTO z_lt VALUES (1, 'Z');");
    expect(caretLine(out, "INSERT INTO z_lt VALUES (1, 'Z')")).toBe(`${' '.repeat(12)}*`);
  });
  it('HIGH_VALUE of USER_TAB_PARTITIONS is a LONG', async () => {
    expect(await sql('DESC user_tab_partitions')).toMatch(/HIGH_VALUE\s+LONG/);
  });
  it('HIGH_VALUE of USER_TAB_SUBPARTITIONS is a LONG', async () => {
    expect(await sql('DESC user_tab_subpartitions')).toMatch(/HIGH_VALUE\s+LONG/);
  });
});

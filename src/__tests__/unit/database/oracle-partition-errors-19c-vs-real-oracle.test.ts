/**
 * Partition errors against a real Oracle 19.9 (non-CDB ORCLCDB): ORA-02149 carets sit under the partition name for EXCHANGE, TRUNCATE,
 * RENAME, SPLIT, MERGE, MODIFY, MOVE and for PARTITION (px) in INSERT/DELETE; MODIFY PARTITION of a missing partition is refused (the
 * simulator swallowed the whole clause); ORA-00942 of EXCHANGE … WITH TABLE points at the table; a NULL key into an interval-partitioned
 * table is ORA-14300, not ORA-14400. 9 of 11 fail before; the existing-partition MODIFY and the DROP caret are witnesses.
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
const setup = 'create user c##z_t identified by x quota unlimited on users;\ngrant create session, create table to c##z_t;\nconnect c##z_t/x\ncreate table a (id number, d date) partition by range (d) (partition p0 values less than (date \'2024-01-01\'), partition p1 values less than (date \'2025-01-01\'));\ncreate table e (id number, d date);';

const caretColumn = (out: string, statement: string): number => {
  const lines = out.split('\n');
  const at = lines.findIndex(line => line.startsWith(statement));
  return lines[at + 1].indexOf('*');
};

describe('partition errors as 19c', () => {
  const cases: [string, string, number][] = [
    ['exchange', 'alter table a exchange partition px with table e', 'alter table a exchange partition '.length],
    ['truncate', 'alter table a truncate partition px', 'alter table a truncate partition '.length],
    ['rename', 'alter table a rename partition px to py', 'alter table a rename partition '.length],
    ['split', "alter table a split partition px at (date '2023-01-01') into (partition pa, partition pb)", 'alter table a split partition '.length],
    ['merge', 'alter table a merge partitions px, p1 into partition pm', 'alter table a merge partitions '.length],
    ['modify', 'alter table a modify partition px read only', 'alter table a modify partition '.length],
    ['insert', 'insert into a partition (px) values (1, sysdate)', 'insert into a partition ('.length],
  ];
  for (const [label, statement, column] of cases) {
    it(`${label}: ORA-02149 with the caret under the partition name`, async () => {
      const out = await sql(setup, `${statement};`);
      expect(out).toContain('ORA-02149');
      expect(caretColumn(out, statement)).toBe(column);
    });
  }
  it('witness: DROP PARTITION caret', async () => {
    const out = await sql(setup, 'alter table a drop partition px;');
    expect(caretColumn(out, 'alter table a drop partition px')).toBe('alter table a drop partition '.length);
  });
  it('witness: MODIFY PARTITION of an existing partition succeeds', async () => {
    expect(await sql(setup, 'alter table a modify partition p0 read only;')).toContain('Table altered.');
  });
  it('EXCHANGE … WITH TABLE of a missing table is ORA-00942 at the table name', async () => {
    const out = await sql(setup, 'alter table a exchange partition p0 with table nope;');
    expect(out).toContain('ORA-00942');
    expect(caretColumn(out, 'alter table a exchange')).toBe('alter table a exchange partition p0 with table '.length);
  });
  it('a NULL key into an interval-partitioned table is ORA-14300', async () => {
    const out = await sql(setup, "create table i (d date) partition by range (d) interval (numtoyminterval(1,'MONTH')) (partition p0 values less than (date '2024-01-01'));", 'insert into i values (null);');
    expect(out).toContain('ORA-14300');
  });
});

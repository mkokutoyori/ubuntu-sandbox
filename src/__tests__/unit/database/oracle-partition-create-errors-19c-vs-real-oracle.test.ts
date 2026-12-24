/**
 * Partitioning errors (measured on Oracle 19c, ora19, battery b208): a partition key column that is not a column is ORA-14030 (the
 * simulator created the table), PARTITIONS 0 is ORA-14152, ORA-14037 names the partition whose bound is too high (the earlier one,
 * "A" for a=10 followed by b=5), and the carets sit under the offending name, number or column; dropping the only partition
 * (ORA-14083) puts the caret under the partition name. 4 of 5 cases fail before; the witness (valid RANGE table) passes either way.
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

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table, create view to c##z_t;', 'connect c##z_t/x', ...lines);

const caretUnder = (out: string, start: string, word: string) => {
  const lines = out.split('\n');
  const at = lines.findIndex(line => line.startsWith(start));
  return [lines[at + 1].indexOf('*'), lines[at].lastIndexOf(word.replace(';', ''))];
};

const user = () => sql('CREATE USER c##z_t IDENTIFIED BY x QUOTA UNLIMITED ON users;');

describe('partitioning errors', () => {
  it('witness: a valid RANGE table is created', async () => {
    await user();
    expect(await sql('CREATE TABLE c##z_t.zr (id NUMBER) PARTITION BY RANGE (id) (PARTITION a VALUES LESS THAN (10), PARTITION b VALUES LESS THAN (20));')).toContain('Table created.');
  });
  it('ORA-14037 names the earlier partition, caret under it', async () => {
    await user();
    const out = await sql('CREATE TABLE c##z_t.zbad (id NUMBER) PARTITION BY RANGE (id) (PARTITION a VALUES LESS THAN (10), PARTITION b VALUES LESS THAN (5));');
    expect(out).toContain('ORA-14037: partition bound of partition "A" is too high');
    const [caret, word] = caretUnder(out, 'CREATE TABLE', 'a VALUES');
    expect(caret).toBe(word);
  });
  it('ORA-14030 for a missing partition key column', async () => {
    await user();
    const out = await sql('CREATE TABLE c##z_t.zbad (id NUMBER) PARTITION BY RANGE (nosuch) (PARTITION a VALUES LESS THAN (10));');
    expect(out).toContain('ORA-14030');
    const [caret, word] = caretUnder(out, 'CREATE TABLE', 'nosuch');
    expect(caret).toBe(word);
  });
  it('ORA-14152 for PARTITIONS 0, caret under the number', async () => {
    await user();
    const out = await sql('CREATE TABLE c##z_t.zbad (id NUMBER) PARTITION BY HASH (id) PARTITIONS 0;');
    expect(out).toContain('ORA-14152');
    const [caret, word] = caretUnder(out, 'CREATE TABLE', '0;');
    expect(caret).toBe(word);
    expect(await sql('SELECT COUNT(*) FROM dba_tables WHERE table_name = \'ZBAD\';')).toMatch(/^\s*0\s*$/m);
  });
  it('ORA-14083 dropping the only partition, caret under its name', async () => {
    await user();
    await sql('CREATE TABLE c##z_t.zr (id NUMBER) PARTITION BY RANGE (id) (PARTITION a VALUES LESS THAN (10));');
    const out = await sql('ALTER TABLE c##z_t.zr DROP PARTITION a;');
    expect(out).toContain('ORA-14083');
    const [caret, word] = caretUnder(out, 'ALTER TABLE', 'a;');
    expect(caret).toBe(word);
  });
});

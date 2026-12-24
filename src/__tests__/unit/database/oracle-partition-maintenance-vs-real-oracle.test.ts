/**
 * Partition maintenance against Oracle Database Free 23.26.4 (docker), one script on both sides: `ALTER TABLE ... EXCHANGE PARTITION` was swallowed whole by the parser (a no-op that answered `Table altered.` even for
 * a partition that does not exist) - it now swaps the rows with the plain table, refuses a missing partition (ORA-02149), a partitioned or differently shaped table (ORA-14095/14096/14097) and a row outside the
 * bounds unless `WITHOUT VALIDATION` (ORA-14099); `UPDATE INDEXES` was swallowed too, and DROP/TRUNCATE/SPLIT/MERGE/MOVE/EXCHANGE of a partition left the global indexes usable where Oracle marks them UNUSABLE unless
 * `UPDATE INDEXES` is given (DML on a table with an unusable unique index is ORA-01502, DELETE included); ADD PARTITION to a LIST table with a DEFAULT partition is ORA-14323; `CREATE INDEX ... GLOBAL` was a syntax
 * error; a refused update of a partition key (ORA-14402) created the interval partition of its target before failing.
 * Not closed (TODO.md): EXCHANGE SUBPARTITION and GLOBAL PARTITION BY indexes, local index partitions turning UNUSABLE after SPLIT/MERGE, the check of the other table's indexes and constraints (ORA-14098).
 * Discrimination (git stash -- src/database): 8 of 10 cases fail before; two pass either way: the witness (a partition dropped with UPDATE INDEXES keeps the index usable) and the non-unique global index (skipped by DML before and after).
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nSET FEEDBACK ON\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const RANGE = [
  'CREATE TABLE pr (id NUMBER, d DATE) PARTITION BY RANGE (d) (PARTITION p1 VALUES LESS THAN (DATE \'2024-01-01\'), PARTITION p2 VALUES LESS THAN (DATE \'2025-01-01\'));',
  "INSERT INTO pr VALUES (1, DATE '2023-06-01');", "INSERT INTO pr VALUES (2, DATE '2024-06-01');", 'COMMIT;',
  'CREATE UNIQUE INDEX pr_u ON pr (id);',
];

describe('EXCHANGE PARTITION', () => {
  it('swaps the rows of the partition and of the table', async () => {
    const out = flat(await sql(...RANGE, 'CREATE TABLE sw (id NUMBER, d DATE);', "INSERT INTO sw VALUES (9, DATE '2023-01-01');", 'ALTER TABLE pr EXCHANGE PARTITION p1 WITH TABLE sw;', 'SELECT id FROM pr ORDER BY 1;', 'SELECT id FROM sw;'));
    expect(out).toContain('ID ---------- 2 9');
    expect(out).toMatch(/ID -+ 1 1 row selected\.$|ID -+ 1 1 row selected\./);
  });
  it('a partition that does not exist is ORA-02149', async () => {
    expect(await sql(...RANGE, 'CREATE TABLE sw (id NUMBER, d DATE);', 'ALTER TABLE pr EXCHANGE PARTITION nothere WITH TABLE sw;')).toContain('ORA-02149: Specified partition does not exist');
  });
  it('a different shape is ORA-14096 and ORA-14097', async () => {
    const out = flat(await sql(...RANGE, 'CREATE TABLE two (id NUMBER);', 'CREATE TABLE ty (id VARCHAR2(5), d DATE);', 'ALTER TABLE pr EXCHANGE PARTITION p1 WITH TABLE two;', 'ALTER TABLE pr EXCHANGE PARTITION p1 WITH TABLE ty;'));
    expect(out).toContain('ORA-14096: tables in ALTER TABLE EXCHANGE PARTITION must have the same number of columns');
    expect(out).toContain('ORA-14097: column type or size mismatch in ALTER TABLE EXCHANGE PARTITION');
  });
  it('a row outside the bounds is ORA-14099 unless WITHOUT VALIDATION', async () => {
    const lab = [...RANGE, 'CREATE TABLE sw (id NUMBER, d DATE);', "INSERT INTO sw VALUES (9, DATE '2030-01-01');"];
    expect(await sql(...lab, 'ALTER TABLE pr EXCHANGE PARTITION p1 WITH TABLE sw;')).toContain('ORA-14099: all rows in table do not qualify for specified partition');
    expect(await sql(...lab, 'ALTER TABLE pr EXCHANGE PARTITION p1 WITH TABLE sw WITHOUT VALIDATION;')).not.toContain('ORA-14099');
  });
});

describe('global indexes after partition maintenance', () => {
  it('witness: with UPDATE INDEXES the unique index stays usable', async () => {
    const out = await sql(...RANGE, 'ALTER TABLE pr DROP PARTITION p1 UPDATE INDEXES;', 'INSERT INTO pr VALUES (3, DATE \'2024-07-01\');');
    expect(out).not.toContain('ORA-01502');
  });
  it('DROP PARTITION makes the global unique index UNUSABLE and DML fails with ORA-01502', async () => {
    const out = await sql(...RANGE, 'ALTER TABLE pr DROP PARTITION p1;', "SELECT status FROM user_indexes WHERE index_name = 'PR_U';", "INSERT INTO pr VALUES (3, DATE '2024-07-01');", 'DELETE FROM pr WHERE id = 2;');
    expect(flat(out)).toContain('UNUSABLE');
    expect(out.match(/ORA-01502: index 'SYS.PR_U' or partition of such index is in unusable state/g)).toHaveLength(2);
  });
  it('a non-unique global index is skipped by DML', async () => {
    const out = await sql(...RANGE.slice(0, 4), 'CREATE INDEX pr_n ON pr (id);', 'ALTER TABLE pr TRUNCATE PARTITION p1;', 'INSERT INTO pr VALUES (3, DATE \'2024-07-01\');');
    expect(out).not.toContain('ORA-01502');
  });
});

describe('other partition rules', () => {
  it('ADD PARTITION to a LIST table with a DEFAULT partition is ORA-14323', async () => {
    expect(await sql("CREATE TABLE pl (c VARCHAR2(2)) PARTITION BY LIST (c) (PARTITION a VALUES ('A'), PARTITION d VALUES (DEFAULT));", "ALTER TABLE pl ADD PARTITION e VALUES ('E');")).toContain('ORA-14323: cannot add partition when DEFAULT partition exists');
  });
  it('CREATE INDEX ... GLOBAL is accepted', async () => {
    expect(flat(await sql(...RANGE.slice(0, 4), 'CREATE INDEX pr_g ON pr (id) GLOBAL;'))).toContain('Index created.');
  });
  it('a refused partition key update does not create the interval partition', async () => {
    const out = flat(await sql("CREATE TABLE pi (id NUMBER, d DATE) PARTITION BY RANGE (d) INTERVAL (NUMTOYMINTERVAL(1, 'MONTH')) (PARTITION p0 VALUES LESS THAN (DATE '2024-01-01'));", "INSERT INTO pi VALUES (1, DATE '2023-05-01');", "UPDATE pi SET d = DATE '2030-01-01' WHERE id = 1;", "SELECT COUNT(*) FROM user_tab_partitions WHERE table_name = 'PI';"));
    expect(out).toContain('ORA-14402');
    expect(out).toContain('COUNT(*) ---------- 1');
  });
});

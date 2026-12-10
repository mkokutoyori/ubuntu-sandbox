/**
 * Partitioning against Oracle Database Free 23.26.4 (docker), one script on both sides: hash partitions named SYS_Pn without duplicates, ALTER TABLE ADD PARTITION / COALESCE PARTITION on hash tables
 * (ORA-14261, ORA-14018, ORA-14259, ORA-14285), DBA_INDEXES.PARTITIONED of a local index, and composite partitioning (SUBPARTITION BY HASH/LIST/RANGE, SUBPARTITIONS n, SUBPARTITION TEMPLATE, explicit subpartitions):
 * routing, SELECT ... SUBPARTITION (name), TRUNCATE / DROP / RENAME SUBPARTITION (ORA-14206 on hash), the composite ORA-14400 key, DBA_TAB_PARTITIONS.COMPOSITE, DBA_TAB_SUBPARTITIONS, DBA_PART_TABLES,
 * DBA_SUBPART_KEY_COLUMNS, DBA_IND_SUBPARTITIONS, USER_OBJECTS (TABLE SUBPARTITION) and the subpartition segments of DBA_SEGMENTS.
 * Discrimination (git stash -- src/database): every case except the witness fails before the fix (the subpartition clause was swallowed, ADD / COALESCE were parse errors).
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
const ddl = [
  'CREATE TABLE zp.a (id NUMBER, r NUMBER) PARTITION BY RANGE (id) SUBPARTITION BY HASH (r) SUBPARTITIONS 2 (PARTITION p1 VALUES LESS THAN (10), PARTITION p2 VALUES LESS THAN (MAXVALUE));',
  "CREATE TABLE zp.b (id NUMBER, r VARCHAR2(5)) PARTITION BY RANGE (id) SUBPARTITION BY LIST (r) SUBPARTITION TEMPLATE (SUBPARTITION se VALUES ('E'), SUBPARTITION so VALUES (DEFAULT)) (PARTITION p1 VALUES LESS THAN (10), PARTITION p2 VALUES LESS THAN (20));",
  "CREATE TABLE zp.c (id NUMBER, r VARCHAR2(5)) PARTITION BY LIST (r) SUBPARTITION BY RANGE (id) (PARTITION pe VALUES ('E') (SUBPARTITION pe_lo VALUES LESS THAN (10), SUBPARTITION pe_hi VALUES LESS THAN (MAXVALUE)), PARTITION po VALUES (DEFAULT) (SUBPARTITION po_all VALUES LESS THAN (MAXVALUE)));",
];

describe('hash partitions', () => {
  beforeEach(async () => { await sql('CREATE USER zp IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;'); });
  it('witness: a hash table has the requested number of partitions', async () => {
    expect(flat(await sql('CREATE TABLE zp.h (id NUMBER) PARTITION BY HASH (id) PARTITIONS 4;', "SELECT COUNT(*) c FROM dba_tab_partitions WHERE table_owner = 'ZP';"))).toMatch(/C -+ 4/);
  });
  it('names the partitions SYS_Pn without repeating a name', async () => {
    expect(flat(await sql('CREATE TABLE zp.h (id NUMBER) PARTITION BY HASH (id) PARTITIONS 4;', "SELECT COUNT(DISTINCT partition_name) c FROM dba_tab_partitions WHERE table_owner = 'ZP';"))).toMatch(/C -+ 4/);
  });
  it('adds and coalesces a hash partition', async () => {
    await sql('CREATE TABLE zp.h (id NUMBER) PARTITION BY HASH (id) PARTITIONS 2;');
    expect(await sql('ALTER TABLE zp.h ADD PARTITION p_new;')).toContain('Table altered.');
    expect(flat(await sql("SELECT COUNT(*) c FROM dba_tab_partitions WHERE table_owner = 'ZP';"))).toMatch(/C -+ 3/);
    expect(await sql('ALTER TABLE zp.h COALESCE PARTITION;')).toContain('Table altered.');
    expect(flat(await sql("SELECT COUNT(*) c FROM dba_tab_partitions WHERE table_owner = 'ZP';"))).toMatch(/C -+ 2/);
  });
  it('refuses ADD / COALESCE out of place', async () => {
    await sql('CREATE TABLE zp.h (id NUMBER) PARTITION BY HASH (id) PARTITIONS 1;', 'CREATE TABLE zp.r (id NUMBER) PARTITION BY RANGE (id) (PARTITION p1 VALUES LESS THAN (10));');
    expect(await sql('ALTER TABLE zp.h ADD PARTITION VALUES LESS THAN (5);')).toContain('ORA-14261');
    expect(await sql('ALTER TABLE zp.r ADD PARTITION;')).toContain('ORA-14018');
    expect(await sql('ALTER TABLE zp.r COALESCE PARTITION;')).toContain('ORA-14259');
    expect(await sql('ALTER TABLE zp.h COALESCE PARTITION;')).toContain('ORA-14285');
  });
  it('reports a local index as partitioned', async () => {
    await sql('CREATE TABLE zp.h (id NUMBER) PARTITION BY HASH (id) PARTITIONS 2;', 'CREATE INDEX zp.hi ON zp.h (id) LOCAL;');
    expect(flat(await sql("SELECT partitioned FROM dba_indexes WHERE owner = 'ZP';"))).toMatch(/PAR -+ YES/);
  });
});

describe('composite partitioning', () => {
  beforeEach(async () => {
    await sql('CREATE USER zp IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;', ...ddl);
    await sql("INSERT INTO zp.a VALUES (1, 1);", "INSERT INTO zp.b VALUES (1, 'E');", "INSERT INTO zp.b VALUES (2, 'Q');", "INSERT INTO zp.c VALUES (5, 'E');", "INSERT INTO zp.c VALUES (15, 'E');");
  });
  it('lists composite partitions and their subpartition count', async () => {
    expect(flat(await sql("SELECT partition_name, composite, subpartition_count FROM dba_tab_partitions WHERE table_name = 'C' ORDER BY partition_position;"))).toMatch(/PE YES 2 PO YES 1/);
  });
  it('lists template and explicit subpartitions with their high value', async () => {
    const out = flat(await sql('SET PAGESIZE 1000', "SELECT subpartition_name, high_value FROM dba_tab_subpartitions WHERE table_name IN ('B', 'C') ORDER BY table_name, partition_position, subpartition_position;"));
    expect(out).toContain("P1_SE 'E' P1_SO default P2_SE 'E' P2_SO default PE_LO 10 PE_HI MAXVALUE PO_ALL MAXVALUE");
  });
  it('reports the subpartitioning in DBA_PART_TABLES and DBA_SUBPART_KEY_COLUMNS', async () => {
    expect(flat(await sql("SELECT table_name, subpartitioning_type, def_subpartition_count FROM dba_part_tables WHERE owner = 'ZP' ORDER BY 1;"))).toMatch(/A HASH 2 B LIST 2 C RANGE 1/);
    expect(flat(await sql("SELECT name, column_name FROM dba_subpart_key_columns WHERE owner = 'ZP' ORDER BY 1;"))).toMatch(/A R B R C ID/);
  });
  it('counts TABLE SUBPARTITION objects and subpartition segments', async () => {
    expect(flat(await sql("SELECT object_type, COUNT(*) c FROM dba_objects WHERE owner = 'ZP' GROUP BY object_type ORDER BY 1;"))).toMatch(/TABLE SUBPARTITION 11/);
    expect(flat(await sql("SELECT COUNT(*) c FROM dba_segments WHERE owner = 'ZP' AND segment_type = 'TABLE SUBPARTITION';"))).toMatch(/C -+ 5/);
  });
  it('selects from one subpartition and refuses an unknown one', async () => {
    expect(flat(await sql('SELECT COUNT(*) c FROM zp.b SUBPARTITION (p1_se);'))).toMatch(/C -+ 1/);
    expect(flat(await sql('SELECT COUNT(*) c FROM zp.b PARTITION (p1);'))).toMatch(/C -+ 2/);
    expect(await sql('SELECT COUNT(*) FROM zp.c SUBPARTITION (nosuch);')).toContain('ORA-14251');
  });
  it('refuses a row no subpartition accepts with the composite key', async () => {
    expect(flat(await sql("INSERT INTO zp.b VALUES (30, 'E');"))).toContain('ORA-14400: no partition found in table ZP.B for inserted partition key [30, "E"]');
  });
  it('truncates, drops and renames a subpartition', async () => {
    expect(await sql('ALTER TABLE zp.c TRUNCATE SUBPARTITION pe_lo;')).toContain('Table truncated.');
    expect(flat(await sql('SELECT COUNT(*) c FROM zp.c;'))).toMatch(/C -+ 1/);
    await sql('ALTER TABLE zp.c DROP SUBPARTITION pe_hi;', 'ALTER TABLE zp.c RENAME SUBPARTITION pe_lo TO pe_x;');
    expect(flat(await sql("SELECT subpartition_name FROM dba_tab_subpartitions WHERE table_name = 'C' ORDER BY 1;"))).toMatch(/PE_X PO_ALL/);
  });
  it('refuses to drop a subpartition of a hash-subpartitioned table', async () => {
    expect(await sql('ALTER TABLE zp.a DROP SUBPARTITION nosuch;')).toContain('ORA-14206');
  });
  it('lists the subpartitions of a local index', async () => {
    await sql('CREATE INDEX zp.ai ON zp.a (id) LOCAL;');
    expect(flat(await sql("SELECT COUNT(*) c FROM dba_ind_subpartitions WHERE index_owner = 'ZP';"))).toMatch(/C -+ 4/);
  });
});

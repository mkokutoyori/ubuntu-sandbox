/**
 * Partitioning against Oracle Database Free 23.26.4 (docker), one script on both sides: partitions were metadata only (DBA_PART_TABLES, DBA_PART_KEY_COLUMNS, DBA_IND_PARTITIONS and DBA_PART_INDEXES
 * were empty tables; DBA_TAB_PARTITIONS printed DATE '2024-01-01' where Oracle prints TO_DATE(' 2024-01-01 00:00:00', ...)); a row beyond the last bound was accepted (Oracle ORA-14400) and a
 * key update across partitions too (ORA-14402); ALTER TABLE ADD, DROP, TRUNCATE, SPLIT, MERGE and RENAME PARTITION were parsed and ignored, DROP PARTITION kept the rows, SELECT ... PARTITION (p)
 * was a syntax error, CREATE INDEX ... LOCAL too, interval partitions were never created and a partition segment was reported as one TABLE segment.
 * The hash function and the SYS_Pn numbers are not Oracle's (the figures of a hash distribution differ).
 * Discrimination (git stash of the tracked sources): see the commit message.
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

beforeEach(async () => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
  await sql('CREATE USER zzp IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;',
    'CREATE TABLE zzp.n (id NUMBER) PARTITION BY RANGE (id) (PARTITION p1 VALUES LESS THAN (10), PARTITION p2 VALUES LESS THAN (20));',
    'CREATE TABLE zzp.l (id NUMBER, c VARCHAR2(5)) PARTITION BY LIST (c) (PARTITION pa VALUES (\'A\', \'B\'), PARTITION pb VALUES (\'C\'), PARTITION pd VALUES (DEFAULT));',
    "CREATE TABLE zzp.i (d DATE) PARTITION BY RANGE (d) INTERVAL (NUMTOYMINTERVAL(1, 'MONTH')) (PARTITION p0 VALUES LESS THAN (DATE '2024-02-01'));");
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const count = (text: string) => Number(/COUNT\(\*\)\s+-+\s+(\d+)/.exec(text)![1]);
const names = async (table = 'N') => flat(await sql(`SELECT partition_name FROM dba_tab_partitions WHERE table_owner = 'ZZP' AND table_name = '${table}' ORDER BY partition_position;`));

describe('the dictionary', () => {
  it('prints the high values the way Oracle does', async () => {
    const out = flat(await sql('SET PAGESIZE 1000', "SELECT table_name, partition_name, high_value FROM dba_tab_partitions WHERE table_owner = 'ZZP' AND table_name IN ('I', 'L', 'N') ORDER BY 1, partition_position;"));
    expect(out).toContain("I P0 TO_DATE(' 2024-02-01 00:00:00', 'SYYYY-MM-DD HH24:MI:SS', 'NLS_CALENDAR=GREGORIA N')");
    expect(out).toContain("L PA 'A', 'B' L PB 'C' L PD default");
    expect(out).toContain('N P1 10 N P2 20');
  });

  it('DBA_PART_TABLES and DBA_PART_KEY_COLUMNS describe the tables', async () => {
    const tables = flat(await sql("SELECT table_name, partitioning_type, partition_count, partitioning_key_count FROM dba_part_tables WHERE owner = 'ZZP' ORDER BY 1;"));
    expect(tables).toMatch(/I RANGE 1048575 1 L LIST 3 1 N RANGE 2 1/);
    const keys = flat(await sql("SELECT name, column_name, column_position FROM dba_part_key_columns WHERE owner = 'ZZP' AND object_type = 'TABLE' ORDER BY 1;"));
    expect(keys).toMatch(/I D 1 L C 1 N ID 1/);
  });

  it('a table that is not partitioned has no row (witness)', async () => {
    await sql('CREATE TABLE zzp.plain (a NUMBER);');
    expect(count(await sql("SELECT COUNT(*) FROM dba_part_tables WHERE owner = 'ZZP' AND table_name = 'PLAIN';"))).toBe(0);
  });
});

describe('rows go to a partition', () => {
  it('a key beyond the last bound is refused', async () => {
    expect(await sql('INSERT INTO zzp.n VALUES (25);')).toContain('ORA-14400: no partition found in table ZZP.N for inserted partition key 25');
    expect(count(await sql('SELECT COUNT(*) FROM zzp.n;'))).toBe(0);
  });

  it('SELECT ... PARTITION (p) reads one partition, an unknown one is ORA-02149', async () => {
    await sql('INSERT INTO zzp.n VALUES (5);', 'INSERT INTO zzp.n VALUES (15);', 'INSERT INTO zzp.n VALUES (16);', 'COMMIT;');
    expect(count(await sql('SELECT COUNT(*) FROM zzp.n PARTITION (p1);'))).toBe(1);
    expect(count(await sql('SELECT COUNT(*) FROM zzp.n PARTITION (p2);'))).toBe(2);
    expect(await sql('SELECT COUNT(*) FROM zzp.n PARTITION (nosuch);')).toContain('ORA-02149: Specified partition does not exist');
  });

  it('a LIST partition takes its values and DEFAULT the others', async () => {
    await sql("INSERT INTO zzp.l VALUES (1, 'A');", "INSERT INTO zzp.l VALUES (2, 'Z');", 'COMMIT;');
    expect(count(await sql('SELECT COUNT(*) FROM zzp.l PARTITION (pa);'))).toBe(1);
    expect(count(await sql('SELECT COUNT(*) FROM zzp.l PARTITION (pd);'))).toBe(1);
  });

  it('changing the key across partitions needs ROW MOVEMENT', async () => {
    await sql('INSERT INTO zzp.n VALUES (5);', 'COMMIT;');
    expect(await sql('UPDATE zzp.n SET id = 15 WHERE id = 5;')).toContain('ORA-14402: updating partition key column would cause a partition change');
    await sql('ALTER TABLE zzp.n ENABLE ROW MOVEMENT;', 'UPDATE zzp.n SET id = 15 WHERE id = 5;', 'COMMIT;');
    expect(count(await sql('SELECT COUNT(*) FROM zzp.n PARTITION (p2);'))).toBe(1);
  });

  it('an interval partition appears at the first insert beyond the range (DBA_TAB_PARTITIONS INTERVAL = YES)', async () => {
    await sql("INSERT INTO zzp.i VALUES (DATE '2024-05-15');", 'COMMIT;');
    const out = flat(await sql("SELECT interval, SUBSTR(high_value, 1, 21) FROM dba_tab_partitions WHERE table_owner = 'ZZP' AND table_name = 'I' ORDER BY partition_position;"));
    expect(out).toMatch(/NO TO_DATE\(' 2024-02-01 YES TO_DATE\(' 2024-06-01/);
  });
});

describe('ALTER TABLE ... PARTITION', () => {
  it('ADD refuses a lower bound (ORA-14074) and a duplicate name (ORA-14013), then adds', async () => {
    expect(await sql('ALTER TABLE zzp.n ADD PARTITION p0 VALUES LESS THAN (5);')).toContain('ORA-14074');
    expect(await sql('ALTER TABLE zzp.n ADD PARTITION p2 VALUES LESS THAN (40);')).toContain('ORA-14013: duplicate partition name');
    await sql('ALTER TABLE zzp.n ADD PARTITION p3 VALUES LESS THAN (30);');
    expect(await names()).toContain('P1 P2 P3');
  });

  it('DROP removes the partition and its rows; the only one cannot be dropped', async () => {
    await sql('INSERT INTO zzp.n VALUES (5);', 'INSERT INTO zzp.n VALUES (15);', 'COMMIT;', 'ALTER TABLE zzp.n DROP PARTITION p1;');
    expect(count(await sql('SELECT COUNT(*) FROM zzp.n;'))).toBe(1);
    expect(await names()).toContain('P2');
    expect(await sql('ALTER TABLE zzp.n DROP PARTITION p2;')).toContain('ORA-14083: cannot drop the only partition of a partitioned table');
    expect(await sql('ALTER TABLE zzp.n DROP PARTITION nosuch;')).toContain('ORA-02149');
  });

  it('TRUNCATE PARTITION empties only that partition', async () => {
    await sql('INSERT INTO zzp.n VALUES (5);', 'INSERT INTO zzp.n VALUES (15);', 'COMMIT;');
    expect(await sql('ALTER TABLE zzp.n TRUNCATE PARTITION p1;')).toContain('Table truncated.');
    expect(count(await sql('SELECT COUNT(*) FROM zzp.n;'))).toBe(1);
  });

  it('PARTITION FOR (value) designates the partition holding the value, out of range is ORA-14702', async () => {
    await sql('INSERT INTO zzp.n VALUES (5);', 'INSERT INTO zzp.n VALUES (15);', 'COMMIT;');
    await sql('ALTER TABLE zzp.n TRUNCATE PARTITION FOR (15);');
    expect(count(await sql('SELECT COUNT(*) FROM zzp.n;'))).toBe(1);
    expect(await sql('ALTER TABLE zzp.n DROP PARTITION FOR (99);')).toContain('ORA-14702: The partition number is invalid or out-of-range');
  });

  it('RENAME PARTITION refuses an existing name (ORA-14082)', async () => {
    await sql('ALTER TABLE zzp.n RENAME PARTITION p2 TO p_last;');
    expect(await names()).toContain('P1 P_LAST');
    expect(await sql('ALTER TABLE zzp.n RENAME PARTITION p_last TO p1;')).toContain('ORA-14082');
  });

  it('SPLIT cuts a partition at a bound and keeps the rows; a bound outside is ORA-14080', async () => {
    await sql('INSERT INTO zzp.n VALUES (13);', 'INSERT INTO zzp.n VALUES (17);', 'COMMIT;');
    expect(await sql('ALTER TABLE zzp.n SPLIT PARTITION p2 AT (25) INTO (PARTITION x1, PARTITION x2);')).toContain('ORA-14080');
    await sql('ALTER TABLE zzp.n SPLIT PARTITION p2 AT (15) INTO (PARTITION p2a, PARTITION p2b);');
    expect(await names()).toContain('P1 P2A P2B');
    expect(count(await sql('SELECT COUNT(*) FROM zzp.n PARTITION (p2a);'))).toBe(1);
    expect(count(await sql('SELECT COUNT(*) FROM zzp.n PARTITION (p2b);'))).toBe(1);
  });

  it('MERGE joins adjacent partitions only (ORA-14274)', async () => {
    await sql('ALTER TABLE zzp.n ADD PARTITION p3 VALUES LESS THAN (30);', 'INSERT INTO zzp.n VALUES (15);', 'INSERT INTO zzp.n VALUES (25);', 'COMMIT;');
    expect(await sql('ALTER TABLE zzp.n MERGE PARTITIONS p1, p3 INTO PARTITION pz;')).toContain('ORA-14274: partitions being merged are not adjacent');
    await sql('ALTER TABLE zzp.n MERGE PARTITIONS p2, p3 INTO PARTITION p23;');
    expect(await names()).toContain('P1 P23');
    expect(count(await sql('SELECT COUNT(*) FROM zzp.n PARTITION (p23);'))).toBe(2);
  });
});

describe('local indexes', () => {
  it('an index LOCAL has one partition per table partition, kept in step by ALTER TABLE', async () => {
    await sql('CREATE INDEX zzp.ni ON zzp.n (id) LOCAL;');
    expect(flat(await sql("SELECT locality, alignment, partition_count FROM dba_part_indexes WHERE owner = 'ZZP';"))).toContain('LOCAL PREFIXED 2');
    await sql('ALTER TABLE zzp.n ADD PARTITION p3 VALUES LESS THAN (30);');
    expect(flat(await sql("SELECT partition_name FROM dba_ind_partitions WHERE index_owner = 'ZZP' AND index_name = 'NI' ORDER BY partition_position;"))).toContain('P1 P2 P3');
    expect(flat(await sql("SELECT status FROM dba_indexes WHERE owner = 'ZZP' AND index_name = 'NI';"))).toContain('N/A');
  });

  it('refuses a LOCAL index on a plain table (ORA-14016) and a unique one missing the key (ORA-14039)', async () => {
    await sql('CREATE TABLE zzp.plain (a NUMBER);');
    expect(await sql('CREATE INDEX zzp.bad ON zzp.plain (a) LOCAL;')).toContain('ORA-14016');
    expect(await sql('CREATE UNIQUE INDEX zzp.u ON zzp.l (id) LOCAL;')).toContain('ORA-14039');
  });
});

describe('segments', () => {
  it('only the partitions that hold data have a segment, typed TABLE PARTITION of 8 MB', async () => {
    await sql('INSERT INTO zzp.n VALUES (5);', 'COMMIT;');
    const out = flat(await sql("SELECT partition_name, segment_type, blocks, extents FROM dba_segments WHERE owner = 'ZZP' AND segment_name = 'N';"));
    expect(out).toMatch(/P1 TABLE PARTITION 1024 1 /);
    expect(out).not.toContain('P2');
  });
});

describe('Data Pump keeps the partitioning and the indexes', () => {
  it('expdp then impdp with REMAP_SCHEMA rebuilds the partitions, the local index and the primary key', async () => {
    await sql('ALTER TABLE zzp.n ADD CONSTRAINT n_pk PRIMARY KEY (id);', 'CREATE INDEX zzp.ni ON zzp.n (id) LOCAL INVISIBLE;', 'INSERT INTO zzp.n VALUES (5);', 'INSERT INTO zzp.n VALUES (15);', 'COMMIT;');
    await server.executeCommand('expdp system/oracle schemas=zzp directory=DATA_PUMP_DIR dumpfile=zzp.dmp');
    const output = await server.executeCommand('impdp system/oracle directory=DATA_PUMP_DIR dumpfile=zzp.dmp remap_schema=zzp:zzq');
    expect(output).toContain('. . imported "ZZQ"."N"');
    expect(flat(await sql("SELECT partition_name, high_value FROM dba_tab_partitions WHERE table_owner = 'ZZQ' AND table_name = 'N' ORDER BY partition_position;"))).toContain('P1 10 P2 20');
    expect(flat(await sql("SELECT partition_name FROM dba_ind_partitions WHERE index_owner = 'ZZQ' AND index_name = 'NI' ORDER BY partition_position;"))).toContain('P1 P2');
    expect(count(await sql('SELECT COUNT(*) FROM zzq.n PARTITION (p2);'))).toBe(1);
    expect(count(await sql("SELECT COUNT(*) FROM dba_indexes WHERE owner = 'ZZQ' AND table_name = 'N';"))).toBe(2);
  });

  it('a row beyond the last bound is still refused after the import (witness: the router runs)', async () => {
    await sql('INSERT INTO zzp.n VALUES (5);', 'COMMIT;');
    await server.executeCommand('expdp system/oracle schemas=zzp directory=DATA_PUMP_DIR dumpfile=zzp.dmp');
    await server.executeCommand('impdp system/oracle directory=DATA_PUMP_DIR dumpfile=zzp.dmp remap_schema=zzp:zzq');
    expect(await sql('INSERT INTO zzq.n VALUES (99);')).toContain('ORA-14400');
  });
});

describe('the PARTITION clause of DML and the partition statistics', () => {
  it('INSERT ... PARTITION (p) refuses a row of another partition (ORA-14401), an unknown one is ORA-02149', async () => {
    expect(await sql('INSERT INTO zzp.n PARTITION (p1) VALUES (5);')).toContain('1 row created.');
    expect(flat(await sql('INSERT INTO zzp.n PARTITION (p1) VALUES (15);'))).toContain('ORA-14401: inserted partition key 15 does not map to the specified partition of ZZP.N');
    expect(await sql('INSERT INTO zzp.n PARTITION (p2) SELECT 5 FROM dual;')).toContain('ORA-14401: inserted partition key 5');
    expect(await sql('INSERT INTO zzp.n PARTITION (nosuch) VALUES (5);')).toContain('ORA-02149');
  });

  it('UPDATE and DELETE ... PARTITION (p) touch only that partition', async () => {
    await sql('INSERT INTO zzp.n VALUES (5);', 'INSERT INTO zzp.n VALUES (15);', 'COMMIT;');
    expect(await sql('UPDATE zzp.n PARTITION (p1) SET id = 6;')).toContain('1 row updated.');
    expect(await sql('DELETE FROM zzp.n PARTITION (p2);')).toContain('1 row deleted.');
    expect(flat(await sql('SELECT id FROM zzp.n;'))).toMatch(/ID -+ 6 /);
    expect(await sql('DELETE FROM zzp.n PARTITION (nosuch);')).toContain('ORA-02149');
  });

  it('SELECT ... PARTITION FOR (value) reads the partition holding the value; a subpartition does not exist (ORA-14251)', async () => {
    await sql('INSERT INTO zzp.n VALUES (5);', 'INSERT INTO zzp.n VALUES (15);', 'INSERT INTO zzp.n VALUES (16);', 'COMMIT;');
    expect(count(await sql('SELECT COUNT(*) FROM zzp.n PARTITION FOR (15);'))).toBe(2);
    expect(await sql('SELECT COUNT(*) FROM zzp.n SUBPARTITION (p1);')).toContain('ORA-14251: Specified subpartition does not exist');
  });

  it('DBMS_STATS fills the partition rows of DBA_TAB_PARTITIONS and DBA_TAB_STATISTICS', async () => {
    await sql('INSERT INTO zzp.n VALUES (5);', 'INSERT INTO zzp.n VALUES (15);', 'INSERT INTO zzp.n VALUES (16);', 'COMMIT;', "EXEC dbms_stats.gather_table_stats('ZZP', 'N');");
    expect(flat(await sql("SELECT partition_name, num_rows, blocks FROM dba_tab_partitions WHERE table_owner = 'ZZP' AND table_name = 'N' ORDER BY partition_position;"))).toMatch(/P1 1 1006 P2 2 1006/);
    expect(flat(await sql("SELECT object_type, partition_name, num_rows FROM dba_tab_statistics WHERE owner = 'ZZP' AND table_name = 'N' ORDER BY object_type DESC, partition_position;"))).toMatch(/TABLE 3 PARTITION P1 1 PARTITION P2 2/);
  });

  it('before any gather the partition statistics are empty (witness)', async () => {
    await sql('INSERT INTO zzp.n VALUES (5);', 'COMMIT;');
    expect(count(await sql("SELECT COUNT(*) FROM dba_tab_partitions WHERE table_owner = 'ZZP' AND table_name = 'N' AND num_rows IS NOT NULL;"))).toBe(0);
  });
});

describe('DBA_PART_COL_STATISTICS', () => {
  it('has one row per partition and column after a gather, with the figures of the partition', async () => {
    await sql('CREATE TABLE zzp.pc (id NUMBER, s VARCHAR2(5)) PARTITION BY RANGE (id) (PARTITION p1 VALUES LESS THAN (10), PARTITION p2 VALUES LESS THAN (20));',
      "INSERT INTO zzp.pc VALUES (5, 'a');", "INSERT INTO zzp.pc VALUES (15, 'bb');", "INSERT INTO zzp.pc VALUES (16, 'bb');", 'COMMIT;', "EXEC dbms_stats.gather_table_stats('ZZP', 'PC');");
    const out = flat(await sql("SELECT partition_name, column_name, num_distinct, density, sample_size, avg_col_len, histogram FROM dba_part_col_statistics WHERE owner = 'ZZP' AND table_name = 'PC' ORDER BY 1, 2;"));
    expect(out).toContain('P1 ID 1 1 1 3 NONE P1 S 1 1 1 2 NONE P2 ID 2 .5 2 3 NONE P2 S 1 1 2 3 NONE');
  });

  it('is empty before a gather (witness)', async () => {
    expect(count(await sql("SELECT COUNT(*) FROM dba_part_col_statistics WHERE owner = 'ZZP';"))).toBe(0);
  });
});

describe('statistics of local index partitions', () => {
  const gathered = async () => sql('CREATE TABLE zzp.ps (id NUMBER, s VARCHAR2(5)) PARTITION BY RANGE (id) (PARTITION p1 VALUES LESS THAN (10), PARTITION p2 VALUES LESS THAN (20));',
    'CREATE INDEX zzp.psi ON zzp.ps (id) LOCAL;', 'CREATE INDEX zzp.pss ON zzp.ps (s) LOCAL;',
    "INSERT INTO zzp.ps SELECT LEVEL, 'k' || MOD(LEVEL, 3) FROM dual CONNECT BY LEVEL <= 8;", "INSERT INTO zzp.ps SELECT LEVEL + 10, 'k' || MOD(LEVEL, 3) FROM dual CONNECT BY LEVEL <= 9;",
    'COMMIT;', "EXEC dbms_stats.gather_table_stats('ZZP', 'PS');");

  it('DBA_IND_PARTITIONS carries the figures of the rows of each partition', async () => {
    await gathered();
    const out = flat(await sql("SELECT index_name, partition_name, leaf_blocks, distinct_keys, clustering_factor, num_rows, sample_size, global_stats FROM dba_ind_partitions WHERE index_owner = 'ZZP' ORDER BY 1, 2;"));
    expect(out).toContain('PSI P1 1 8 1 8 8 YES PSI P2 1 9 1 9 9 YES PSS P1 1 3 1 8 8 YES PSS P2 1 3 1 9 9 YES');
  });

  it('the index itself adds the partitions up (leaf blocks, clustering factor, rows) and counts its distinct keys overall', async () => {
    await gathered();
    const out = flat(await sql("SELECT index_name, leaf_blocks, distinct_keys, clustering_factor, num_rows FROM dba_indexes WHERE owner = 'ZZP' ORDER BY 1;"));
    expect(out).toContain('PSI 2 17 2 17 PSS 2 3 2 17');
  });

  it('DBA_IND_STATISTICS lists PARTITION rows next to the INDEX row', async () => {
    await gathered();
    const out = flat(await sql("SELECT partition_name, object_type, num_rows FROM dba_ind_statistics WHERE owner = 'ZZP' AND index_name = 'PSI' ORDER BY object_type DESC, partition_position;"));
    expect(out).toMatch(/P1 PARTITION 8 P2 PARTITION 9 INDEX 17/);
  });

  it('nothing before the gather (witness)', async () => {
    await sql('CREATE TABLE zzp.ps (id NUMBER) PARTITION BY RANGE (id) (PARTITION p1 VALUES LESS THAN (10));', 'CREATE INDEX zzp.psi ON zzp.ps (id) LOCAL;');
    expect(count(await sql("SELECT COUNT(*) FROM dba_ind_partitions WHERE index_owner = 'ZZP' AND num_rows IS NOT NULL;"))).toBe(0);
  });
});

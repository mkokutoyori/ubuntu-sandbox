/**
 * Optimizer statistics against Oracle Database Free 23.26.4 (docker), one script on both sides: DBA_TABLES reported NUM_ROWS and BLOCKS of a table nobody analyzed (Oracle: NULL) from a
 * live count, ANALYZE TABLE stamped a LAST_ANALYZED on the table that DBMS_STATS never read, DBA_TAB_STATISTICS had 11 of 29 columns (STALE_STATS held the statistics type), DBA_COL_STATISTICS
 * existed where Oracle has DBA_TAB_COL_STATISTICS, DBA_TAB_MODIFICATIONS split the global DML counter over all tables (Oracle: INSERTS/UPDATES/DELETES per table since the last gather, no row for
 * an untouched table), DBA_IND_STATISTICS had 13 of 25 columns, DBA_INDEXES no statistics columns, the default gather made a FREQUENCY histogram of every column (Oracle: NONE, one bucket)
 * and SQL*Plus printed 0.02 where Oracle prints .02.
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
  await sql('CREATE USER zzs IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;', 'CREATE TABLE zzs.t (a NUMBER PRIMARY KEY, b VARCHAR2(10), c DATE);', 'CREATE INDEX zzs.ib ON zzs.t (b);',
    "INSERT INTO zzs.t SELECT LEVEL, 'x' || MOD(LEVEL, 3), SYSDATE FROM dual CONNECT BY LEVEL <= 50;", 'COMMIT;');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const count = (text: string) => Number(/COUNT\(\*\)\s+-+\s+(\d+)/.exec(text)![1]);
const described = async (view: string) => (await sql(`DESC ${view}`)).split('\n')
  .map(line => /^\s*([A-Z][A-Z0-9_$#]*)\s+(?:NOT NULL\s+)?[A-Z]/.exec(line)?.[1])
  .filter((name): name is string => !!name && name !== 'Name');
const GATHER = "EXEC dbms_stats.gather_table_stats('ZZS', 'T');";

describe('a table nobody analyzed', () => {
  it('has no NUM_ROWS, BLOCKS or LAST_ANALYZED in DBA_TABLES and DBA_TAB_STATISTICS', async () => {
    expect(count(await sql("SELECT COUNT(*) FROM dba_tables WHERE owner = 'ZZS' AND num_rows IS NULL AND blocks IS NULL AND last_analyzed IS NULL;"))).toBe(1);
    expect(count(await sql("SELECT COUNT(*) FROM dba_tab_statistics WHERE owner = 'ZZS' AND num_rows IS NULL AND last_analyzed IS NULL;"))).toBe(1);
  });

  it('after DBMS_STATS the three views agree (witness)', async () => {
    const out = flat(await sql(GATHER,
      "SELECT t.num_rows, s.num_rows, CASE WHEN t.last_analyzed IS NOT NULL THEN 'ANALYZED' END FROM dba_tables t JOIN dba_tab_statistics s ON s.owner = t.owner AND s.table_name = t.table_name WHERE t.owner = 'ZZS';"));
    expect(out).toMatch(/50 50 ANALYZED/);
  });

  it('ANALYZE TABLE ... COMPUTE STATISTICS feeds the same store as DBMS_STATS', async () => {
    await sql('ANALYZE TABLE zzs.t COMPUTE STATISTICS;');
    expect(flat(await sql("SELECT num_rows, global_stats FROM dba_tab_statistics WHERE owner = 'ZZS';"))).toMatch(/50 YES/);
    await sql('ANALYZE TABLE zzs.t DELETE STATISTICS;');
    expect(count(await sql("SELECT COUNT(*) FROM dba_tables WHERE owner = 'ZZS' AND num_rows IS NULL;"))).toBe(1);
  });
});

describe('DBMS_STATS.DELETE_TABLE_STATS', () => {
  it('empties DBA_TABLES and DBA_TAB_COL_STATISTICS', async () => {
    await sql(GATHER, "EXEC dbms_stats.delete_table_stats('ZZS', 'T');");
    expect(count(await sql("SELECT COUNT(*) FROM dba_tables WHERE owner = 'ZZS' AND num_rows IS NOT NULL;"))).toBe(0);
    expect(count(await sql("SELECT COUNT(*) FROM dba_tab_col_statistics WHERE owner = 'ZZS';"))).toBe(0);
  });
});

describe('statistics views', () => {
  it('DBA_TAB_COL_STATISTICS: one row per column, no histogram on the default gather, density a number', async () => {
    const out = flat(await sql(GATHER, "SELECT column_name, num_distinct, density, num_buckets, histogram FROM dba_tab_col_statistics WHERE owner = 'ZZS' ORDER BY 1;"));
    expect(out).toMatch(/A 50 \.02 1 NONE B 3 \.333333333 1 NONE C 1 1 1 NONE/);
  });

  it('DBA_IND_STATISTICS and DBA_INDEXES carry the gathered figures', async () => {
    const out = flat(await sql(GATHER,
      "SELECT index_name, distinct_keys, num_rows, clustering_factor FROM dba_ind_statistics WHERE owner = 'ZZS' AND index_name = 'IB';",
      "SELECT index_name, distinct_keys, num_rows FROM dba_indexes WHERE owner = 'ZZS' AND index_name = 'IB';"));
    expect(out).toMatch(/IB 3 50 1 .* IB 3 50/);
  });

  it('the column lists are those of Oracle', async () => {
    for (const [view, expected] of [['DBA_TAB_STATISTICS', 29], ['DBA_IND_STATISTICS', 25], ['DBA_TAB_MODIFICATIONS', 10], ['DBA_TAB_COL_STATISTICS', 17]] as const) {
      expect((await described(view)).length).toBe(expected);
    }
  });
});

describe('DBA_TAB_MODIFICATIONS', () => {
  it('counts the inserts, updates and deletes of a table since the last gather', async () => {
    const out = flat(await sql(GATHER, "INSERT INTO zzs.t VALUES (100, 'y', SYSDATE);", "UPDATE zzs.t SET b = 'z' WHERE a <= 5;", 'DELETE zzs.t WHERE a > 45;', 'COMMIT;',
      "SELECT inserts, updates, deletes FROM dba_tab_modifications WHERE table_owner = 'ZZS' AND table_name = 'T';"));
    expect(out).toMatch(/INSERTS UPDATES DELETES -+ -+ -+ 1 5 6/);
  });

  it('a gather resets it and an untouched table has no row', async () => {
    await sql(GATHER, "INSERT INTO zzs.t VALUES (100, 'y', SYSDATE);", GATHER);
    expect(count(await sql("SELECT COUNT(*) FROM dba_tab_modifications WHERE table_owner = 'ZZS';"))).toBe(0);
  });

  it('STALE_STATS turns YES beyond 10 percent of the rows (witness: NO below)', async () => {
    await sql(GATHER, "INSERT INTO zzs.t VALUES (100, 'y', SYSDATE);", 'COMMIT;');
    expect(flat(await sql("SELECT stale_stats FROM dba_tab_statistics WHERE owner = 'ZZS';"))).toContain('NO');
    await sql("INSERT INTO zzs.t SELECT LEVEL + 200, 'q', SYSDATE FROM dual CONNECT BY LEVEL <= 10;", 'COMMIT;');
    expect(flat(await sql("SELECT stale_stats FROM dba_tab_statistics WHERE owner = 'ZZS';"))).toContain('YES');
  });
});

describe('SQL*Plus numbers', () => {
  it('drops the leading zero of a fraction, as Oracle does', async () => {
    expect(flat(await sql('SELECT 0.5, 1.5 FROM dual;'))).toMatch(/\.5 1\.5/);
    expect(flat(await sql('SELECT -0.25 AS n FROM dual;'))).toContain('-.25');
  });
});

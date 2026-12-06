/**
 * Table kinds against Oracle Database Free 23.26.4 (docker): CREATE GLOBAL TEMPORARY TABLE lost its GLOBAL TEMPORARY (the table was an ordinary heap, TEMPORARY N) and ON COMMIT DELETE ROWS was swallowed - the rows
 * outlived the COMMIT; ORGANIZATION INDEX was swallowed - an index-organised table kept insertion order, had no IOT_TYPE and a SYS_C... index of type NORMAL where Oracle has SYS_IOT_TOP_n of type 'IOT - TOP' and
 * returns its rows in primary key order; CREATE TABLE t (a, b) AS SELECT ... failed with ORA-02263 (a column list of names is legal in a CTAS, ORA-01730 when its count differs); ALTER TABLE ... READ ONLY | READ WRITE
 * was a syntax error (DML is ORA-12081, USER_TABLES.READ_ONLY); identity and DEFAULT ON NULL columns are implicitly NOT NULL (DESCRIBE says so); USER_TAB_IDENTITY_COLS did not exist; DBA_TABLES carried 21 columns
 * where Oracle has 92 (IOT_TYPE, DURATION, READ_ONLY, ROW_MOVEMENT, HAS_IDENTITY, TABLE_LOCK, DEGREE, ...), with the values measured for a heap table, a temporary table, an IOT and a partitioned table.
 * Not closed (TODO.md): the rows of a global temporary table are shared by every session (Oracle keeps them per session), ON COMMIT PRESERVE ROWS is not emptied at the end of the session, an IOT has no
 * overflow or mapping table, SYS_IOT_TOP_n carries a counter instead of the object id.
 * Discrimination (git stash -- src/database): 10 of 10 cases fail before (the witness, an ordinary table read back as TEMPORARY N and IOT_TYPE empty, reads IOT_TYPE, a column that did not exist).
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
const FACTS = (table: string, ...columns: string[]) => `SELECT ${columns.map(c => `NVL(TO_CHAR(${c}), '-')`).join(" || ':' || ")} AS facts FROM user_tables WHERE table_name = '${table}';`;

describe('global temporary tables', () => {
  it('witness: an ordinary table', async () => {
    expect(await sql('CREATE TABLE o (a NUMBER);', FACTS('O', 'temporary', 'iot_type'))).toContain('N:-');
  });
  it('is TEMPORARY with its DURATION and loses its rows at COMMIT', async () => {
    const out = flat(await sql('CREATE GLOBAL TEMPORARY TABLE gt (a NUMBER) ON COMMIT DELETE ROWS;', 'CREATE GLOBAL TEMPORARY TABLE gp (a NUMBER) ON COMMIT PRESERVE ROWS;', 'INSERT INTO gt VALUES (1);', 'INSERT INTO gp VALUES (1);', 'SELECT COUNT(*) FROM gt;', 'COMMIT;', 'SELECT COUNT(*) FROM gt;', 'SELECT COUNT(*) FROM gp;', FACTS('GT', 'temporary', 'duration'), FACTS('GP', 'temporary', 'duration')));
    expect(out).toMatch(/COUNT\(\*\) -+ 1 .*COUNT\(\*\) -+ 0 .*COUNT\(\*\) -+ 1/);
    expect(out).toContain('Y:SYS$TRANSACTION');
    expect(out).toContain('Y:SYS$SESSION');
  });
});

describe('index-organised tables', () => {
  const IOT = ['CREATE TABLE io (id NUMBER PRIMARY KEY, v VARCHAR2(5)) ORGANIZATION INDEX;', "INSERT INTO io VALUES (2, 'b');", "INSERT INTO io VALUES (1, 'a');"];
  it('returns its rows in primary key order', async () => {
    expect(flat(await sql(...IOT, 'SELECT id FROM io;'))).toContain('ID ---------- 1 2');
  });
  it('is IOT in USER_TABLES and its key index is IOT - TOP', async () => {
    const out = flat(await sql(...IOT, 'COLUMN index_type FORMAT a12', FACTS('IO', 'iot_type'), "SELECT index_type FROM user_indexes WHERE table_name = 'IO';"));
    expect(out).toContain('IOT');
    expect(out).toMatch(/INDEX_TYPE [- ]+ IOT - TOP/);
  });
});

describe('CTAS with a column list, READ ONLY, identity', () => {
  it('names the columns of the new table', async () => {
    const out = flat(await sql('CREATE TABLE s (id NUMBER, v NUMBER);', 'INSERT INTO s VALUES (1, 2);', 'CREATE TABLE c (a, b) AS SELECT id, v FROM s;', 'SELECT a, b FROM c;'));
    expect(out).toMatch(/A B [- ]+ 1 2/);
  });
  it('a column list of the wrong length is ORA-01730', async () => {
    expect(await sql('CREATE TABLE s (id NUMBER, v NUMBER);', 'CREATE TABLE c (a) AS SELECT id, v FROM s;')).toContain('ORA-01730: invalid number of column names specified');
  });
  it('READ ONLY refuses DML with ORA-12081 and READ WRITE gives it back', async () => {
    const out = await sql('CREATE TABLE r (a NUMBER);', 'ALTER TABLE r READ ONLY;', FACTS('R', 'read_only'), 'INSERT INTO r VALUES (1);', 'ALTER TABLE r READ WRITE;', 'INSERT INTO r VALUES (1);');
    expect(out).toContain('YES');
    expect(out).toContain('ORA-12081: update operation not allowed on table "SYS"."R"');
    expect(out.match(/1 row created\./g)).toHaveLength(1);
  });
  it('identity and DEFAULT ON NULL columns are NOT NULL', async () => {
    expect(flat(await sql('CREATE TABLE i (id NUMBER GENERATED ALWAYS AS IDENTITY, n NUMBER DEFAULT ON NULL 7, c NUMBER);', 'DESC i'))).toMatch(/ID NOT NULL NUMBER N NOT NULL NUMBER C NUMBER/);
  });
});

describe('dictionary', () => {
  it('USER_TAB_IDENTITY_COLS describes the identity', async () => {
    const out = flat(await sql('SET LINESIZE 400', 'CREATE TABLE i (id NUMBER GENERATED BY DEFAULT AS IDENTITY (START WITH 10 INCREMENT BY 5));', "SELECT generation_type || '|' || identity_options AS facts FROM user_tab_identity_cols;"));
    expect(out).toContain('BY DEFAULT|START WITH: 10, INCREMENT BY: 5, MAX_VALUE: 9999999999999999999999999999, MIN_VALUE: 1, CYCLE_FLAG: N, CACHE_SIZE: 20, ORDER_FLAG: N');
  });
  it('DBA_TABLES has the 92 real columns', async () => {
    const out = await sql('DESC dba_tables');
    expect(out.split('\n').filter(line => /^ [A-Z_]+ +(?:NOT NULL )?(?:VARCHAR2|NUMBER|DATE)/.test(line))).toHaveLength(92);
    expect(out).toContain('IOT_TYPE');
    expect(out).toContain('POSTCOMMIT_DUPLICATED');
  });
});

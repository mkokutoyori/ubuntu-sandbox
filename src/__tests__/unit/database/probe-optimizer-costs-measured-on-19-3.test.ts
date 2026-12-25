/**
 * Plans of the cost based optimizer measured on a real 19.3 (container ora19), one table of 60000 rows with the same columns:
 * - a filter on an unindexed column reads the whole table (12 rows, cost 223), the index brings it to a range scan (12 rows, cost 13);
 * - the primary key costs 2, a value shared by eight rows out of ten keeps the full scan (20000 rows without histogram);
 * - a range on an indexed date expects 33 rows for 36, a function on the column gives up the index and expects one row out of a hundred (600);
 * - an index that already returns the rows in the order asked needs no sort (cost 2); an unusable or invisible index is ignored;
 * - without statistics the plan says so, except for a lookup by a unique key; locked statistics gathered on an empty table expect 1 row;
 * - a histogram tells 30 rows from 59970; consistent gets fall from the whole table to 14 blocks.
 * Before: the optimizer took any index that matched, whatever its price, and every read through an index counted two blocks.
 * An exported lab lost its optimizer statistics and its Resource Manager plans.
 * Accepted differences: the full scan costs 216 here for 223, and no CPU share is added.
 * With git stash all cases fall except the WITNESS and the primary key lookup, which already used the unique scan.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { OracleDatabase } from '@/database/oracle/OracleDatabase';
import { captureOracleDelta, restoreOracleDelta } from '@/database/oracle/persistence/OracleStateDelta';
import { getOracleDatabase } from '@/terminal/commands/database';

describe('the plans follow their cost', () => {
  let server: LinuxServer;
  const sql = async (...lines: string[]): Promise<string> => String(await server.executeCommand(
    `su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\nSET LINESIZE 150 PAGESIZE 0 FEEDBACK OFF TRIMSPOOL ON\n${lines.join('\n')}\nEXIT\nEOF`));
  const plan = (query: string, ...before: string[]): Promise<string> => sql(...before, `EXPLAIN PLAN FOR ${query};`, 'SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);');
  const estimate = (text: string, operation: RegExp): number[] => {
    const line = text.split('\n').find((candidate) => operation.test(candidate)) ?? '';
    const cells = line.split('|').map((cell) => cell.trim());
    return [Number(cells[4]), Number(cells[cells.length - 3]?.split(/\s/)[0])];
  };

  beforeAll(async () => {
    server = new LinuxServer('linux-server', 'ORA', 0, 0);
    await sql(
      'CREATE TABLE system.stays (stay_id NUMBER CONSTRAINT stays_pk PRIMARY KEY, client_id NUMBER NOT NULL, arrival DATE NOT NULL, country VARCHAR2(20), state VARCHAR2(10), remark VARCHAR2(80));',
      "INSERT INTO system.stays SELECT LEVEL, MOD(LEVEL * 7919, 5000) + 1, DATE '2016-01-01' + MOD(LEVEL, 3600), DECODE(MOD(LEVEL, 10), 0, 'Italie', 1, 'Belgique', 'France'), CASE WHEN LEVEL <= 30 THEN 'OPEN' ELSE 'CLOSED' END, RPAD('x', 60, 'x') FROM dual CONNECT BY LEVEL <= 60000;",
      'COMMIT;', "EXEC DBMS_STATS.GATHER_TABLE_STATS('SYSTEM', 'STAYS', method_opt => 'FOR ALL COLUMNS SIZE 1')",
      'CREATE INDEX system.stays_client ON system.stays (client_id);', 'CREATE INDEX system.stays_country ON system.stays (country);',
      'CREATE INDEX system.stays_arrival ON system.stays (arrival);', 'CREATE INDEX system.stays_client_arrival ON system.stays (client_id, arrival);', 'CREATE INDEX system.stays_state ON system.stays (state);');
  }, 60_000);

  it('WITNESS: a column without index reads the whole table', async () => {
    expect(await plan("SELECT * FROM system.stays WHERE remark = 'y'")).toMatch(/TABLE ACCESS FULL\| STAYS/);
  });

  it('prices a selective index far below the full scan', async () => {
    const through = await plan('SELECT * FROM system.stays WHERE client_id = 1234');
    expect(estimate(through, /BY INDEX ROWID BATCHED\| STAYS/)).toEqual([12, 13]);
    expect(estimate(await plan('SELECT * FROM system.stays WHERE stay_id = 42'), /BY INDEX ROWID\| STAYS/)).toEqual([1, 2]);
  });

  it('keeps the full scan for a value that fills the table', async () => {
    const text = await plan("SELECT * FROM system.stays WHERE country = 'France'");
    expect(estimate(text, /TABLE ACCESS FULL\| STAYS/)[0]).toBe(20000);
  });

  it('uses the index on a bare date and not under a function', async () => {
    const wrapped = await plan("SELECT * FROM system.stays WHERE TRUNC(arrival) = DATE '2020-05-01'");
    expect(estimate(wrapped, /TABLE ACCESS FULL\| STAYS/)[0]).toBe(600);
    const range = await plan("SELECT * FROM system.stays WHERE arrival >= DATE '2020-05-01' AND arrival < DATE '2020-05-02'");
    expect(estimate(range, /BY INDEX ROWID BATCHED\| STAYS/)[0]).toBe(33);
  });

  it('does not sort what the index already returns in order', async () => {
    const sorted = await plan('SELECT arrival FROM system.stays WHERE client_id = 1234 ORDER BY arrival');
    expect(estimate(sorted, /INDEX RANGE SCAN\| STAYS_CLIENT_ARRIVAL/)).toEqual([12, 2]);
    expect(sorted).not.toContain('SORT ORDER BY');
    expect(await plan('SELECT arrival FROM system.stays WHERE client_id = 1234 ORDER BY arrival DESC, stay_id')).toContain('SORT ORDER BY');
  });

  it('counts the blocks an index really makes it read', async () => {
    const reads = async (query: string): Promise<number> => Number((await sql('SET AUTOTRACE TRACEONLY STATISTICS', query)).match(/(\d+)\s+consistent gets/)?.[1]);
    expect(await reads("SELECT * FROM system.stays WHERE remark = 'y';")).toBeGreaterThan(600);
    expect(await reads('SELECT * FROM system.stays WHERE client_id = 1234;')).toBe(14);
  });

  it('tells a rare value from a common one with a histogram', async () => {
    expect(estimate(await plan("SELECT * FROM system.stays WHERE state = 'OPEN'"), /TABLE ACCESS FULL\| STAYS/)[0]).toBe(30000);
    const rare = await plan("SELECT * FROM system.stays WHERE state = 'OPEN'", "EXEC DBMS_STATS.GATHER_TABLE_STATS('SYSTEM', 'STAYS', method_opt => 'FOR COLUMNS state SIZE 254')");
    expect(estimate(rare, /BY INDEX ROWID BATCHED\| STAYS/)[0]).toBe(30);
  });

  it('believes statistics gathered on an empty table and ignores an unusable index', async () => {
    const query = 'SELECT COUNT(txt) FROM system.empty_once WHERE k = 5';
    const trusting = await plan(query, 'CREATE TABLE system.empty_once (k NUMBER, txt VARCHAR2(60));', 'CREATE INDEX system.empty_once_k ON system.empty_once (k);',
      "EXEC DBMS_STATS.GATHER_TABLE_STATS('SYSTEM', 'EMPTY_ONCE')", "EXEC DBMS_STATS.LOCK_TABLE_STATS('SYSTEM', 'EMPTY_ONCE')", "INSERT INTO system.empty_once SELECT LEVEL, 'x' FROM dual CONNECT BY LEVEL <= 5000;", 'COMMIT;', 'ALTER TABLE system.empty_once MOVE;');
    expect(estimate(trusting, /TABLE ACCESS FULL\| EMPTY_ONCE/)).toEqual([1, 2]);
    const rebuilt = await plan(query, 'ALTER INDEX system.empty_once_k REBUILD;');
    expect(estimate(rebuilt, /INDEX RANGE SCAN\s*\| EMPTY_ONCE_K/)).toEqual([1, 1]);
  });

  it('says when it had to sample, except for a unique lookup', async () => {
    const note = 'dynamic statistics used: dynamic sampling (level=2)';
    const create = "CREATE TABLE system.uncounted (k NUMBER PRIMARY KEY, txt VARCHAR2(9));";
    expect(await plan("SELECT * FROM system.uncounted WHERE txt = 'a'", create)).toContain(note);
    expect(await plan('SELECT * FROM system.uncounted WHERE k = 1')).not.toContain(note);
  });

  it('finds a rare value by sampling a table nobody has counted', async () => {
    const text = await plan("SELECT * FROM system.sampled WHERE state = 'OPEN'", 'CREATE TABLE system.sampled (k NUMBER PRIMARY KEY, state VARCHAR2(10), remark VARCHAR2(80));',
      "INSERT INTO system.sampled SELECT LEVEL, CASE WHEN LEVEL <= 30 THEN 'OPEN' ELSE 'CLOSED' END, RPAD('x', 60, 'x') FROM dual CONNECT BY LEVEL <= 60000;", 'COMMIT;', 'CREATE INDEX system.sampled_state ON system.sampled (state);');
    expect(estimate(text, /BY INDEX ROWID BATCHED\| SAMPLED/)).toEqual([30, 2]);
    expect(text).toContain('dynamic sampling (level=2)');
  });

  it('keeps the gathered statistics and the resource plans when the lab is reopened', async () => {
    await sql('EXEC DBMS_RESOURCE_MANAGER.CREATE_PENDING_AREA', "EXEC DBMS_RESOURCE_MANAGER.CREATE_CONSUMER_GROUP('DESK', 'front desk')", 'EXEC DBMS_RESOURCE_MANAGER.SUBMIT_PENDING_AREA');
    const file = JSON.parse(JSON.stringify(captureOracleDelta(getOracleDatabase(server.getId()), new OracleDatabase())));
    const untouched = new OracleDatabase();
    const reopened = new OracleDatabase();
    restoreOracleDelta(reopened, file);
    expect(reopened.instance.statistics?.getTableStats('SYSTEM', 'STAYS')?.numRows).toBe(60000);
    expect(reopened.instance.resourceManager.contents().groups.has('DESK')).toBe(true);
    expect(untouched.instance.resourceManager.contents().groups.has('DESK')).toBe(false);
  });
});

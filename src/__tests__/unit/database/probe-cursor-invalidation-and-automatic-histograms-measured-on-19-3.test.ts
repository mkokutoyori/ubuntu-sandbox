/**
 * Measured on a real 19.3 (container ora19), one table of 60000 rows:
 * - GATHER_TABLE_STATS without METHOD_OPT (SIZE AUTO) builds a histogram on the columns already used in a WHERE clause: FREQUENCY up to 254 values, even
 *   evenly spread, HYBRID beyond when a value is popular, NONE when all are equally rare; SIZE SKEWONLY ignores the past use;
 * - CREATE INDEX and ALTER INDEX REBUILD raise V$SQL.INVALIDATIONS and keep the counters until the next execution, which starts them again from zero and
 *   raises LOADS; gathering statistics and COMMENT ON TABLE invalidate nothing at once.
 * Before: SIZE AUTO never built a histogram, and the counters of a cursor went on across the DDL. V$SQL had no LOADS nor INVALIDATIONS.
 * With git stash all cases fall except the WITNESS.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

describe('what a WHERE clause leaves behind, and what a DDL undoes', () => {
  let server: LinuxServer;
  const sql = async (...lines: string[]): Promise<string> => String(await server.executeCommand(
    `su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\nSET LINESIZE 150 PAGESIZE 0 FEEDBACK OFF TRIMSPOOL ON\n${lines.join('\n')}\nEXIT\nEOF`));
  const HISTOGRAMS = "SELECT column_name || ' ' || histogram || ' ' || num_buckets FROM dba_tab_col_statistics WHERE owner = 'SYSTEM' AND table_name = 'SPREAD' ORDER BY column_name;";
  const COUNT = 'SELECT COUNT(*) FROM system.spread WHERE flat = 3';
  const CURSOR = `SELECT 'cursor ' || executions || ' ' || loads || ' ' || invalidations FROM v$sql WHERE sql_text = '${COUNT}';`;
  const cursors = (text: string): string[] => text.match(/^cursor .*$/gm) ?? [];

  beforeAll(async () => {
    server = new LinuxServer('linux-server', 'ORA', 0, 0);
    await sql('CREATE TABLE system.spread (id NUMBER, flat NUMBER, skewed NUMBER, wide NUMBER, popular NUMBER, unused NUMBER);',
      'INSERT INTO system.spread SELECT LEVEL, MOD(LEVEL, 10), CASE WHEN LEVEL <= 40 THEN 1 ELSE 2 END, MOD(LEVEL, 5000), CASE WHEN LEVEL <= 40000 THEN 1 ELSE LEVEL END, CASE WHEN LEVEL <= 40 THEN 1 ELSE 2 END FROM dual CONNECT BY LEVEL <= 60000;',
      'COMMIT;', `${COUNT};`, 'SELECT COUNT(*) FROM system.spread WHERE skewed > 1;', 'SELECT COUNT(*) FROM system.spread WHERE wide = 3;', 'SELECT COUNT(*) FROM system.spread WHERE popular = 3;');
  }, 60_000);

  it('WITNESS: the column nobody filtered on gets no histogram', async () => {
    expect(await sql("EXEC DBMS_STATS.GATHER_TABLE_STATS('SYSTEM', 'SPREAD')", HISTOGRAMS)).toMatch(/^UNUSED NONE 1$/m);
  });

  it('builds the histograms the past queries call for', async () => {
    const out = await sql("EXEC DBMS_STATS.GATHER_TABLE_STATS('SYSTEM', 'SPREAD')", HISTOGRAMS);
    for (const line of ['ID NONE 1', 'FLAT FREQUENCY 10', 'SKEWED FREQUENCY 2', 'WIDE NONE 1']) expect(out).toMatch(new RegExp(`^${line}$`, 'm'));
    expect(out).toMatch(/^POPULAR HYBRID \d+$/m);
  });

  it('looks at the values alone with SIZE SKEWONLY', async () => {
    const out = await sql("EXEC DBMS_STATS.GATHER_TABLE_STATS('SYSTEM', 'SPREAD', method_opt => 'FOR ALL COLUMNS SIZE SKEWONLY')", HISTOGRAMS);
    expect(out).toMatch(/^UNUSED FREQUENCY 2$/m);
    expect(out).toMatch(/^ID NONE 1$/m);
  });

  it('starts the counters again after a DDL on the table, not after a collection', async () => {
    const out = await sql(CURSOR, `${COUNT};`, CURSOR, 'CREATE INDEX system.spread_flat ON system.spread (flat);', CURSOR, `${COUNT};`, CURSOR,
      'ALTER INDEX system.spread_flat REBUILD;', `${COUNT};`, "COMMENT ON TABLE system.spread IS 'x';", CURSOR);
    expect(cursors(out)).toEqual(['cursor 1 1 0', 'cursor 2 1 0', 'cursor 2 1 1', 'cursor 1 2 1', 'cursor 1 3 2']);
  });
});

/*
 * UPDATE by an indexed key. Measured before the change on 20 000 rows: 1500 UPDATE by primary key in a PL/SQL block took 4.0 s, 1.0 s of it to walk
 * the whole table for each statement (the index already named the row) and 1.5 s to sample again the row length of 500 rows for each plan.
 * After it: 1.06 s. The cases count the rows visited and the samples taken, not the time.
 *
 * Discriminated with `git stash push -- src/database`: 4 of the 7 cases fall. The full scan without an index, the block noted for the row and
 * the update after a rollback pass either way: a witness and two non-regressions of the scan that was changed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { getOracleDatabase, resetAllOracleInstances } from '@/terminal/commands/database';
import { createSqlPlusRunner, type SqlPlusRunner } from '../../debug/oracle/_oracle-dump';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
  vi.restoreAllMocks();
});

const ROWS = 3000;

function lab(): { sql: SqlPlusRunner; db: ReturnType<typeof getOracleDatabase> } {
  const server = new LinuxServer('linux-server', 'ora-keyed', 0, 0);
  const db = getOracleDatabase(server.id);
  const sql = createSqlPlusRunner(server);
  sql.execute('CREATE TABLE big (id NUMBER PRIMARY KEY, grp NUMBER, amount NUMBER);');
  sql.execute(`INSERT INTO big SELECT level, MOD(level, 100), level FROM dual CONNECT BY level <= ${ROWS};`);
  sql.execute('COMMIT;');
  return { sql, db };
}

function visitedBy(run: () => void, db: ReturnType<typeof getOracleDatabase>): number {
  const begin = vi.spyOn(db.storage, 'beginUpdateScan');
  run();
  return begin.mock.results.reduce((sum, { value }) => sum + (value as { next: number }).next, 0);
}

describe('UPDATE by an indexed key', () => {
  it('visits the row named by the primary key and no other', () => {
    const { sql, db } = lab();
    expect(visitedBy(() => { expect(sql.execute('UPDATE big SET amount = -1 WHERE id = 2900;')).toContain('1 row updated'); }, db)).toBe(1);
    expect(sql.execute('SELECT COUNT(*) FROM big WHERE amount = -1;')).toMatch(/^\s+1$/m);
  });

  it('visits nothing for a key that no row has', () => {
    const { sql, db } = lab();
    expect(visitedBy(() => { expect(sql.execute('UPDATE big SET amount = -1 WHERE id = 99999;')).toContain('0 rows updated'); }, db)).toBe(0);
  });

  it('visits the whole table without an index (witness)', () => {
    const { sql, db } = lab();
    expect(visitedBy(() => { expect(sql.execute('UPDATE big SET amount = -1 WHERE grp = 7;')).toContain('30 rows updated'); }, db)).toBe(ROWS);
  });

  it('visits every row that shares a key of a non-unique index, and moves the rows to their new key', () => {
    const { sql, db } = lab();
    sql.execute('CREATE INDEX big_grp ON big(grp);');
    expect(visitedBy(() => { expect(sql.execute('UPDATE big SET grp = 700 WHERE grp = 7;')).toContain('30 rows updated'); }, db)).toBe(30);
    expect(sql.execute('SELECT COUNT(*) FROM big WHERE grp = 700;')).toMatch(/^\s+30$/m);
    expect(sql.execute('SELECT COUNT(*) FROM big WHERE grp = 7;')).toMatch(/^\s+0$/m);
  });

  it('notes the change on the row it touched, not on the first ones of the table', () => {
    const { sql, db } = lab();
    const noted = vi.spyOn(db.storage as unknown as { noteChangedRows(schema: string, table: string, from: number, to: number): void }, 'noteChangedRows');
    sql.execute('UPDATE big SET amount = -1 WHERE id = 2900;');
    expect(noted.mock.calls.filter(([, table]) => table.toUpperCase() === 'BIG').map(([, , from, to]) => [from, to])).toEqual([[2899, 2899]]);
  });

  it('finds the row again after a rollback has put the table back', () => {
    const { sql } = lab();
    sql.execute('DELETE FROM big WHERE id < 1000;');
    sql.execute('ROLLBACK;');
    expect(sql.execute('UPDATE big SET amount = -5 WHERE id = 2900;')).toContain('1 row updated');
    expect(sql.execute('SELECT id FROM big WHERE amount = -5;')).toMatch(/^\s+2900$/m);
  });

  it('samples the row length once while the number of rows does not change', () => {
    const { sql, db } = lab();
    const sampled = vi.spyOn(db.instance.statistics!, 'rowLengthOf');
    sql.execute('BEGIN FOR i IN 1..40 LOOP UPDATE big SET amount = amount + 1 WHERE id = i; END LOOP; END;');
    expect(sampled.mock.calls.filter(([, table, rows]) => table.toUpperCase() === 'BIG' && rows === 500).length).toBeLessThanOrEqual(1);
    expect(sql.execute('SELECT amount FROM big WHERE id = 40;')).toMatch(/^\s+41$/m);
  });
});

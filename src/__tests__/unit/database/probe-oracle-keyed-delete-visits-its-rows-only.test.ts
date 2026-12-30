/*
 * DELETE by an indexed key. Measured before the change on 20 000 rows: 1500 DELETE by primary key in one PL/SQL block took 227 s. Each deletion
 * threw the index away, so the next plan measured the index again on every row, the index was built again and every row was numbered again; with
 * `id = i * 7` the index was not used at all. After it: about 1 s. The cases count the rows visited, the indexes built and the plans made, not the time.
 *
 * Discriminated with `git stash push -u -- src/database`: 4 of the 7 cases fall. The full scan without an index, the comparison of the index with a
 * full scan and the ROWID after a rollback pass either way: a witness and two non-regressions of the index and of the row numbers now kept.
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

type Database = ReturnType<typeof getOracleDatabase>;

function lab(): { sql: SqlPlusRunner; db: Database } {
  const server = new LinuxServer('linux-server', 'ora-keyed', 0, 0);
  const db = getOracleDatabase(server.id);
  const sql = createSqlPlusRunner(server);
  sql.execute('CREATE TABLE big (id NUMBER PRIMARY KEY, grp NUMBER, amount NUMBER);');
  sql.execute(`INSERT INTO big SELECT level, MOD(level, 100), level FROM dual CONNECT BY level <= ${ROWS};`);
  sql.execute('COMMIT;');
  return { sql, db };
}

function visitedBy(name: 'beginDeleteScan' | 'beginUpdateScan', run: () => void, db: Database): number {
  const begin = vi.spyOn(db.storage, name);
  run();
  return begin.mock.results.reduce((sum, { value }) => sum + (value as { next: number }).next, 0);
}

function valueOf(sql: SqlPlusRunner, query: string): number {
  return Number(/^\s+(-?\d+)$/m.exec(sql.execute(query))?.[1]);
}

describe('DELETE by an indexed key', () => {
  it('visits the row named by the primary key and no other', () => {
    const { sql, db } = lab();
    expect(visitedBy('beginDeleteScan', () => { expect(sql.execute('DELETE FROM big WHERE id = 2900;')).toContain('1 row deleted'); }, db)).toBe(1);
    expect(valueOf(sql, 'SELECT COUNT(*) FROM big;')).toBe(ROWS - 1);
    expect(valueOf(sql, 'SELECT COUNT(*) FROM big WHERE amount = 2900;')).toBe(0);
  });

  it('visits the whole table without an index (witness)', () => {
    const { sql, db } = lab();
    expect(visitedBy('beginDeleteScan', () => { expect(sql.execute('DELETE FROM big WHERE grp = 7;')).toContain('30 rows deleted'); }, db)).toBe(ROWS);
    expect(valueOf(sql, 'SELECT COUNT(*) FROM big;')).toBe(ROWS - 30);
  });

  it('keeps the index through the deletions of a PL/SQL loop instead of building it again', () => {
    const { sql, db } = lab();
    sql.execute('DELETE FROM big WHERE id = 1;');
    const builds = db.storage.getIndexRuntimeStats().builds;
    sql.execute('BEGIN FOR i IN 2..200 LOOP DELETE FROM big WHERE id = i; END LOOP; END;');
    expect(db.storage.getIndexRuntimeStats().builds).toBe(builds);
    expect(valueOf(sql, 'SELECT COUNT(*) FROM big;')).toBe(ROWS - 200);
  });

  it('plans a static statement once per block', () => {
    const { sql, db } = lab();
    const planned = vi.spyOn(db.planGenerator, 'generate');
    sql.execute('BEGIN FOR i IN 1..40 LOOP DELETE FROM big WHERE id = i; END LOOP; END;');
    expect(planned.mock.calls.filter(([statement]) => statement.type === 'DeleteStatement')).toHaveLength(1);
    expect(valueOf(sql, 'SELECT COUNT(*) FROM big;')).toBe(ROWS - 40);
  });

  it('uses the index when the key is a numeric expression of constants, and when a loop variable is part of it', () => {
    const { sql, db } = lab();
    expect(visitedBy('beginUpdateScan', () => sql.execute('UPDATE big SET amount = -1 WHERE id = (10 + 2) * 7;'), db)).toBe(1);
    expect(visitedBy('beginDeleteScan', () => sql.execute('BEGIN FOR i IN 1..10 LOOP DELETE FROM big WHERE id = i * 7; END LOOP; END;'), db)).toBe(10);
    expect(valueOf(sql, 'SELECT id FROM big WHERE amount = -1;')).toBe(84);
    expect(valueOf(sql, 'SELECT COUNT(*) FROM big WHERE id <= 70;')).toBe(60);
  });

  it('answers by the index what a full scan answers, after mixed deletions, insertions, key changes and a rollback', () => {
    const { sql } = lab();
    sql.execute('CREATE INDEX big_grp ON big(grp);');
    const agree = (): void => {
      for (const key of [0, 3, 7, 50, 99, 700]) {
        expect(valueOf(sql, `SELECT NVL(SUM(id), 0) FROM big WHERE grp = ${key};`)).toBe(valueOf(sql, `SELECT NVL(SUM(id), 0) FROM big WHERE grp + 0 = ${key};`));
      }
    };
    agree();
    sql.execute('BEGIN FOR i IN 1..60 LOOP DELETE FROM big WHERE id = i * 13; UPDATE big SET grp = 700 WHERE id = i * 13 + 1; INSERT INTO big VALUES (5000 + i, 3, i); END LOOP; END;');
    agree();
    sql.execute('DELETE FROM big WHERE grp = 50;');
    agree();
    expect(valueOf(sql, 'SELECT COUNT(*) FROM big WHERE grp = 700;')).toBe(60);
    sql.execute('ROLLBACK;');
    agree();
    expect(valueOf(sql, 'SELECT SUM(id) FROM big;')).toBe(ROWS * (ROWS + 1) / 2);
  });

  it('gives a deleted row its ROWID back after a rollback', () => {
    const { sql } = lab();
    const rowid = (): string | undefined => /AAA\S+/.exec(sql.execute('SELECT ROWID FROM big WHERE id = 1500;'))?.[0];
    const before = rowid();
    expect(before).toBeDefined();
    sql.execute('BEGIN FOR i IN 1400..1600 LOOP DELETE FROM big WHERE id = i; END LOOP; END;');
    sql.execute('ROLLBACK;');
    expect(rowid()).toBe(before);
  });
});

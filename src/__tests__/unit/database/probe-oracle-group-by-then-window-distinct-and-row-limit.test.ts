/**
 * What follows GROUP BY in a query block: analytic functions, DISTINCT, ORDER BY, then the row limiting clause. Authority: Oracle 19c SQL Language Reference, page SELECT (row_limiting_clause: OFFSET, FETCH FIRST|NEXT, the count defaults to 1 row,
 * WITH TIES returns the rows that have the same sort key as the last row fetched and none without ORDER BY) and page Analytic Functions (analytic functions are the last operations performed except the final ORDER BY, all GROUP BY clauses are completed before).
 * Found because the RMAN book asked for 11 rows of a GROUP BY and got 19: OFFSET, FETCH and DISTINCT were parsed and ignored after GROUP BY, WITH TIES everywhere, FETCH FIRST ROW ONLY was refused, and an analytic function over groups was ORA-00904.
 * Discriminated with git stash on src/database: 8 of the 9 cases fall. The witness (the same clauses without GROUP BY) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

let lab: RmanLab;
const rows = (statement: string): string[] => lab.sql(lab.prod, statement).split('\n').map(line => line.trim().replace(/\s+/g, ' ')).filter(line => /^\d/.test(line) && !/rows selected/.test(line));

beforeEach(async () => {
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'CREATE TABLE numbers AS SELECT level n FROM dual CONNECT BY level <= 30;');
});

it('WITNESS — ORDER BY, DISTINCT and FETCH FIRST without GROUP BY', () => {
  expect(rows('SELECT DISTINCT MOD(n, 10) a FROM numbers ORDER BY a FETCH FIRST 3 ROWS ONLY;')).toEqual(['0', '1', '2']);
});

describe('row limiting clause', () => {
  it('limits the groups', () => {
    expect(rows('SELECT MOD(n, 10) a, COUNT(*) FROM numbers GROUP BY MOD(n, 10) ORDER BY a FETCH FIRST 3 ROWS ONLY;')).toEqual(['0 3', '1 3', '2 3']);
  });

  it('skips groups with OFFSET, after HAVING', () => {
    expect(rows('SELECT MOD(n, 10) a, SUM(n) FROM numbers GROUP BY MOD(n, 10) HAVING MOD(n, 10) > 2 ORDER BY a OFFSET 2 ROWS FETCH NEXT 2 ROWS ONLY;')).toEqual(['5 45', '6 48']);
  });

  it('WITH TIES keeps the rows that share the last sort key, grouped, plain, on a view and after a set operation', () => {
    expect(rows('SELECT MOD(n, 4) a, COUNT(*) c FROM numbers GROUP BY MOD(n, 4) ORDER BY c DESC FETCH FIRST 1 ROW WITH TIES;')).toHaveLength(2);
    expect(rows('SELECT n FROM numbers ORDER BY MOD(n, 3) FETCH FIRST 2 ROWS WITH TIES;')).toHaveLength(10);
    expect(rows('SELECT 1 v FROM numbers UNION ALL SELECT 2 FROM numbers ORDER BY 1 FETCH FIRST 5 ROWS WITH TIES;')).toHaveLength(30);
    expect(lab.sql(lab.prod, 'SELECT status FROM dba_tablespaces ORDER BY status FETCH FIRST 1 ROW WITH TIES;').match(/ONLINE/g)!.length).toBeGreaterThan(3);
  });

  it('WITH TIES returns no additional row without ORDER BY, and the count defaults to one row', () => {
    expect(rows('SELECT 7 v FROM numbers FETCH FIRST 2 ROWS WITH TIES;')).toHaveLength(2);
    expect(rows('SELECT n FROM numbers ORDER BY n DESC FETCH FIRST ROW ONLY;')).toEqual(['30']);
  });
});

it('DISTINCT is applied to the groups', () => {
  expect(rows('SELECT DISTINCT COUNT(*) FROM numbers GROUP BY MOD(n, 10);')).toEqual(['3']);
});

describe('analytic functions over groups', () => {
  it('ranks the groups by an aggregate', () => {
    expect(rows('SELECT MOD(n, 4) a, COUNT(*) c, RANK() OVER (ORDER BY COUNT(*) DESC) r FROM numbers GROUP BY MOD(n, 4) ORDER BY r, a;')).toEqual(['1 8 1', '2 8 1', '0 7 3', '3 7 3']);
  });

  it('sums the sums, inside a larger expression', () => {
    expect(rows('SELECT MOD(n, 4) a, SUM(n) s, ROUND(100 * SUM(n) / SUM(SUM(n)) OVER (), 1) p FROM numbers GROUP BY MOD(n, 4) ORDER BY a;')).toEqual(['0 112 24.1', '1 120 25.8', '2 128 27.5', '3 105 22.6']);
  });

  it('is allowed in ORDER BY only', () => {
    expect(rows('SELECT MOD(n, 4) a, SUM(n) FROM numbers GROUP BY MOD(n, 4) ORDER BY RANK() OVER (ORDER BY SUM(n) DESC) FETCH FIRST 2 ROWS ONLY;')).toEqual(['2 128', '1 120']);
  });
});

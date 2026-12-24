/**
 * Aggregates and analytic functions against Oracle Database Free 23.26.4 (docker, batteries b91-b96): an expression over the key of a ROLLUP / CUBE / GROUPING SETS row sees the nulled key (`nvl(g,'T')`, `case when grouping(g)=1 ...`);
 * an analytic function nested in an expression (`'x' || sum(v) over (...)`, `v - lag(v) over (...)`) is evaluated; the default frame of an analytic function with ORDER BY is RANGE UNBOUNDED PRECEDING AND CURRENT ROW, so peers are included;
 * RANGE n PRECEDING / FOLLOWING works on a numeric key; RATIO_TO_REPORT, MEDIAN, STDDEV, VARIANCE, STDDEV_POP, STDDEV_SAMP, VAR_POP and VAR_SAMP exist as analytic functions; SUM / AVG(DISTINCT) deduplicate, MEDIAN(DISTINCT) is ORA-30482;
 * `agg KEEP (DENSE_RANK FIRST|LAST ORDER BY ...)` aggregates the rows ranked first or last; a DATE concatenated with || uses NLS_DATE_FORMAT.
 * The ratchet fact behind all of it: the lab is built from the real-box batteries it was read from.
 * Not closed (TODO.md): the 38-digit precision of AVG / STDDEV / VARIANCE (a JavaScript double prints 17 digits), KEEP ... OVER (...), NTH_VALUE ... FROM LAST / IGNORE NULLS, LISTAGG ... OVER (...), DISTINCT inside an analytic call.
 * Discrimination (git stash -- src/database): the ten cases of the first commit failed 10 of 10 before it (the first one too: a function over an aggregate in a plain GROUP BY, `round(avg(v),1)`, was evaluated on the first row of the group); the two cases of
 * `aggregates inside expressions without GROUP BY`, added with the second commit, fail before it (an aggregate wrapped in a function or CASE did not make the query one group, ORA-00937 was not raised for a column beside an aggregate inside an expression).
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

const SETUP = [
  'create table c##w (g varchar2(2), v number, d date);',
  "insert into c##w values ('a',1,date '2024-01-01');",
  "insert into c##w values ('a',2,date '2024-01-02');",
  "insert into c##w values ('a',2,date '2024-01-03');",
  "insert into c##w values ('b',5,date '2024-01-04');",
  "insert into c##w values ('b',null,date '2024-01-05');",
  'commit;',
];
const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset pagesize 0 linesize 200\n${SETUP.join('\n')}\n${lines.join('\n')}\nEXIT\nEOF`);
const tagged = (out: string, tag: string) => out.split('\n').map(line => line.trimEnd()).filter(line => line.startsWith(`${tag}:`)).map(line => line.slice(tag.length + 1));

describe('GROUP BY ROLLUP / CUBE / GROUPING SETS rows', () => {
  it('a function over the key and over aggregates of a plain GROUP BY', async () => {
    expect(tagged(await sql("select 'p:' || upper(g) || ':' || round(avg(v),1) || ':' || nvl(max(v),0) from c##w group by g order by 1;"), 'p')).toEqual(['A:1.7:2', 'B:5:5']);
  });
  it('nvl over a nulled key, an expression over aggregates, CASE with GROUPING', async () => {
    const out = await sql("select 'r:' || nvl(g,'T') || ':' || sum(v) from c##w group by rollup(g) order by 1;", "select 'c:' || case when grouping(g)=1 then 'ALL' else g end || ':' || round(sum(v)/count(*),2) || ':' || upper(g) || ':' || (sum(v)+1) from c##w group by rollup(g) order by 1;");
    expect(tagged(out, 'r')).toEqual(['T:10', 'a:5', 'b:5']);
    expect(tagged(out, 'c')).toEqual(['ALL:2::11', 'a:1.67:A:6', 'b:2.5:B:6']);
  });
  it('CUBE and GROUPING SETS', async () => {
    const out = await sql("select 'g:' || nvl(g,'T') || ':' || count(*) || ':' || grouping_id(g) from c##w group by grouping sets (g, ()) order by 1;", "select 'u:' || nvl(g,'T') || nvl(to_char(v),'N') || ':' || grouping(g) || count(*) from c##w group by cube(g, v) order by 1;");
    expect(tagged(out, 'g')).toEqual(['T:5:1', 'a:3:0', 'b:2:0']);
    expect(tagged(out, 'u')).toHaveLength(11);
    expect(tagged(out, 'u')[0]).toBe('T1:11');
  });
});

describe('analytic functions', () => {
  it('nested in an expression, the default frame includes the peers', async () => {
    const out = await sql("select 'n:' || g || ':' || v || ':' || sum(v) over (order by v) || ':' || count(*) over (order by v) || ':' || last_value(v) over (order by v) from c##w order by v nulls last, g;");
    expect(tagged(out, 'n')).toEqual(['a:1:1:1:1', 'a:2:5:3:2', 'a:2:5:3:2', 'b:5:10:4:5', 'b::10:5:']);
  });
  it('an offset from another analytic call, a ratio, CASE over ROW_NUMBER', async () => {
    const out = await sql("select 'o:' || (v - nvl(lag(v) over (order by d), 0)) || ':' || round(v / sum(v) over (), 2) from c##w where v is not null order by d;", "select 'k:' || v || ':' || case when row_number() over (order by d) = 1 then 'first' else 'other' end from c##w order by d;");
    expect(tagged(out, 'o')).toEqual(['1:.1', '1:.2', '0:.2', '3:.5']);
    expect(tagged(out, 'k')[0]).toBe('1:first');
  });
  it('RANGE n PRECEDING / FOLLOWING on a numeric key, ROWS unchanged', async () => {
    const out = await sql("select 'a:' || v || ':' || sum(v) over (order by v range between 1 preceding and 1 following) from c##w where v is not null order by v;", "select 'b:' || v || ':' || sum(v) over (order by v rows between 1 preceding and 1 following) from c##w where v is not null order by v, g;");
    expect(tagged(out, 'a')).toEqual(['1:5', '2:5', '2:5', '5:5']);
    expect(tagged(out, 'b')).toEqual(['1:3', '2:5', '2:9', '5:7']);
  });
  it('RATIO_TO_REPORT, MEDIAN and the statistical functions as analytic functions', async () => {
    const out = await sql("select 'r:' || g || ':' || v || ':' || ratio_to_report(v) over (partition by g) || ':' || ratio_to_report(v) over () from c##w order by d;", "select 's:' || g || ':' || round(stddev(v) over (partition by g), 4) || ':' || round(variance(v) over (partition by g), 4) || ':' || median(v) over (partition by g) || ':' || stddev_pop(v) over () from c##w order by d;");
    expect(tagged(out, 'r')).toEqual(['a:1:.2:.1', 'a:2:.4:.2', 'a:2:.4:.2', 'b:5:1:.5', 'b:::']);
    expect(tagged(out, 's')[0]).toBe('a:.5774:.3333:2:1.5');
  });
});

describe('aggregates inside expressions without GROUP BY (b99, b100)', () => {
  it('a function, a CASE or an arithmetic expression around an aggregate makes the query one group', async () => {
    const out = await sql("select 'a:' || round(avg(v),1) || ':' || nvl(max(v),0) from c##w;", "select 'b:' || length(max(g)) || ':' || upper(max(g)) || count(*) from c##w;", "select 'c:' || case when count(*) > 2 then 'many' else 'few' end || ':' || (max(v) - min(v)) || ':' || to_char(sum(v),'999.99') from c##w;");
    expect(tagged(out, 'a')).toEqual(['2.5:5']);
    expect(tagged(out, 'b')).toEqual(['1:B5']);
    expect(tagged(out, 'c')).toEqual(['many:4:  10.00']);
  });
  it('a column outside the aggregate is ORA-00937, the marker under it; SYSDATE is a constant', async () => {
    const out = await sql("select 'i:' || length(g) || max(v) from c##w;", 'select count(*), sysdate - sysdate from c##w;');
    expect(out).toContain('ORA-00937: not a single-group group function');
    expect(out).toMatch(/\n {22}\*\n/);
    expect(out).toMatch(/\b5\s+0\b/);
  });
});

describe('aggregates', () => {
  it('SUM and AVG deduplicate with DISTINCT, MEDIAN(DISTINCT) is ORA-30482', async () => {
    const out = await sql("select 'd:' || sum(distinct v) || ':' || count(distinct v) from c##w;", "select 'e:' || g || sum(distinct v) from c##w group by g order by g;", 'select median(distinct v) from c##w;');
    expect(tagged(out, 'd')).toEqual(['8:3']);
    expect(tagged(out, 'e')).toEqual(['a3', 'b5']);
    expect(out).toContain('ORA-30482: DISTINCT option not allowed for this function');
  });
  it('KEEP (DENSE_RANK FIRST / LAST ORDER BY ...)', async () => {
    const out = await sql("select 'k:' || max(v) keep (dense_rank first order by d) || '|' || min(v) keep (dense_rank last order by d) || '|' || sum(v) keep (dense_rank first order by v) || '|' || count(*) keep (dense_rank last order by v) from c##w;", "select 'g:' || g || max(v) keep (dense_rank first order by d desc) from c##w group by g order by g;");
    expect(tagged(out, 'k')).toEqual(['1||1|1']);
    expect(tagged(out, 'g')).toEqual(['a2', 'b']);
  });
  it('a DATE concatenated with || uses NLS_DATE_FORMAT', async () => {
    const out = await sql("select 'k:' || g || ':' || min(d) keep (dense_rank first order by v nulls first) from c##w group by g order by g;");
    expect(tagged(out, 'k')).toEqual(['a:01-JAN-24', 'b:05-JAN-24']);
  });
});

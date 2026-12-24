/**
 * NLS_SORT, NLS_COMP and NLSSORT against Oracle Database Free 23.26.4 (docker, batteries b82-b86): ORDER BY follows NLS_SORT whatever NLS_COMP is (BINARY_CI folds case, BINARY_AI folds case and accents, FRENCH / GERMAN / SPANISH / GENERIC_M are
 * linguistic); the comparison operators, IN, BETWEEN, LIKE, DISTINCT, GROUP BY and MIN / MAX follow NLS_SORT only when NLS_COMP is LINGUISTIC or ANSI; NLSSORT(text [, 'NLS_SORT=name']) returns the sort key as RAW (`614200` for BINARY 'aB',
 * `616200` for BINARY_CI and BINARY_AI, `656200` for 'éB' in BINARY_AI), null for a null or empty text, ORA-12702 for a bad parameter string, ORA-00938 / ORA-00939 for the argument count; REGEXP_LIKE (absent before this change) is a condition.
 * Not closed (TODO.md): the ties inside a linguistic sort that real Oracle orders by its own secondary rules (SWEDISH puts É before e), the sorts other than FRENCH / GERMAN / SPANISH / SWEDISH / GENERIC_M, which are mapped to the ICU collation of the
 * language and were not measured, the exact key bytes of a linguistic NLSSORT, NLSSORT typed RAW (DUMP says Typ=96), REGEXP_LIKE in a SELECT list (ORA-00920 on the real box).
 * Discrimination (git stash -- src/database): 14 of 16 cases fail before; the witness (BINARY order) and the BINARY-comparison case pass either way.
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
  'create table c##so (n varchar2(10), k number);',
  ...[['b', 1], ['A', 2], ['a', 3], ['B', 4], ['é', 5], ['e', 6], ['Z', 7], ['z', 8], ['É', 9], ['ä', 10]].map(([n, k]) => `insert into c##so values ('${n}', ${k});`),
  'commit;',
];
const sql = (...lines: string[]) => server.executeCommand(`NLS_LANG=AMERICAN_AMERICA.AL32UTF8 sqlplus -s / as sysdba <<'EOF'\nset pagesize 0 linesize 150\n${SETUP.join('\n')}\n${lines.join('\n')}\nEXIT\nEOF`);
const ordered = (sort: string) => `select 'R=' || listagg(n, ',') within group (order by n, k) from c##so;`.replace('R=', `${sort}=`);
const result = (out: string, label: string) => new RegExp(`${label}=(.*)`).exec(out)?.[1]?.trim();
const count = (where: string) => `select 'C=' || count(*) from c##so where ${where};`;

describe('ORDER BY follows NLS_SORT', () => {
  it('witness: BINARY is byte order', async () => {
    expect(result(await sql(ordered('B')), 'B')).toBe('A,B,Z,a,b,e,z,É,ä,é');
  });
  it.each([
    ['binary_ci', 'A,a,b,B,e,Z,z,ä,é,É'],
    ['binary_ai', 'A,a,ä,b,B,é,e,É,Z,z'],
    ['french', 'A,a,ä,B,b,e,É,é,Z,z'],
    ['german', 'a,A,ä,b,B,e,é,É,z,Z'],
    ['spanish', 'A,a,ä,B,b,e,É,é,Z,z'],
    ['generic_m', 'a,A,ä,b,B,e,é,É,z,Z'],
  ])('%s', async (sort, expected) => {
    expect(result(await sql(`alter session set nls_sort=${sort};`, ordered('S')), 'S')).toBe(expected);
  });
});

describe('NLS_COMP decides where NLS_SORT applies to a condition', () => {
  it('BINARY comparison ignores NLS_SORT', async () => {
    expect(result(await sql('alter session set nls_sort=binary_ci;', count("n = 'a'")), 'C')).toBe('1');
  });
  it('LINGUISTIC comparison follows it: =, IN, LIKE, BETWEEN, >', async () => {
    const out = await sql('alter session set nls_sort=binary_ci;', 'alter session set nls_comp=linguistic;', count("n = 'a'"), count("n in ('a', 'z')"), count("n like 'A%'"), count("n between 'a' and 'b'"), count("n > 'B'"));
    expect([...out.matchAll(/C=(\d+)/g)].map(match => match[1])).toEqual(['2', '4', '2', '4', '6']);
  });
  it('ANSI follows it too, and BINARY_AI folds the accents', async () => {
    const out = await sql('alter session set nls_sort=binary_ai;', 'alter session set nls_comp=ansi;', count("n = 'e'"), count("n like 'e%'"));
    expect([...out.matchAll(/C=(\d+)/g)].map(match => match[1])).toEqual(['3', '3']);
  });
  it('DISTINCT, GROUP BY and MIN / MAX use the collation', async () => {
    const out = await sql('alter session set nls_sort=binary_ci;', 'alter session set nls_comp=linguistic;', "select 'D=' || count(*) from (select distinct n from c##so);", "select 'G=' || count(*) from (select n from c##so group by n);", "select 'M=' || min(n) from c##so;");
    expect(result(out, 'D')).toBe('6');
    expect(result(out, 'G')).toBe('6');
    expect(result(out, 'M')).toBe('A');
  });
});

describe('NLSSORT', () => {
  it('keys of BINARY, BINARY_CI and BINARY_AI', async () => {
    const out = await sql("select 'K=' || rawtohex(nlssort('aB','nls_sort=binary')) || '|' || rawtohex(nlssort('aB','nls_sort=binary_ci')) || '|' || rawtohex(nlssort('éB','nls_sort=binary_ai')) from dual;");
    expect(result(out, 'K')).toBe('614200|616200|656200');
  });
  it('the key of the session sort when there is no parameter, equality of two keys', async () => {
    const out = await sql('alter session set nls_sort=binary_ci;', "select 'K=' || rawtohex(nlssort('Ab')) from dual;", count("nlssort(n) = nlssort('A')"));
    expect(result(out, 'K')).toBe('616200');
    expect(result(out, 'C')).toBe('2');
  });
  it('ORDER BY NLSSORT sorts like the collation', async () => {
    const out = await sql("select 'S=' || listagg(n, ',') within group (order by nlssort(n, 'nls_sort=binary_ai'), k) from c##so;");
    expect(result(out, 'S')).toBe('A,a,ä,b,B,é,e,É,Z,z');
  });
  it('a bad parameter string is ORA-12702, the argument count ORA-00938 / ORA-00939', async () => {
    expect(await sql("select nlssort('a', 'nls_sort=bogus') from dual;")).toContain('ORA-12702');
    expect(await sql("select nlssort('a', 'nls_sort=binary', 'x') from dual;")).toContain('ORA-00939');
    expect(await sql('select nlssort() from dual;')).toContain('ORA-00938');
  });
});

describe('REGEXP_LIKE', () => {
  it('is a condition with a case flag', async () => {
    const out = await sql(count("regexp_like(n, 'a', 'i')"), count("regexp_like(n, 'a')"));
    expect([...out.matchAll(/C=(\d+)/g)].map(match => match[1])).toEqual(['2', '1']);
  });
});

/*
 * Probe - the flashback version query (`VERSIONS BETWEEN SCN | TIMESTAMP`) and its six pseudo-columns, measured on Oracle Database 19.3 (container
 * ora19, captures cag15, cag16, cag30, cag31): one row per row version, newest transaction first, the last changed row first inside a transaction,
 * the versions that predate the window last with NULL start columns; and which DDL ends the readable history (every CREATE, ALTER and TRUNCATE of
 * the table but the addition of a nullable column, for AS OF as for VERSIONS).
 *
 * Measured before the change: ORA-00933 on every VERSIONS clause; AS OF SCN before an `ADD (column)` was refused with ORA-01466.
 *
 * Discrimination (the sources put back to the parent commit): every case but the WITNESS (AS OF SCN) fails.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

let sqlplus: SqlPlusSubShell;

function sql(statement: string): string[] {
  return (sqlplus.processLine(statement).output ?? []).map((line) => line.replace(/\s+/g, ' ').trim()).filter((line) => line !== '');
}

function rows(statement: string): string[] {
  return sql(`${statement};`);
}

const refusal = (statement: string): string => sql(`${statement};`).find((line) => line.startsWith('ORA-')) ?? '';
const caret = (statement: string): number => (sqlplus.processLine(`${statement};`).output ?? []).find((line) => /^ *\*$/.test(line))?.indexOf('*') ?? -1;

beforeEach(() => {
  resetAllOracleInstances();
  const server = new LinuxServer('linux-server', 'DB');
  sqlplus = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']).subShell!;
  for (const line of [
    'set heading off feedback off pagesize 0 linesize 200',
    'create user holder identified by holder quota unlimited on users;', 'alter session set current_schema = holder;',
    'create table t (id number, v varchar2(10));',
    "insert into t values (1,'a');", "insert into t values (2,'b');", "insert into t values (3,'c');", 'commit;',
    "update t set v='a2' where id=1;", "update t set v='c2' where id=3;", 'commit;',
    "update t set v='a3' where id=1;", "update t set v='a4' where id=1;", 'delete from t where id=2;', 'commit;',
    "insert into t values (2,'bb');", 'commit;',
  ]) sqlplus.processLine(line);
});

const ALL = 'versions between scn minvalue and maxvalue';
const scnOf = (value: string): number => Number(rows(`select versions_startscn from t ${ALL} where v = '${value}' and versions_operation <> 'D'`)[0]);

describe('rows of a version query', () => {
  it('lists every version, newest transaction first, last changed row first', () => {
    expect(rows(`select id, v, versions_operation, nvl2(versions_endscn, 'ended', 'current') from t ${ALL}`)).toEqual([
      '2 bb I current', '2 b D current', '1 a4 U current', '3 c2 U current', '1 a2 U ended', '3 c I ended', '2 b I ended', '1 a I ended',
    ]);
  });

  it('ends a version at the SCN, time and transaction that start the next one', () => {
    expect(scnOf('a2')).toBeGreaterThan(scnOf('a'));
    expect(rows(`select count(*) from t ${ALL} where v = 'a' and versions_endscn = ${scnOf('a2')} and versions_endtime = scn_to_timestamp(${scnOf('a2')})`)).toEqual(['1']);
    expect(rows(`select count(distinct versions_xid) from t ${ALL}`)).toEqual(['4']);
    expect(rows(`select max(length(rawtohex(versions_xid))) from t ${ALL}`)).toEqual(['16']);
  });

  it('leaves the start columns of the versions older than the window empty', () => {
    expect(rows(`select id, v, nvl(versions_operation, '-'), nvl2(versions_startscn, 's', '-'), nvl2(versions_xid, 'x', '-') from t versions between scn ${scnOf('a2')} and maxvalue`)).toEqual([
      '2 bb I s x', '2 b D s x', '1 a4 U s x', '3 c2 U s x', '1 a2 U s x', '1 a - - -', '2 b - - -', '3 c - - -',
    ]);
  });

  it('ignores what happened after the window', () => {
    const scn = scnOf('a2');
    expect(rows(`select id, v, nvl2(versions_endscn, 'ended', 'current') from t versions between scn ${scn} and ${scn}`)).toEqual([
      '3 c2 current', '1 a2 current', '1 a ended', '2 b current', '3 c ended',
    ]);
    expect(rows(`select id, v from t ${ALL} as of scn ${scnOf('a')}`)).toEqual(['3 c', '2 b', '1 a']);
  });

  it('reads the rows of one INSERT SELECT in their order, and merges the changes of one transaction', () => {
    sql('create table u (id number, v varchar2(10));');
    sql("insert into u select level, 'u' || level from dual connect by level <= 3;");
    sql('commit;');
    sql('delete from u where id = 1;');
    sql("insert into u values (1, 'z');");
    sql("insert into u values (4, 'd');");
    sql("update u set v = 'dd' where id = 4;");
    sql("insert into u values (5, 'gone');");
    sql('delete from u where id = 5;');
    sql('commit;');
    expect(rows(`select id, v, versions_operation from u ${ALL}`)).toEqual(['4 dd I', '1 z I', '1 u1 D', '1 u1 I', '2 u2 I', '3 u3 I']);
  });

  it('hides the uncommitted changes, even those of the session', () => {
    sql("insert into t values (9,'x');");
    sql("update t set v = 'q' where id = 1;");
    expect(rows(`select count(*) from t ${ALL}`)).toEqual(['8']);
    sql('rollback;');
  });

  it('accepts timestamps', () => {
    expect(rows('select count(*) from t versions between timestamp minvalue and maxvalue')).toEqual(['8']);
    expect(rows('select count(*) from t versions between timestamp systimestamp and systimestamp')[0]).toBe('3');
  });
});

describe('the clause inside a statement', () => {
  it('keeps the pseudo-columns out of the star and reads them through an alias, an inline view and a view', () => {
    expect(rows(`select * from t ${ALL} where rownum = 1`)).toEqual(['2 bb']);
    expect(rows(`select x.id, x.versions_operation from t ${ALL} x where x.id = 3`)).toEqual(['3 U', '3 I']);
    expect(rows(`select count(*) from (select versions_xid x from t ${ALL})`)).toEqual(['8']);
    sql(`create view tv as select id, versions_operation o from t ${ALL};`);
    expect(rows('select count(*) from tv where o = \'U\'')).toEqual(['3']);
  });

  it('types the pseudo-columns', () => {
    sql(`create table t2 as select versions_startscn a, versions_starttime b, versions_xid c, versions_operation d from t ${ALL};`);
    expect(rows("select column_name || ' ' || data_type from dba_tab_columns where owner = 'HOLDER' and table_name = 'T2' order by column_id"))
      .toEqual(['A NUMBER', 'B TIMESTAMP(0)', 'C RAW', 'D VARCHAR2']);
  });

  it('leaves VERSIONS usable as a name', () => {
    sql('create table versions (versions number);');
    sql('insert into versions values (7);');
    expect(rows('select versions.versions from versions')).toEqual(['7']);
    expect(rows('select versions from versions versions')).toEqual(['7']);
  });
});

describe('refusals', () => {
  it('names the missing word', () => {
    expect(refusal('select versions_startscn from t')).toBe('ORA-00904: "VERSIONS_STARTSCN": invalid identifier');
    expect(refusal('select * from t versions between')).toBe('ORA-00905: missing keyword');
    expect(refusal('select * from t versions between scn minvalue')).toBe('ORA-00905: missing keyword');
    expect(refusal('select * from t versions between scn minvalue and')).toBe('ORA-00936: missing expression');
    expect(refusal('select * from t versions scn minvalue and maxvalue')).toBe('ORA-00933: SQL command not properly ended');
    expect(refusal('select * from t versions between foo minvalue and maxvalue')).toBe('ORA-00905: missing keyword');
    expect(refusal('select * from t versions between scn maxvalue and minvalue')).toBe('ORA-00904: "MINVALUE": invalid identifier');
  });

  it('checks the bounds', () => {
    const scn = scnOf('a2');
    expect(refusal(`select id, v from t versions between scn ${scn} and ${scn - 1}`)).toBe('ORA-30054: invalid upper limit snapshot expression');
    expect(caret(`select id, v from t versions between scn ${scn} and ${scn - 1}`)).toBe(18);
    expect(refusal('select id, v from t versions between scn 1 and maxvalue')).toBe('ORA-08181: specified number is not a valid system change number');
    expect(refusal(`select id, v from t versions between scn ${scn} and 99999999999`)).toBe('ORA-08181: specified number is not a valid system change number');
    expect(refusal('select id, v from t versions between scn null and maxvalue')).toBe('ORA-30055: NULL snapshot expression not allowed here');
    expect(refusal("select id, v from t versions between scn 'x' and maxvalue")).toBe('ORA-01722: invalid number');
    expect(caret("select id, v from t versions between scn 'x' and maxvalue")).toBe(41);
    expect(refusal('select id from t versions between timestamp systimestamp and systimestamp - 1')).toBe('ORA-30054: invalid upper limit snapshot expression');
    expect(refusal('select id from t versions between timestamp systimestamp and systimestamp + 1')).toBe('ORA-08186: invalid timestamp specified');
  });

  it('is refused on a view, a fixed view and the target of an UPDATE', () => {
    sql('create view plain as select * from t;');
    expect(refusal(`select id from plain ${ALL}`)).toBe('ORA-30051: VERSIONS clause not allowed here');
    expect(refusal(`select sid from v$session ${ALL}`)).toBe('ORA-30051: VERSIONS clause not allowed here');
    expect(refusal(`update t ${ALL} set v = 1`)).toBe('ORA-30051: VERSIONS clause not allowed here');
    expect(caret(`update t ${ALL} set v = 1`)).toBe(18);
  });
});

describe('the DDL that ends the history', () => {
  const PLAIN = ['add (z number)', 'add (z number default 5)'];
  const ENDING = ['add (z number default 5 not null)', 'modify (v varchar2(20))', 'rename column v to vv', 'drop column v', 'add constraint c8 check (id > 0)', 'modify (v default \'d\')'];

  it('WITNESS: AS OF SCN reads the past', () => {
    const scn = Number(rows('select current_scn from v$database')[0]);
    sql("update t set v = 'later';");
    sql('commit;');
    expect(rows(`select v from t as of scn ${scn} order by v`)).toEqual(['a4', 'bb', 'c2']);
  });

  it.each(PLAIN)('alter table t %s keeps it, with the default in the past rows', (change) => {
    const scn = scnOf('a2');
    sql(`alter table t ${change};`);
    expect(rows(`select count(*), min(nvl(z, 5)) from t versions between scn ${scn} and maxvalue`)).toEqual(['8 5']);
    expect(rows(`select count(*) from t as of scn ${scn}`)).toEqual(['3']);
  });

  it.each(ENDING)('alter table t %s ends it', (change) => {
    const scn = scnOf('a2');
    sql(`alter table t ${change};`);
    expect(refusal(`select count(*) from t versions between scn ${scn} and maxvalue`)).toBe('ORA-01466: unable to read data - table definition has changed');
    expect(refusal(`select count(*) from t as of scn ${scn}`)).toBe('ORA-01466: unable to read data - table definition has changed');
    expect(rows(`select count(*) from t ${ALL}`)).toEqual(['3']);
  });

  it('TRUNCATE ends it, CREATE INDEX and COMMENT do not', () => {
    const scn = scnOf('a2');
    sql('create index ti on t (v);');
    sql("comment on table t is 'x';");
    expect(rows(`select count(*) from t versions between scn ${scn} and maxvalue`)).toEqual(['8']);
    sql('truncate table t;');
    expect(rows(`select count(*) from t ${ALL}`)).toEqual(['0']);
    expect(refusal(`select count(*) from t versions between scn ${scn} and maxvalue`)).toBe('ORA-01466: unable to read data - table definition has changed');
  });

  it('keeps the ROWID of every version', () => {
    expect(rows(`select count(distinct rowid) from t ${ALL} where id in (1, 3)`)).toEqual(['2']);
  });
});

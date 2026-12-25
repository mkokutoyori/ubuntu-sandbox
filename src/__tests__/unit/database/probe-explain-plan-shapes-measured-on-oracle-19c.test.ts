/*
 * Probe - the shape of the plans EXPLAIN PLAN builds and the refusals of EXPLAIN PLAN and DBMS_XPLAN.DISPLAY, measured on Oracle Database 19.3
 * (container ora19, captures cag17 and cag32): which operation sits under which, on which object, with which predicates, and which operations have
 * no row, byte or cost estimate. The numbers themselves (cost, rows, bytes, hash) are the estimates of the simulator and are not compared.
 *
 * Measured before the change: no SORT AGGREGATE, COUNT STOPKEY, FILTER, HASH UNIQUE, VIEW, UNION-ALL; an UPDATE or a DELETE always scanned the table
 * and showed no predicate; CREATE TABLE and CREATE INDEX were explained as a bare SELECT STATEMENT; an unknown format was taken as TYPICAL.
 *
 * Discrimination (the sources put back to the parent commit): 39 of the 42 cases fail; the WITNESS, the sorted scan (`where a > 1 order by a`) and
 * the missing expression (`explain plan for select from dual`) pass either way.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

let sqlplus: SqlPlusSubShell;

const lines = (statement: string): string[] => (sqlplus.processLine(statement).output ?? []).map((line) => line.trimEnd());

function display(format: string): string[] {
  return lines(`select * from table(dbms_xplan.display(null, null, '${format}'));`);
}

function shapeOf(plan: readonly string[]): string[] {
  const steps = plan.flatMap((line) => {
    const step = /^\|(.) +(\d+) \| ?(.*?) *\| (.*?) *\|(.*)\|$/.exec(line);
    if (step === null) return [];
    const [, star, id, operation, name, estimates] = step;
    return [`${star.trim()}${id} ${operation}${name === '' ? '' : ` [${name}]`}${/[^ |]/.test(estimates) ? '' : ' -'}`];
  });
  return [...steps, ...plan.filter((line) => /^ +\d+ - (?:access|filter)/.test(line)).map((line) => line.trim())];
}

beforeAll(() => {
  resetAllOracleInstances();
  sqlplus = SqlPlusSubShell.create(new LinuxServer('linux-server', 'DB'), ['/', 'as', 'sysdba']).subShell!;
  for (const line of [
    'set linesize 160 pagesize 0 feedback off',
    'create table emp (empno number(4) constraint pk_emp primary key, ename varchar2(10), sal number(7,2), deptno number(2));',
    'create table heap (a number, b varchar2(10));',
    "insert into emp select level, 'E'||level, 1000+level, mod(level,4)*10+10 from dual connect by level<=100;",
    "insert into heap select level, 'x'||level from dual connect by level<=10;",
    'commit;',
    "exec dbms_stats.gather_table_stats('SYS', 'EMP')",
    "exec dbms_stats.gather_table_stats('SYS', 'HEAP')",
    'create index emp_dep on emp(deptno);',
  ]) sqlplus.processLine(line);
});

const MEASURED: readonly (readonly [statement: string, plan: readonly string[]])[] = [
  ['select count(*) from emp', [
    '0 SELECT STATEMENT', '1  SORT AGGREGATE', '2   INDEX FULL SCAN [PK_EMP]',
  ]],
  ['select count(*) from emp where ename=\'E1\'', [
    '0 SELECT STATEMENT', '1  SORT AGGREGATE', '*2   TABLE ACCESS FULL [EMP]', '2 - filter("ENAME"=\'E1\')',
  ]],
  ['select min(empno) from emp where sal>5', [
    '0 SELECT STATEMENT', '1  SORT AGGREGATE', '*2   TABLE ACCESS FULL [EMP]', '2 - filter("SAL">5)',
  ]],
  ['select sum(sal) from emp', [
    '0 SELECT STATEMENT', '1  SORT AGGREGATE', '2   TABLE ACCESS FULL [EMP]',
  ]],
  ['select * from emp where rownum<5 and sal>1000', [
    '0 SELECT STATEMENT', '*1  COUNT STOPKEY -', '*2   TABLE ACCESS FULL [EMP]', '1 - filter(ROWNUM<5)', '2 - filter("SAL">1000)',
  ]],
  ['select * from (select * from emp order by sal) where rownum<=3', [
    '0 SELECT STATEMENT', '*1  COUNT STOPKEY -', '2   VIEW', '*3    SORT ORDER BY STOPKEY', '4     TABLE ACCESS FULL [EMP]', '1 - filter(ROWNUM<=3)', '3 - filter(ROWNUM<=3)',
  ]],
  ['update emp set sal=1 where ename=\'E1\'', [
    '0 UPDATE STATEMENT', '1  UPDATE [EMP] -', '*2   TABLE ACCESS FULL [EMP]', '2 - filter("ENAME"=\'E1\')',
  ]],
  ['update emp set sal=1 where empno=3 and ename=\'E3\'', [
    '0 UPDATE STATEMENT', '1  UPDATE [EMP] -', '*2   TABLE ACCESS BY INDEX ROWID [EMP]', '*3    INDEX UNIQUE SCAN [PK_EMP]', '2 - filter("ENAME"=\'E3\')', '3 - access("EMPNO"=3)',
  ]],
  ['update emp set sal=1 where deptno=10', [
    '0 UPDATE STATEMENT', '1  UPDATE [EMP] -', '*2   INDEX RANGE SCAN [EMP_DEP]', '2 - access("DEPTNO"=10)',
  ]],
  ['update emp set sal=1', [
    '0 UPDATE STATEMENT', '1  UPDATE [EMP] -', '2   TABLE ACCESS FULL [EMP]',
  ]],
  ['delete from emp where empno=3', [
    '0 DELETE STATEMENT', '1  DELETE [EMP] -', '*2   INDEX UNIQUE SCAN [PK_EMP]', '2 - access("EMPNO"=3)',
  ]],
  ['delete from emp where ename=\'E1\'', [
    '0 DELETE STATEMENT', '1  DELETE [EMP] -', '*2   TABLE ACCESS FULL [EMP]', '2 - filter("ENAME"=\'E1\')',
  ]],
  ['delete from heap', [
    '0 DELETE STATEMENT', '1  DELETE [HEAP] -', '2   TABLE ACCESS FULL [HEAP]',
  ]],
  ['delete from heap where a=1', [
    '0 DELETE STATEMENT', '1  DELETE [HEAP] -', '*2   TABLE ACCESS FULL [HEAP]', '2 - filter("A"=1)',
  ]],
  ['select * from emp where ename is null', [
    '0 SELECT STATEMENT', '*1  TABLE ACCESS FULL [EMP]', '1 - filter("ENAME" IS NULL)',
  ]],
  ['select * from emp where ename is not null', [
    '0 SELECT STATEMENT', '*1  TABLE ACCESS FULL [EMP]', '1 - filter("ENAME" IS NOT NULL)',
  ]],
  ['select * from heap where a in (1,2)', [
    '0 SELECT STATEMENT', '*1  TABLE ACCESS FULL [HEAP]', '1 - filter("A"=1 OR "A"=2)',
  ]],
  ['select * from heap where not a=1', [
    '0 SELECT STATEMENT', '*1  TABLE ACCESS FULL [HEAP]', '1 - filter("A"<>1)',
  ]],
  ['select * from heap where a between 1 and 2', [
    '0 SELECT STATEMENT', '*1  TABLE ACCESS FULL [HEAP]', '1 - filter("A"<=2 AND "A">=1)',
  ]],
  ['select * from heap where upper(b)=\'X\' or a<>3', [
    '0 SELECT STATEMENT', '*1  TABLE ACCESS FULL [HEAP]', '1 - filter("A"<>3 OR UPPER("B")=\'X\')',
  ]],
  ['select * from heap where b like \'x%\' and a=1', [
    '0 SELECT STATEMENT', '*1  TABLE ACCESS FULL [HEAP]', '1 - filter("A"=1 AND "B" LIKE \'x%\')',
  ]],
  ['select * from heap where a+1=3', [
    '0 SELECT STATEMENT', '*1  TABLE ACCESS FULL [HEAP]', '1 - filter("A"+1=3)',
  ]],
  ['select * from heap where b=:v', [
    '0 SELECT STATEMENT', '*1  TABLE ACCESS FULL [HEAP]', '1 - filter("B"=:V)',
  ]],
  ['select a from heap where a > 1 order by a', [
    '0 SELECT STATEMENT', '1  SORT ORDER BY', '*2   TABLE ACCESS FULL [HEAP]', '2 - filter("A">1)',
  ]],
  ['select distinct a from heap', [
    '0 SELECT STATEMENT', '1  HASH UNIQUE', '2   TABLE ACCESS FULL [HEAP]',
  ]],
  ['select a,count(*) from heap group by a having count(*)>1 and sum(a)>3', [
    '0 SELECT STATEMENT', '*1  FILTER -', '2   HASH GROUP BY', '3    TABLE ACCESS FULL [HEAP]', '1 - filter(COUNT(*)>1 AND SUM("A")>3)',
  ]],
  ['insert into heap select * from heap', [
    '0 INSERT STATEMENT', '1  LOAD TABLE CONVENTIONAL [HEAP] -', '2   TABLE ACCESS FULL [HEAP]',
  ]],
  ['create table h2 as select * from heap', [
    '0 CREATE TABLE STATEMENT', '1  LOAD AS SELECT [H2] -', '2   OPTIMIZER STATISTICS GATHERING', '3    TABLE ACCESS FULL [HEAP]',
  ]],
  ['create unique index hu on heap(a)', [
    '0 CREATE INDEX STATEMENT', '1  INDEX BUILD UNIQUE [HU] -', '2   SORT CREATE INDEX', '3    TABLE ACCESS FULL [HEAP]',
  ]],
  ['create index hi on heap(b)', [
    '0 CREATE INDEX STATEMENT', '1  INDEX BUILD NON UNIQUE [HI] -', '2   SORT CREATE INDEX', '3    TABLE ACCESS FULL [HEAP]',
  ]],
  ['select dummy from dual', [
    '0 SELECT STATEMENT', '1  TABLE ACCESS FULL [DUAL]',
  ]],
  ['select 1 from dual', [
    '0 SELECT STATEMENT', '1  FAST DUAL',
  ]],
  ['select * from heap union all select * from heap', [
    '0 SELECT STATEMENT', '1  UNION-ALL -', '2   TABLE ACCESS FULL [HEAP]', '3   TABLE ACCESS FULL [HEAP]',
  ]],
];

describe('plan shapes', () => {
  it.each(MEASURED)('%s', (statement, plan) => {
    lines(`explain plan for ${statement};`);
    expect(shapeOf(display('BASIC +ROWS +BYTES +COST +PREDICATE +NOTE'))).toEqual(plan);
  });

  it('has no hash line for INSERT VALUES and pads an operation without options by one column', () => {
    lines("explain plan for insert into heap values (1, 'x');");
    const plan = display('BASIC');
    expect(plan.join('\n')).not.toContain('Plan hash value');
    expect(plan).toContain('|   1 |  LOAD TABLE CONVENTIONAL | HEAP |');
  });

  it('drops the Bytes column when no column is read', () => {
    lines('explain plan for select count(*) from emp;');
    expect(display('TYPICAL')).toContain('| Id  | Operation        | Name   | Rows  | Cost (%CPU)| Time     |');
  });
});

describe('refusals', () => {
  it('WITNESS: a statement_id without plan', () => {
    expect(lines("select * from table(dbms_xplan.display(null, 'ZZ'));")).toEqual(["Error: cannot fetch plan for statement_id 'ZZ'"]);
  });

  it('an unknown format', () => {
    lines('explain plan for select 1 from dual;');
    expect(display('FOO')).toEqual(["Error: format 'FOO' not valid for DBMS_XPLAN.DISPLAY()"]);
    expect(display('basic +foo')).toEqual(["Error: format 'basic +foo' not valid for DBMS_XPLAN.DISPLAY()"]);
    expect(display('typical,-predicate').join('\n')).toContain('Plan hash value');
  });

  it.each([
    ['explain plan into nope for select * from dual', 18, 'ORA-02404: specified plan table not found'],
    ['explain plan for commit', 17, 'ORA-00905: missing keyword'],
    ['explain for select 1 from dual', 8, 'ORA-00905: missing keyword'],
    ['explain plan for select from dual', 24, 'ORA-00936: missing expression'],
    ['explain plan for alter table emp add (z number)', 46, 'ORA-00900: invalid SQL statement'],
  ])('%s', (statement, column, message) => {
    expect(lines(`${statement};`).filter((line) => line !== '')).toEqual([statement, `${' '.repeat(column)}*`, 'ERROR at line 1:', message]);
  });
});

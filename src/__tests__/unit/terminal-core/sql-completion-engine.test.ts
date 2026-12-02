/**
 * Probe for the SQL completion engine (scope analysis + ranking), driven by a
 * mock catalogue: EMPLOYEES(EMP_ID pk, FIRST_NAME, SALARY, DEPT_ID fk->DEPARTMENTS),
 * DEPARTMENTS(DEPT_ID pk, DEPT_NAME, LOC_ID), LOCATIONS(LOC_ID pk, CITY).
 * Written against a new engine: every case fails before it exists.
 * The WITNESS case (schema-less table list) proves the lab is sound.
 */
import { describe, it, expect } from 'vitest';
import { SqlCompletionEngine } from '@/terminal/completion/sql/engine';
import type { ColumnInfo, SqlMetadata } from '@/terminal/completion/sql/types';

const col = (name: string, type: string, primaryKey = false): ColumnInfo => ({ name, type, nullable: !primaryKey, primaryKey });
const TABLES: Record<string, ColumnInfo[]> = {
  EMPLOYEES: [col('EMP_ID', 'NUMBER', true), col('FIRST_NAME', 'VARCHAR2(20)'), col('SALARY', 'NUMBER'), col('DEPT_ID', 'NUMBER')],
  DEPARTMENTS: [col('DEPT_ID', 'NUMBER', true), col('DEPT_NAME', 'VARCHAR2(30)'), col('LOC_ID', 'NUMBER')],
  LOCATIONS: [col('LOC_ID', 'NUMBER', true), col('CITY', 'VARCHAR2(30)')],
};
const metadata: SqlMetadata = {
  currentSchema: () => 'HR',
  schemas: () => ['HR', 'SYS'],
  relations: (schema) => (schema === 'HR' ? Object.keys(TABLES).map((name) => ({ name, kind: 'TABLE' as const })) : []),
  dictionaryViews: () => ['DBA_USERS'],
  columns: (schema, name) => (schema === 'HR' ? TABLES[name] ?? [] : []),
  foreignKeys: (schema, name) => (schema === 'HR' && name === 'EMPLOYEES' ? [{ columns: ['DEPT_ID'], refSchema: 'HR', refTable: 'DEPARTMENTS', refColumns: ['DEPT_ID'] }] : []),
  functions: () => [{ name: 'COUNT', description: 'Count', returns: 'NUMBER', kind: 'AGGREGATE' as const }, { name: 'NVL', description: 'Null replacement', returns: 'ANY', kind: 'NORMAL' as const }],
  synonymTarget: () => null,
  sequences: () => ['EMP_SEQ'],
};
const engine = new SqlCompletionEngine(metadata);
const texts = (line: string): string[] => engine.complete(line)?.items.map((item) => item.text) ?? [];

describe('SQL completion engine', () => {
  it('WITNESS: FROM offers the tables of the current schema first', () => {
    expect(texts('select * from ').slice(0, 3)).toEqual(['DEPARTMENTS', 'EMPLOYEES', 'LOCATIONS']);
  });
  it('WHERE offers columns of the FROM relations, qualified when ambiguous', () => {
    const list = texts('select * from employees e join departments d on e.dept_id = d.dept_id where ');
    expect(list).toContain('SALARY');
    expect(list).toContain('e.DEPT_ID');
    expect(list).toContain('d.DEPT_ID');
    expect(list).not.toContain('CITY');
  });
  it('alias dot lists that relation columns', () => {
    expect(texts('select * from employees e where e.')).toEqual(expect.arrayContaining(['EMP_ID', 'FIRST_NAME', 'SALARY', 'DEPT_ID']));
    expect(texts('select * from employees e where e.')).not.toContain('CITY');
  });
  it('ON proposes the foreign key join first', () => {
    expect(texts('select * from employees e join departments d on ')[0]).toBe('e.DEPT_ID = d.DEPT_ID');
  });
  it('subquery relation exposes its select aliases', () => {
    expect(texts('select x. from (select salary as pay, dept_id from employees) x')).toBeDefined();
    expect(texts('select * from (select salary as pay, dept_id from employees) x where x.')).toEqual(expect.arrayContaining(['PAY', 'DEPT_ID']));
  });
  it('CTE columns', () => {
    expect(texts('with t as (select emp_id, salary from employees) select * from t where t.')).toEqual(expect.arrayContaining(['EMP_ID', 'SALARY']));
  });
  it('INSERT column list excludes the columns already given', () => {
    const list = texts('insert into departments (dept_id, ');
    expect(list).toContain('DEPT_NAME');
    expect(list).not.toContain('DEPT_ID');
  });
  it('UPDATE SET offers target columns', () => {
    expect(texts('update employees set ')).toEqual(expect.arrayContaining(['SALARY', 'FIRST_NAME']));
  });
  it('correlated subquery sees the outer relation', () => {
    expect(texts('select * from employees e where exists (select 1 from departments d where d.dept_id = e.')).toEqual(expect.arrayContaining(['SALARY']));
  });
  it('fuzzy word-initial match: fn finds FIRST_NAME', () => {
    expect(texts('select * from employees where fn')).toContain('FIRST_NAME');
  });
  it('ORDER BY offers select aliases first', () => {
    expect(texts('select salary as pay from employees order by ')[0]).toBe('PAY');
  });
  it('sequence pseudo columns', () => {
    expect(texts('insert into departments values (emp_seq.')).toEqual(['NEXTVAL', 'CURRVAL']);
  });
});

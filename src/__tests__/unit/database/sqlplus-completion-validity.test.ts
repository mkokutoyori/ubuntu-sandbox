/*
 * Sonde — la completion ne propose que ce que la position permet. Mesure (la requete `SELECT employee.salary from EMPLOYEES`) : `employee.`
 * ne se resolvait pas sans FROM, et apres `SELECT salary ` ou `WHERE ` le moteur proposait colonnes, AND, GROUP BY, ASC... sans tenir
 * compte de la place (operande attendu ou operateur attendu). Chaque cas fixe une place : debut de SELECT, apres un item, apres un alias,
 * apres `*`, debut de condition, apres un operateur, apres IS / NOT / IN, CASE, ORDER BY, GROUP BY, appel de fonction, SET.
 * Discrimine par `git stash push -- src/terminal src/database/oracle` : 16 des 20 cas tombent. Passent avant et apres (temoins) : le
 * qualificatif inconnu avec FROM (rien n'est devine), `schema.` inconnu, et les deux cas de colonnes deja scopees.
 */
import { describe, it, expect } from 'vitest';
import { SqlCompletionEngine } from '@/terminal/completion/sql/engine';
import type { ColumnInfo, SqlMetadata } from '@/terminal/completion/sql/types';

const column = (name: string, type = 'NUMBER'): ColumnInfo => ({ name, type, nullable: true, primaryKey: false });
const tables: Record<string, readonly ColumnInfo[]> = {
  EMPLOYEES: [column('EMP_ID'), column('SALARY'), column('DEPT_ID'), column('LAST_NAME', 'VARCHAR2(30)')],
  DEPARTMENTS: [column('DEPT_ID'), column('DEPT_NAME', 'VARCHAR2(30)')],
};
const metadata: SqlMetadata = {
  currentSchema: () => 'HR',
  schemas: () => ['HR'],
  relations: () => Object.keys(tables).map((name) => ({ name, kind: 'TABLE' as const })),
  dictionaryViews: () => [],
  columns: (_schema, name) => tables[name] ?? [],
  foreignKeys: () => [],
  synonymTarget: () => null,
  functions: () => [
    { name: 'UPPER', description: 'upper case', returns: 'VARCHAR2', kind: 'NORMAL' },
    { name: 'SUM', description: 'sum', returns: 'NUMBER', kind: 'AGGREGATE' },
  ],
  sequences: () => [],
};
const engine = new SqlCompletionEngine(metadata);
const texts = (line: string): string[] => (engine.complete(line)?.items ?? []).map((item) => item.text);

describe('qualifier that names a table before any FROM', () => {
  it('SELECT employee.sal completes SALARY from EMPLOYEES', () => {
    expect(texts('SELECT employee.sal')).toEqual(['SALARY']);
    expect(texts('SELECT employees.')).toEqual(expect.arrayContaining(['SALARY', 'EMP_ID']));
  });
  it('a qualifier that matches no table offers nothing', () => {
    expect(texts('SELECT zorglub.')).toEqual([]);
  });
  it('with a FROM clause an unknown qualifier is not guessed', () => {
    expect(texts('SELECT employee.x FROM departments d WHERE employee.')).toEqual([]);
  });
  it('a bare column prefix without FROM finds columns of every table', () => {
    const items = engine.complete('SELECT sal')?.items ?? [];
    expect(items.find((item) => item.text === 'SALARY')?.detail).toContain('EMPLOYEES');
  });
});

describe('only what the position allows', () => {
  it('right after SELECT: no FROM, no clause words, but DISTINCT and *', () => {
    const list = texts('SELECT ');
    expect(list).toEqual(expect.arrayContaining(['DISTINCT', '*']));
    expect(list).not.toContain('FROM');
    expect(list).not.toContain('WHERE');
    expect(list).not.toContain('AND');
  });
  it('after DISTINCT: no second DISTINCT', () => {
    expect(texts('SELECT DISTINCT ')).not.toContain('DISTINCT');
  });
  it('after a complete select item only FROM, AS and nothing that starts an operand', () => {
    const list = texts('SELECT salary ');
    expect(list).toEqual(expect.arrayContaining(['FROM', 'AS']));
    expect(list).not.toContain('SALARY');
    expect(list).not.toContain('UPPER');
    expect(list).not.toContain('WHERE');
  });
  it('after an alias only FROM', () => {
    expect(texts('SELECT salary AS pay ')).toEqual(['FROM']);
    expect(texts('SELECT salary pay ')).toEqual(['FROM']);
  });
  it('after SELECT *: only FROM', () => {
    expect(texts('SELECT * ')).toEqual(['FROM']);
  });
  it('right after WHERE: operands, NOT and EXISTS, never AND/GROUP BY/ASC', () => {
    const list = texts('SELECT * FROM employees WHERE ');
    expect(list).toEqual(expect.arrayContaining(['SALARY', 'NOT', 'EXISTS', 'UPPER']));
    for (const word of ['AND', 'OR', 'GROUP BY', 'ORDER BY', 'ASC', 'IN', 'LIKE']) expect(list).not.toContain(word);
  });
  it('WHERE: aggregates are refused, comparison words come after an operand', () => {
    expect(texts('SELECT * FROM employees WHERE ')).not.toContain('SUM');
    const after = texts('SELECT * FROM employees WHERE salary ');
    expect(after).toEqual(expect.arrayContaining(['IN', 'LIKE', 'BETWEEN', 'IS NULL', 'AND', 'GROUP BY', 'ORDER BY']));
    expect(after).not.toContain('SALARY');
    expect(after).not.toContain('NOT NULL');
  });
  it('select list accepts aggregates', () => {
    expect(texts('SELECT ')).toContain('SUM');
  });
  it('after an operator: an operand, no keywords of the clause', () => {
    const list = texts('SELECT * FROM employees WHERE salary > ');
    expect(list).toEqual(expect.arrayContaining(['SALARY', 'UPPER']));
    expect(list).not.toContain('NOT');
    expect(list).not.toContain('AND');
  });
  it('IS is followed by NULL or NOT NULL only; NOT after an operand by IN/LIKE/BETWEEN', () => {
    expect(texts('SELECT * FROM employees WHERE salary IS ')).toEqual(['NULL', 'NOT NULL']);
    expect(texts('SELECT * FROM employees WHERE salary NOT ')).toEqual(['IN', 'LIKE', 'BETWEEN']);
  });
  it('after IN or EXISTS nothing but a parenthesis may follow', () => {
    expect(texts('SELECT * FROM employees WHERE salary IN ')).toEqual([]);
  });
  it('CASE offers its own keywords only where they belong', () => {
    expect(texts('SELECT CASE ')).toContain('WHEN');
    expect(texts('SELECT CASE ')).not.toContain('END');
    expect(texts('SELECT CASE WHEN salary > 1 ')).toEqual(expect.arrayContaining(['THEN', 'AND']));
    expect(texts('SELECT CASE WHEN salary > 1 THEN 2 ')).toEqual(['WHEN', 'ELSE', 'END']);
    expect(texts('SELECT CASE WHEN salary > 1 THEN 2 ELSE 3 ')).toEqual(['END']);
    expect(texts('SELECT salary ')).not.toContain('END');
  });
  it('ASC/DESC only after an ORDER BY operand', () => {
    expect(texts('SELECT * FROM employees ORDER BY ')).not.toContain('DESC');
    expect(texts('SELECT * FROM employees ORDER BY salary ')).toEqual(expect.arrayContaining(['ASC', 'DESC', 'NULLS FIRST', 'FETCH FIRST']));
  });
  it('GROUP BY is followed by HAVING or ORDER BY, not WHERE', () => {
    const list = texts('SELECT dept_id FROM employees GROUP BY dept_id ');
    expect(list).toEqual(expect.arrayContaining(['HAVING', 'ORDER BY']));
    expect(list).not.toContain('WHERE');
  });
  it('inside a function call: operands and a closing parenthesis, no clause words', () => {
    expect(texts('SELECT UPPER(last')).toEqual(['LAST_NAME']);
    expect(texts('SELECT UPPER(')).not.toContain('FROM');
    expect(texts('SELECT UPPER(last_name ')).not.toContain('FROM');
  });
  it('UPDATE SET value: no clause words before an operand', () => {
    const list = texts('UPDATE employees SET salary = ');
    expect(list).toContain('SALARY');
    expect(list).not.toContain('WHERE');
    expect(texts('UPDATE employees SET salary = 1 ')).toEqual(expect.arrayContaining(['WHERE']));
  });
});

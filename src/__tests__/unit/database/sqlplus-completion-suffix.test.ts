/*
 * Sonde — la completion lit aussi le texte QUI SUIT le curseur. Mesure : `SELECT e.sal| FROM employees e` ne proposait rien (aucun FROM
 * avant le curseur), `SELECT | FROM employees` proposait FROM, `INSERT INTO t (a, |, c)` reproposait c, et accepter un mot au milieu d'un
 * identifiant laissait sa fin collee. Le curseur est marque `|` dans chaque cas.
 * Discrimine par `git stash push -- src/terminal src/components` : 10 des 11 cas tombent. Passe avant et apres (temoin) : le
 * FROM situe AVANT le curseur (le cas en fin de ligne tombe aussi, faute du champ `end`).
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
  functions: () => [],
  sequences: () => [],
};
const engine = new SqlCompletionEngine(metadata);
const at = (marked: string) => {
  const cursor = marked.indexOf('|');
  return engine.complete(marked.replace('|', ''), cursor);
};
const texts = (marked: string): string[] => (at(marked)?.items ?? []).map((item) => item.text);

describe('relations that come after the cursor', () => {
  it('an aliased qualifier resolves through the FROM that follows', () => {
    expect(texts('SELECT e.sal| FROM employees e')).toEqual(['SALARY']);
  });
  it('a bare prefix is limited to the columns of the tables that follow', () => {
    const found = texts('SELECT dept_| FROM departments d');
    expect(found).toEqual(expect.arrayContaining(['DEPT_ID', 'DEPT_NAME']));
    expect(found).not.toContain('SALARY');
  });
  it('the join that follows contributes its columns', () => {
    expect(texts('SELECT d.| FROM employees e JOIN departments d ON e.dept_id = d.dept_id')).toEqual(expect.arrayContaining(['DEPT_NAME']));
  });
  it('an expression inside a subquery sees the subquery FROM, not the outer one', () => {
    const found = texts('SELECT * FROM employees WHERE dept_id IN (SELECT dept_| FROM departments) AND salary > 1');
    expect(found).toContain('DEPT_NAME');
    expect(found).not.toContain('SALARY');
  });
  it('WHERE before the FROM of the cursor block sees the table that follows', () => {
    expect(texts('UPDATE employees SET salary = 1 WHERE last_| ')).toEqual(['LAST_NAME']);
  });
});

describe('what is already there is not offered again', () => {
  it('a keyword that is the next word is not proposed', () => {
    expect(texts('SELECT salary | FROM employees')).not.toContain('FROM');
  });
  it('columns already listed after the cursor are excluded from an INSERT list', () => {
    const found = texts('INSERT INTO employees (emp_id, |, salary) VALUES (1, 2, 3)');
    expect(found).toContain('DEPT_ID');
    expect(found).not.toContain('SALARY');
    expect(found).not.toContain('EMP_ID');
  });
});

describe('replacement extent', () => {
  it('the end covers the rest of the identifier under the cursor', () => {
    const marked = 'SELECT sal|ary FROM employees';
    const result = at(marked);
    expect(result?.start).toBe(7);
    expect(result?.end).toBe(13);
  });
  it('the end is the cursor when a space follows', () => {
    const result = at('SELECT sal| FROM employees');
    expect(result?.end).toBe(10);
  });
});

describe('witnesses', () => {
  it('a cursor at the end of the line behaves as before', () => {
    const result = engine.complete('SELECT employees.sal');
    expect(result?.items.map((item) => item.text)).toEqual(['SALARY']);
    expect(result?.end).toBe(20);
  });
  it('a FROM before the cursor still scopes the columns', () => {
    expect(texts('SELECT * FROM departments d WHERE d.dept_n| ')).toEqual(['DEPT_NAME']);
  });
});

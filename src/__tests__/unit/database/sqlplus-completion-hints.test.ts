/*
 * Sonde — trois aides de saisie d'un IDE : un alias propose apres un nom de table (initiale libre), l'indication de la colonne attendue dans
 * `VALUES (` (valeur type : 0, '', SYSDATE, avec le nom et le type de la colonne en detail), et le classement par type apres `col =`
 * (les colonnes de meme famille de type passent devant). Mesure avant : `FROM employees ` ne proposait que des mots-cles, `VALUES (` que des
 * fonctions, et `WHERE salary = ` listait les colonnes sans egard au type.
 * Discrimine par `git stash push -- src/terminal` : 7 des 10 cas tombent ; les 3 temoins (aucun alias quand un alias est deja saisi, aucune
 * indication au-dela de la derniere colonne, ordre alphabetique sans comparaison) passent avant et apres.
 */
import { describe, it, expect } from 'vitest';
import { SqlCompletionEngine } from '@/terminal/completion/sql/engine';
import type { ColumnInfo, SqlMetadata } from '@/terminal/completion/sql/types';

const column = (name: string, type = 'NUMBER'): ColumnInfo => ({ name, type, nullable: true, primaryKey: false });
const tables: Record<string, readonly ColumnInfo[]> = {
  EMPLOYEES: [column('EMP_ID'), column('LAST_NAME', 'VARCHAR2(30)'), column('HIRED', 'DATE'), column('SALARY', 'NUMBER(8,2)'), column('DEPT_ID')],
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
const items = (line: string) => engine.complete(line)?.items ?? [];

describe('alias after a table name', () => {
  it('the first free initial is proposed', () => {
    expect(items('SELECT * FROM employees ').find((item) => item.kind === 'hint')).toMatchObject({ text: 'e', detail: 'alias for EMPLOYEES' });
  });
  it('a taken initial moves to the next letters', () => {
    expect(items('SELECT * FROM employees e JOIN departments ').find((item) => item.kind === 'hint')?.text).toBe('d');
    expect(items('SELECT * FROM departments d JOIN dependents ').find((item) => item.kind === 'hint')?.text).toBe('de');
    expect(items('SELECT * FROM employees e, employees ').find((item) => item.kind === 'hint')?.text).toBe('em');
  });
  it('WITNESS: no alias is proposed once one is written', () => {
    expect(items('SELECT * FROM employees e ').some((item) => item.kind === 'hint')).toBe(false);
  });
  it('the menu carries the hint after UPDATE employees (Tab drops it: pinned by sqlplus-contextual-completion)', () => {
    expect(items('UPDATE employees ').some((item) => item.kind === 'hint')).toBe(true);
  });
});

describe('value hint inside VALUES', () => {
  it('without a column list the table order gives the expected column', () => {
    const hint = items('INSERT INTO employees VALUES (1, ').find((item) => item.kind === 'hint');
    expect(hint).toMatchObject({ text: "''", detail: expect.stringContaining('LAST_NAME') });
  });
  it('with a column list the listed order wins', () => {
    const hint = items('INSERT INTO employees (hired, salary) VALUES (SYSDATE, ').find((item) => item.kind === 'hint');
    expect(hint).toMatchObject({ text: '0', detail: expect.stringContaining('SALARY') });
    expect(items('INSERT INTO employees (hired, salary) VALUES (').find((item) => item.kind === 'hint')?.text).toBe('SYSDATE');
  });
  it('past the last column no hint is offered', () => {
    expect(items('INSERT INTO departments VALUES (1, 2, ').some((item) => item.kind === 'hint')).toBe(false);
  });
});

describe('type affinity after a comparison', () => {
  const order = (line: string): string[] => items(line).filter((item) => item.kind === 'column').map((item) => item.text);
  it('a date column puts the date columns first, ahead of the alphabetical order', () => {
    const found = order('SELECT * FROM employees WHERE hired = ');
    expect(found[0]).toBe('HIRED');
  });
  it('a text column puts the text columns first, through a qualifier', () => {
    const found = order('SELECT * FROM departments d WHERE d.dept_name = ');
    expect(found.indexOf('DEPT_NAME')).toBeLessThan(found.indexOf('DEPT_ID'));
  });
  it('WITNESS: with no comparison the order stays alphabetical', () => {
    const found = order('SELECT * FROM departments d WHERE ');
    expect(found.indexOf('DEPT_ID')).toBeLessThan(found.indexOf('DEPT_NAME'));
  });
});

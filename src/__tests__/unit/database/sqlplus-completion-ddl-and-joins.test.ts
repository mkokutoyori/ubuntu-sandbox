/*
 * Sonde — la completion connait la definition de colonnes d'un CREATE TABLE (type apres le nom, contraintes apres le type, REFERENCES
 * vers les tables) et, apres JOIN, propose d'abord les tables liees par cle etrangere (parent ET enfants) avec un modele
 * `table alias ON ...`. Mesure avant : `CREATE TABLE t (id ` ne proposait rien (la ligne n'est pas une requete) et `JOIN ` listait les
 * tables par ordre alphabetique sans tenir compte des cles etrangeres.
 * Discrimine par `git stash push -- src/terminal` : 8 des 9 cas tombent ; le temoin (qualificatif inconnu) passe avant et apres.
 */
import { describe, it, expect } from 'vitest';
import { SqlCompletionEngine } from '@/terminal/completion/sql/engine';
import type { ColumnInfo, ForeignKeyInfo, SqlMetadata } from '@/terminal/completion/sql/types';

const column = (name: string): ColumnInfo => ({ name, type: 'NUMBER', nullable: true, primaryKey: false });
const tables: Record<string, readonly ColumnInfo[]> = {
  EMPLOYEES: [column('EMP_ID'), column('DEPT_ID')],
  DEPARTMENTS: [column('DEPT_ID')],
  DEPENDENTS: [column('EMP_ID')],
  LOCATIONS: [column('LOC_ID')],
};
const keys: Record<string, readonly ForeignKeyInfo[]> = {
  EMPLOYEES: [{ columns: ['DEPT_ID'], refSchema: 'HR', refTable: 'DEPARTMENTS', refColumns: ['DEPT_ID'] }],
  DEPENDENTS: [{ columns: ['EMP_ID'], refSchema: 'HR', refTable: 'EMPLOYEES', refColumns: ['EMP_ID'] }],
};
const metadata: SqlMetadata = {
  currentSchema: () => 'HR',
  schemas: () => ['HR'],
  relations: () => Object.keys(tables).map((name) => ({ name, kind: 'TABLE' as const })),
  dictionaryViews: () => [],
  columns: (_schema, name) => tables[name] ?? [],
  foreignKeys: (_schema, name) => keys[name] ?? [],
  synonymTarget: () => null,
  functions: () => [],
  sequences: () => [],
};
const engine = new SqlCompletionEngine(metadata);
const texts = (line: string): string[] => (engine.complete(line)?.items ?? []).map((item) => item.text);

describe('CREATE TABLE column definitions', () => {
  it('a data type follows the column name', () => {
    expect(texts('CREATE TABLE t (id ')).toEqual(expect.arrayContaining(['NUMBER', 'VARCHAR2(50)', 'DATE', 'TIMESTAMP']));
    expect(texts('CREATE TABLE t (id num')[0]).toBe('NUMBER');
  });
  it('constraints follow the type and a given one is not offered again', () => {
    const found = texts('CREATE TABLE t (id NUMBER PRIMARY KEY ');
    expect(found).toEqual(expect.arrayContaining(['NOT NULL', 'REFERENCES', 'DEFAULT']));
    expect(found).not.toContain('PRIMARY KEY');
  });
  it('NOT is followed by NULL and PRIMARY by KEY', () => {
    expect(texts('CREATE TABLE t (id NUMBER NOT ')).toEqual(['NULL']);
    expect(texts('CREATE TABLE t (id NUMBER PRIMARY ')).toEqual(['KEY']);
  });
  it('REFERENCES offers the tables', () => {
    expect(texts('CREATE TABLE t (id NUMBER REFERENCES ')).toEqual(expect.arrayContaining(['DEPARTMENTS', 'EMPLOYEES']));
  });
  it('each column of the list starts its own definition after a comma', () => {
    expect(texts('CREATE TABLE t (id NUMBER, name ')).toContain('VARCHAR2(50)');
    expect(texts('CREATE TABLE t (id NUMBER, ')).toEqual(expect.arrayContaining(['PRIMARY KEY', 'FOREIGN KEY']));
  });
});

describe('JOIN offers the tables linked by foreign key first', () => {
  it('the parent comes first with its ON template', () => {
    const found = engine.complete('SELECT * FROM employees e JOIN ')?.items ?? [];
    expect(found[0].text).toBe('DEPARTMENTS');
    const join = found.find((item) => item.kind === 'snippet');
    expect(join?.text).toBe('DEPARTMENTS d ON e.DEPT_ID = d.DEPT_ID');
  });
  it('a child table is linked too', () => {
    const found = engine.complete('SELECT * FROM employees e JOIN ')?.items ?? [];
    expect(found.find((item) => item.text === 'DEPENDENTS DE ON de.EMP_ID = e.EMP_ID' || item.text === 'DEPENDENTS d1 ON d1.EMP_ID = e.EMP_ID' || item.text.startsWith('DEPENDENTS '))?.kind).toBe('snippet');
    expect(found.findIndex((item) => item.text === 'LOCATIONS')).toBeGreaterThan(found.findIndex((item) => item.text === 'DEPENDENTS'));
  });
  it('the alias avoids one already used', () => {
    const found = engine.complete('SELECT * FROM employees d JOIN ')?.items ?? [];
    expect(found.find((item) => item.kind === 'snippet' && item.text.startsWith('DEPARTMENTS'))?.text).toBe('DEPARTMENTS de ON d.DEPT_ID = de.DEPT_ID');
  });
});

describe('witness', () => {
  it('a SELECT without FROM still scopes nothing', () => {
    expect(texts('SELECT zorglub.')).toEqual([]);
  });
});

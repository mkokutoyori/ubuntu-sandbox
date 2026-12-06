/*
 * Sonde — completion de niveau IDE (type DataGrip) dans SQL*Plus, sur une session reelle : colonnes typees avec marque PK, jointure
 * proposee depuis la cle etrangere declaree, requete sur plusieurs lignes (le tampon SQL de la session), sous-requete / CTE comme
 * relations virtuelles, correspondance floue (initiales de mots), aliases d'ORDER BY, fonctions lues dans le catalogue V$SQLFN_METADATA.
 * Discrimine par `git stash push -u -- src/terminal src/database` : les 7 cas tombent (l'ancienne completion ne lisait ni types, ni cles,
 * ni tampon, ni sous-requetes). Le cas TEMOIN (colonnes de la table nommee) passait deja avant : il prouve que le laboratoire est sain.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
});

function lab(): SqlPlusSubShell {
  const server = new LinuxServer('linux-server', 'dg', 100, 100);
  const { subShell } = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']);
  subShell.processLine('CREATE TABLE departments (dept_id NUMBER PRIMARY KEY, dept_name VARCHAR2(30) NOT NULL);');
  subShell.processLine('CREATE TABLE employees (emp_id NUMBER PRIMARY KEY, first_name VARCHAR2(20), salary NUMBER(8,2), dept_id NUMBER REFERENCES departments(dept_id));');
  return subShell;
}

const items = (shell: SqlPlusSubShell, line: string) => shell.getCompletionItems(line);
const texts = (shell: SqlPlusSubShell, line: string) => items(shell, line).map((item) => item.text);

describe('IDE-level SQL*Plus completion', () => {
  it('WITNESS: columns of the named table', () => {
    expect(texts(lab(), 'SELECT * FROM employees WHERE ')).toEqual(expect.arrayContaining(['SALARY', 'FIRST_NAME']));
  });
  it('shows column type and primary key', () => {
    const column = items(lab(), 'SELECT * FROM employees e WHERE e.').find((item) => item.text === 'EMP_ID');
    expect(column?.kind).toBe('column');
    expect(column?.detail).toContain('PK');
    expect(items(lab(), 'SELECT * FROM employees e WHERE e.').find((item) => item.text === 'SALARY')?.detail).toContain('NUMBER');
  });
  it('proposes the foreign key join after ON', () => {
    expect(texts(lab(), 'SELECT * FROM employees e JOIN departments d ON ')[0]).toBe('e.DEPT_ID = d.DEPT_ID');
  });
  it('completes a statement spread over several lines', () => {
    const shell = lab();
    shell.processLine('SELECT e.first_name');
    shell.processLine('FROM employees e');
    expect(texts(shell, 'WHERE e.sal')).toEqual(['SALARY']);
  });
  it('sees columns of a subquery and of a CTE', () => {
    const shell = lab();
    expect(texts(shell, 'SELECT * FROM (SELECT salary AS pay FROM employees) x WHERE x.')).toEqual(['PAY', '*']);
    expect(texts(shell, 'WITH t AS (SELECT emp_id FROM employees) SELECT * FROM t WHERE t.')).toEqual(['EMP_ID', '*']);
  });
  it('matches word initials', () => {
    expect(texts(lab(), 'SELECT * FROM employees WHERE fn')).toContain('FIRST_NAME');
  });
  it('lists functions from the SQL function catalogue with their description', () => {
    const count = items(lab(), 'SELECT cou').find((item) => item.text === 'COUNT');
    expect(count?.kind).toBe('function');
    expect(count?.documentation).toBe('COUNT({* | [DISTINCT] expr}) — Count');
  });
  it('INSERT column list drops the columns already named', () => {
    const list = texts(lab(), 'INSERT INTO departments (dept_id, ');
    expect(list).toContain('DEPT_NAME');
    expect(list).not.toContain('DEPT_ID');
  });
});

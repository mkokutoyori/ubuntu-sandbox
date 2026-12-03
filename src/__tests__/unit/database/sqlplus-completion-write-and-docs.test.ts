/*
 * Sonde — la completion de `UPDATE ... SET` et de `INSERT INTO t (` suit les privileges de COLONNE de l'utilisateur (Oracle : un
 * UPDATE(col) n'autorise que col, ORA-01031 sinon), propose les mots de debut d'instruction (mots-cles, commandes SQL*Plus, modeles) des
 * le premier mot tape, et documente chaque colonne (type, cle primaire, cle etrangere) pour le panneau de documentation.
 * Discrimine par `git stash push -- src/terminal src/database` : 5 des 8 cas tombent. Passent avant et apres (temoins) : le proprietaire voit
 * toutes les colonnes, un UPDATE de table entiere les couvre toutes, et le Tab du premier mot reste celui de la grammaire.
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
  const server = new LinuxServer('linux-server', 'wr', 100, 100);
  const { subShell } = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']);
  const run = (sql: string) => subShell.processLine(sql);
  run('CREATE USER owner1 IDENTIFIED BY Owner1#pw;');
  run('GRANT CREATE SESSION, CREATE TABLE, UNLIMITED TABLESPACE TO owner1;');
  run('CREATE USER clerk IDENTIFIED BY Clerk1#pw;');
  run('GRANT CREATE SESSION TO clerk;');
  run('CONNECT owner1/Owner1#pw');
  run('CREATE TABLE depts (dept_id NUMBER PRIMARY KEY, dept_name VARCHAR2(20));');
  run('CREATE TABLE payroll (emp_id NUMBER PRIMARY KEY, salary NUMBER NOT NULL, bonus NUMBER, dept_id NUMBER REFERENCES depts(dept_id));');
  run('GRANT SELECT ON payroll TO clerk;');
  run('GRANT UPDATE (bonus) ON payroll TO clerk;');
  run('GRANT INSERT (emp_id, salary) ON payroll TO clerk;');
  run('GRANT UPDATE ON depts TO clerk;');
  run('GRANT SELECT ON depts TO clerk;');
  return subShell;
}

const items = (shell: SqlPlusSubShell, line: string) => shell.getCompletionItems(line);
const texts = (shell: SqlPlusSubShell, line: string) => items(shell, line).map((item) => item.text);

describe('write completion follows column privileges', () => {
  it('WITNESS: the owner is offered every column in SET and in the INSERT list', () => {
    const shell = lab();
    expect(texts(shell, 'UPDATE payroll SET ')).toEqual(expect.arrayContaining(['EMP_ID', 'SALARY', 'BONUS', 'DEPT_ID']));
    expect(texts(shell, 'INSERT INTO payroll (')).toEqual(expect.arrayContaining(['EMP_ID', 'SALARY', 'BONUS', 'DEPT_ID']));
  });
  it('SET offers only the column the user may update', () => {
    const shell = lab();
    shell.processLine('CONNECT clerk/Clerk1#pw');
    expect(texts(shell, 'UPDATE owner1.payroll SET ')).toEqual(['BONUS']);
  });
  it('the INSERT list offers only the columns the user may insert', () => {
    const shell = lab();
    shell.processLine('CONNECT clerk/Clerk1#pw');
    expect(texts(shell, 'INSERT INTO owner1.payroll (').sort()).toEqual(['EMP_ID', 'SALARY']);
  });
  it('WITNESS: a table-wide UPDATE covers every column', () => {
    const shell = lab();
    shell.processLine('CONNECT clerk/Clerk1#pw');
    expect(texts(shell, 'UPDATE owner1.depts SET ')).toEqual(expect.arrayContaining(['DEPT_ID', 'DEPT_NAME']));
  });
  it('a table the user can read but not write offers nothing to SET', () => {
    const shell = lab();
    shell.processLine('CONNECT / AS SYSDBA');
    shell.processLine('CREATE USER intern IDENTIFIED BY Intern1#pw;');
    shell.processLine('GRANT CREATE SESSION TO intern;');
    shell.processLine('GRANT SELECT ON owner1.payroll TO intern;');
    shell.processLine('CONNECT intern/Intern1#pw');
    expect(texts(shell, 'UPDATE owner1.payroll SET ')).toEqual([]);
  });
});

describe('statement start and documentation', () => {
  it('the first word offers keywords, SQL*Plus commands and templates', () => {
    const shell = lab();
    const found = items(shell, 'sel');
    expect(found.map((item) => item.text)).toEqual(expect.arrayContaining(['SELECT', 'SELECT * FROM ']));
    expect(found.find((item) => item.text === 'SELECT * FROM ')?.kind).toBe('snippet');
    expect(texts(shell, 'sp')).toContain('SPOOL');
  });
  it('Tab on the first word still completes from the grammar, SQL*Plus commands included', () => {
    const shell = lab();
    const candidates = shell.getCompletions('se');
    expect(candidates).toEqual(expect.arrayContaining(['SELECT']));
  });
  it('a column carries its type, primary key and foreign key in the documentation', () => {
    const shell = lab();
    const doc = (name: string) => shell.getCompletionItems('SELECT p. FROM payroll p', 9).find((item) => item.text === name)?.documentation ?? '';
    expect(doc('EMP_ID')).toContain('primary key');
    expect(doc('SALARY')).toContain('NOT NULL');
    expect(doc('DEPT_ID')).toContain('FK → DEPTS(DEPT_ID)');
  });
});

describe('column definitions reach the menu and Tab through the real session', () => {
  it('the type menu opens after the column name and Tab completes a type prefix', () => {
    const shell = lab();
    expect(texts(shell, 'CREATE TABLE t (id ')).toEqual(expect.arrayContaining(['NUMBER', 'DATE']));
    expect(shell.getCompletions('CREATE TABLE t (id nu')).toEqual(['NUMBER', 'NUMBER(10,2)']);
  });
});


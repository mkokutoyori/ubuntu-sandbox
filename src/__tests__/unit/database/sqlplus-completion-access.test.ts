/*
 * Sonde — la completion respecte les droits de l'utilisateur connecte. Un compte sans SELECT sur une table d'un autre schema ne la voit
 * ni dans FROM, ni en `schema.`, ni dans les colonnes proposees (Oracle repond ORA-00942 pour ces objets) ; un SELECT par role compte ;
 * V$ / DBA_ exigent SELECT_CATALOG_ROLE ou SELECT ANY DICTIONARY.
 * Discrimine par `git stash push -- src/terminal src/database` : les cas de masquage tombent (l'ancienne completion lisait tout le
 * stockage). Les cas TEMOINS (le proprietaire voit ses tables ; le DBA voit tout ; ALL_TABLES reste visible) passent avant et apres :
 * ils prouvent que le laboratoire est sain.
 *
 * Synonymes publics : ils appartiennent a PUBLIC, pas a chaque schema (`SELECT * FROM owner1.plan_table` repond ORA-00942). Mesure sur
 * 67019a8a9 : quatre cas sur huit tombent, « a SELECT given to a role counts », « a schema the user can read nothing in is not proposed »,
 * « a public synonym answers without a schema only » et « DROP SYNONYM offers the synonyms of the schema » ; les autres passent avant et apres.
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
  const server = new LinuxServer('linux-server', 'acc', 100, 100);
  const { subShell } = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']);
  const run = (sql: string) => subShell.processLine(sql);
  run('CREATE USER owner1 IDENTIFIED BY Owner1#pw;');
  run('GRANT CREATE SESSION, CREATE TABLE, UNLIMITED TABLESPACE TO owner1;');
  run('CREATE USER clerk IDENTIFIED BY Clerk1#pw;');
  run('GRANT CREATE SESSION TO clerk;');
  run('CREATE ROLE reader;');
  run('CREATE USER auditor IDENTIFIED BY Audit1#pw;');
  run('GRANT CREATE SESSION, reader TO auditor;');
  run('CONNECT owner1/Owner1#pw');
  run('CREATE TABLE payroll (emp_id NUMBER, salary NUMBER, bonus NUMBER);');
  run('CREATE TABLE secrets (id NUMBER, token VARCHAR2(20));');
  run('CREATE TABLE phonebook (id NUMBER, phone VARCHAR2(20));');
  run('GRANT SELECT ON phonebook TO clerk;');
  run('GRANT SELECT ON payroll TO clerk;');
  run('GRANT SELECT ON secrets TO reader;');
  run('CONNECT / AS SYSDBA');
  return subShell;
}

const texts = (shell: SqlPlusSubShell, line: string) => shell.getCompletionItems(line).map((item) => item.text);

describe('completion follows the connected user access', () => {
  it('WITNESS: the owner and the DBA see their tables', () => {
    const shell = lab();
    shell.processLine('CONNECT owner1/Owner1#pw');
    expect(texts(shell, 'SELECT * FROM ')).toEqual(expect.arrayContaining(['PAYROLL', 'SECRETS', 'PHONEBOOK']));
    shell.processLine('CONNECT / AS SYSDBA');
    expect(texts(shell, 'SELECT * FROM owner1.')).toEqual(expect.arrayContaining(['PAYROLL', 'SECRETS', 'PHONEBOOK']));
  });
  it('an account without grant does not see the other schema tables', () => {
    const shell = lab();
    shell.processLine('CONNECT clerk/Clerk1#pw');
    const tables = texts(shell, 'SELECT * FROM owner1.');
    expect(tables).toContain('PHONEBOOK');
    expect(tables).toContain('PAYROLL');
    expect(tables).not.toContain('SECRETS');
  });
  it('a SELECT given to a role counts', () => {
    const shell = lab();
    shell.processLine('CONNECT auditor/Audit1#pw');
    expect(texts(shell, 'SELECT * FROM owner1.')).toEqual(['SECRETS']);
  });
  it('a schema the user can read nothing in is not proposed', () => {
    const shell = lab();
    shell.processLine('CONNECT clerk/Clerk1#pw');
    const schemas = texts(shell, 'SELECT * FROM ');
    expect(schemas).toContain('OWNER1');
    expect(schemas).not.toContain('AUDITOR');
  });
  it('DBA_ and V$ views need a catalogue privilege, ALL_ views do not', () => {
    const shell = lab();
    shell.processLine('CONNECT clerk/Clerk1#pw');
    expect(texts(shell, 'SELECT * FROM dba_us')).not.toContain('DBA_USERS');
    expect(texts(shell, 'SELECT * FROM v$ses')).not.toContain('V$SESSION');
    expect(texts(shell, 'SELECT * FROM all_tab')).toContain('ALL_TAB_PRIVS_MADE');
    shell.processLine('CONNECT / AS SYSDBA');
    expect(texts(shell, 'SELECT * FROM dba_us')).toContain('DBA_USERS');
  });
  it('the completion never offers what the engine refuses', () => {
    const shell = lab();
    shell.processLine('CONNECT clerk/Clerk1#pw');
    const refused = shell.processLine('SELECT * FROM owner1.secrets;');
    expect(refused.output.join('\n')).toContain('ORA-00942');
    expect(texts(shell, 'SELECT * FROM owner1.')).not.toContain('SECRETS');
  });
  it('a public synonym answers without a schema only', () => {
    const shell = lab();
    shell.processLine('CONNECT owner1/Owner1#pw');
    expect(texts(shell, 'SELECT * FROM plan_t')).toContain('PLAN_TABLE');
    expect(texts(shell, 'SELECT * FROM owner1.')).not.toContain('PLAN_TABLE');
    expect(shell.processLine('SELECT * FROM owner1.plan_table;').output.join('\n')).toContain('ORA-00942');
    expect(shell.processLine('SELECT COUNT(*) FROM plan_table;').output.join('\n')).not.toContain('ORA-');
  });
  it('DROP SYNONYM offers the synonyms of the schema, DROP PUBLIC SYNONYM those of PUBLIC', () => {
    const shell = lab();
    shell.processLine('CREATE SYNONYM owner1.pay FOR owner1.payroll;');
    shell.processLine('CREATE PUBLIC SYNONYM phones FOR owner1.phonebook;');
    shell.processLine('GRANT CREATE SYNONYM, DROP PUBLIC SYNONYM TO owner1;');
    shell.processLine('CONNECT owner1/Owner1#pw');
    expect(texts(shell, 'DROP SYNONYM ')).toEqual(['PAY']);
    const shared = texts(shell, 'DROP PUBLIC SYNONYM ');
    expect(shared).toEqual(expect.arrayContaining(['PHONES', 'PLAN_TABLE']));
    expect(shared).not.toContain('PAY');
  });
});

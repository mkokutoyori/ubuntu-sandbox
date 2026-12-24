/*
 * Sonde — la completion contextuelle de SQL*Plus. L'existant (sqlplus-tab-completion.test.ts) completait des listes plates de mots-cles,
 * les tables apres FROM/INTO et les colonnes de la premiere table citee. Le vocabulaire est maintenant PORTE PAR UNE GRAMMAIRE
 * (sqlplus/SqlPlusGrammar.ts : commandes SQL*Plus, instructions DDL/DCL, options) et les valeurs sont lues dans la base : tables, vues, vues du dictionnaire
 * (V$, DBA_, ALL_, USER_), colonnes (y compris celles des vues du dictionnaire, par le meme chemin que DESCRIBE), utilisateurs, roles, tablespaces,
 * parametres, repertoires, profils, fichiers de donnees, et les fichiers du systeme apres `@`.
 *
 * Coherence « tout mot propose doit s'executer » : le cas de couverture deroule chaque phrase modele (valeurs d'exemple dans les emplacements) et
 * l'execute dans une session SQL*Plus reelle ; il interdit seulement les reponses « commande inconnue » (SP2-0734, SP2-0042) et « SQL mal forme »
 * (ORA-00900, 00905, 00922, 00923, 00933, 00936, 00911) : une phrase peut echouer pour une autre raison (objet absent, droits) sans que la completion ait menti.
 * Les phrases qui arretent ou changent l'instance (STARTUP, SHUTDOWN, RECOVER, ALTER DATABASE/SYSTEM, FLASHBACK, DROP USER, CONNECT, EXIT, HOST, EDIT)
 * sont executees chacune dans une session neuve.
 *
 * Discrimine par `git stash push -u -- src/terminal src/database src/adapters` : les 12 cas tombent (la grammaire n'existe pas, le fichier ne se charge pas) ; le cas « conserve »
 * garde le comportement de l'ancienne completion, deja pose par sqlplus-tab-completion.test.ts (mots-cles en majuscules, DUAL offert), et ce test-la tient toujours.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { SQLPLUS_COMMAND_TEMPLATES, SQLPLUS_SQL_TEMPLATES } from '@/terminal/subshells/sqlplus/SqlPlusGrammar';
import { parseGrammarTemplate, type GrammarItem } from '@/terminal/completion';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
});

function connected(name = 'sql-ctx'): { shell: SqlPlusSubShell; server: LinuxServer } {
  const server = new LinuxServer('linux-server', name, 100, 100);
  const { subShell } = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']);
  subShell.processLine('CREATE TABLE employees (id NUMBER, first_name VARCHAR2(50), salary NUMBER, dept_id NUMBER);');
  subShell.processLine('CREATE TABLE departments (dept_id NUMBER, dept_name VARCHAR2(50));');
  subShell.processLine('CREATE VIEW emp_names AS SELECT first_name FROM employees;');
  return { shell: subShell, server };
}

const at = (shell: SqlPlusSubShell, line: string): string[] => shell.getCompletions(line);

describe('SQL*Plus contextual completion', () => {
  it('conserve — keywords are proposed in upper case and DUAL is offered after FROM', () => {
    const { shell } = connected();
    expect(at(shell, 'sel')).toEqual(['SELECT']);
    expect(at(shell, 'SELECT * FROM ')).toContain('DUAL');
  });

  it('completes the options of SET and SHOW', () => {
    const { shell } = connected();
    expect(at(shell, 'SET SERVEROUTPUT ')).toEqual(['ON', 'OFF']);
    expect(at(shell, 'SET LIN')).toEqual(['LIN', 'LINESIZE']);
    expect(at(shell, 'SHOW ')).toEqual(expect.arrayContaining(['USER', 'PARAMETER', 'ERRORS', 'SGA', 'RELEASE']));
  });

  it('completes the parameter names of SHOW PARAMETER and ALTER SYSTEM SET from the instance', () => {
    const { shell } = connected();
    expect(at(shell, 'SHOW PARAMETER db_ca')).toEqual(expect.arrayContaining(['db_cache_size']));
    expect(at(shell, 'ALTER SYSTEM SET db_ca')).toEqual(expect.arrayContaining(['db_cache_size=']));
    expect(at(shell, 'ALTER SYSTEM SET db_cache_size=64M ')).toEqual(['SCOPE=BOTH', 'SCOPE=MEMORY', 'SCOPE=SPFILE']);
  });

  it('completes tables, views and schema-qualified names after DESCRIBE', () => {
    const { shell } = connected();
    expect(at(shell, 'DESC emp')).toEqual(expect.arrayContaining(['EMPLOYEES', 'EMP_NAMES']));
    expect(at(shell, 'DESC SYS.V$VER')).toEqual(expect.arrayContaining(['SYS.V$VERSION']));
  });

  it('offers the dictionary views once a prefix is typed', () => {
    const { shell } = connected();
    expect(at(shell, 'SELECT * FROM v$ses')).toEqual(expect.arrayContaining(['V$SESSION']));
    expect(at(shell, 'SELECT * FROM dba_us')).toEqual(expect.arrayContaining(['DBA_USERS']));
    expect(at(shell, 'SELECT * FROM ')).not.toContain('V$SESSION');
  });

  it('offers the columns of every table the query names, with their aliases', () => {
    const { shell } = connected();
    const select = at(shell, 'SELECT ');
    expect(select).toEqual(expect.arrayContaining(['DISTINCT', '*']));
    expect(select).not.toContain('FROM');
    const where = at(shell, 'SELECT * FROM employees e JOIN departments d ON e.dept_id = d.dept_id WHERE ');
    expect(where).toEqual(expect.arrayContaining(['ID', 'FIRST_NAME', 'SALARY', 'DEPT_NAME', 'e.DEPT_ID', 'd.DEPT_ID', 'e.', 'd.']));
    expect(at(shell, 'SELECT * FROM employees e WHERE e.')).toEqual(['DEPT_ID', 'FIRST_NAME', 'ID', 'SALARY', '*']);
    expect(at(shell, 'SELECT * FROM employees e WHERE e.sal')).toEqual(['SALARY']);
  });

  it('completes the clauses that follow a relation, and ORDER BY', () => {
    const { shell } = connected();
    expect(at(shell, 'SELECT * FROM employees ')).toEqual(expect.arrayContaining(['WHERE', 'JOIN', 'ORDER BY', 'GROUP BY']));
    expect(at(shell, 'SELECT * FROM employees ORDER ')).toEqual(['BY']);
    expect(at(shell, 'SELECT * FROM employees ORDER BY ')).toEqual(expect.arrayContaining(['SALARY']));
    expect(at(shell, 'SELECT * FROM employees ORDER BY ')).not.toContain('ASC');
    expect(at(shell, 'SELECT * FROM employees ORDER BY salary ')).toEqual(expect.arrayContaining(['ASC', 'DESC', 'NULLS FIRST']));
  });

  it('completes the targets of INSERT, UPDATE and DELETE', () => {
    const { shell } = connected();
    expect(at(shell, 'INSERT INTO ')).toEqual(expect.arrayContaining(['EMPLOYEES', 'DEPARTMENTS']));
    expect(at(shell, 'INSERT INTO employees ')).toEqual(['SELECT', 'VALUES']);
    expect(at(shell, 'UPDATE employees ')).toEqual(['SET']);
    expect(at(shell, 'UPDATE employees SET ')).toEqual(expect.arrayContaining(['SALARY']));
    expect(at(shell, 'DELETE ')).toEqual(['FROM']);
    expect(at(shell, 'DELETE FROM ')).toEqual(expect.arrayContaining(['EMPLOYEES']));
  });

  it('completes users, roles, tablespaces and columns in DDL and DCL', () => {
    const { shell } = connected();
    expect(at(shell, 'ALTER USER ')).toEqual(expect.arrayContaining(['SYS', 'SYSTEM']));
    expect(at(shell, 'CREATE USER bob IDENTIFIED BY x DEFAULT TABLESPACE ')).toEqual(expect.arrayContaining(['USERS', 'SYSTEM']));
    expect(at(shell, 'GRANT CREATE SESSION TO ')).toEqual(expect.arrayContaining(['SYS', 'PUBLIC', 'DBA']));
    expect(at(shell, 'GRANT CREATE ')).toEqual(expect.arrayContaining(['SESSION', 'TABLE', 'ANY', 'TO']));
    expect(at(shell, 'ALTER TABLE employees DROP COLUMN ')).toEqual(['ID', 'FIRST_NAME', 'SALARY', 'DEPT_ID']);
    expect(at(shell, 'TRUNCATE TABLE dep')).toEqual(['DEPARTMENTS']);
    expect(at(shell, 'ALTER DATABASE ')).toEqual(expect.arrayContaining(['OPEN', 'MOUNT', 'ARCHIVELOG', 'FLASHBACK']));
  });

  it('completes file names after @ and tells where the word starts', () => {
    const { shell, server } = connected();
    server.executeCommand('mkdir -p /home/oracle/scripts');
    server.executeCommand('echo "select 1 from dual;" > /home/oracle/scripts/nightly.sql');
    expect(at(shell, '@/home/oracle/scripts/ni')).toEqual(['@/home/oracle/scripts/nightly.sql']);
    expect(shell.completionStart('DESC emp')).toBe(5);
  });

  it('knows nothing about an unknown first word', () => {
    const { shell } = connected();
    expect(at(shell, 'ZORGLUB ')).toEqual([]);
  });
});

const SAMPLES: Readonly<Record<string, string>> = {
  number: '80', text: 'x', segment: 'rbs', role: 'RESOURCE', constraint: 'c1', object: 'EMPLOYEES', connect_string: '/ as sysdba', file: '/tmp/x.log',
  command: 'ls', statement: 'null', script: '/tmp/x.sql', column: 'ID', format: 'a10', heading: 'Id', variable: 'v', datatype: 'NUMBER', parameter: 'db_cache_size',
  table: 'EMPLOYEES', view: 'EMP_NAMES', index: 'i1', sequence: 's1', user: 'SCOTT', grantee: 'SCOTT', privilege: 'CREATE SESSION', tablespace: 'USERS',
  assignment: 'nls_date_format=YYYY', columns: '(id NUMBER)', index_columns: '(id)', directory: 'dir1', profile: 'DEFAULT', synonym: 's2', new: 'n1', password: 'pw', time: "'2024-01-01'", scn: '1000', size: '10M',
  datafile_number: '4', savepoint: 'sp1', path: '/tmp/d', definition: 'x NUMBER', scope: 'BOTH', sid: '*', pfile: '/tmp/p', value: "'v'",
};

function expand(items: readonly GrammarItem[]): string[][] {
  let sentences: string[][] = [[]];
  for (const item of items) {
    const variants: string[][] = (() => {
      switch (item.kind) {
        case 'word': return [[item.spellings[0]]];
        case 'slot': {
          const sample = SAMPLES[item.name] ?? 'x';
          return [[item.quoted ? `'${sample}'` : sample]];
        }
        case 'optional': case 'repeat': return [[], ...expand(item.sequence)];
        case 'choice': return item.alternatives.flatMap((alternative) => expand(alternative));
      }
    })();
    sentences = sentences.flatMap((head) => variants.map((tail) => [...head, ...tail]));
    if (sentences.length > 5) sentences = sentences.filter((_, index) => index % Math.ceil(sentences.length / 5) === 0);
  }
  return sentences;
}

const SEPARATE_SESSION = /^(STARTUP|SHUTDOWN|RECOVER|ALTER DATABASE|ALTER SYSTEM|FLASHBACK|DROP USER|DROP TABLESPACE|CONNECT|CONN|DISCONNECT|DISC|EXIT|QUIT|HOST|EDIT|ARCHIVE|CLEAR|CREATE USER|ALTER USER)\b/i;
const MALFORMED = /SP2-0734|SP2-0042|SP2-0158|SP2-0735|ORA-00900|ORA-00905|ORA-00922|ORA-00923|ORA-00933|ORA-00936|ORA-00911/;

describe('SQL*Plus completion — every proposed sentence executes', () => {
  it('no sentence of the grammar is answered "unknown command" or "malformed SQL"', { timeout: 120_000 }, () => {
    const { shell } = connected('sql-cover');
    const malformed: string[] = [];
    let checked = 0;
    for (const template of [...SQLPLUS_COMMAND_TEMPLATES, ...SQLPLUS_SQL_TEMPLATES]) {
      for (const words of expand(parseGrammarTemplate(template))) {
        const joined = words.join(' ');
        if (/^(SELECT|WITH|BEGIN|DECLARE)$/i.test(joined)) continue;
        const sentence = /\bSELECT$/i.test(joined) ? `${joined} 1 FROM DUAL` : joined;
        const target = SEPARATE_SESSION.test(sentence) ? connected(`sql-sep-${checked}`).shell : shell;
        checked++;
        const output = target.processLine(`${sentence}${/^(SET(?!\s+(?:TRANSACTION|ROLE|CONSTRAINTS?)\b)|SHOW|DESC|DESCRIBE|SPOOL|PROMPT|HOST|COLUMN|COL|DEFINE|VARIABLE|VAR|PRINT|EDIT|START|HELP|CLEAR|CONNECT|CONN|DISCONNECT|DISC|EXIT|QUIT|EXEC|EXECUTE|ARCHIVE)\b/i.test(sentence) ? '' : ';'}`).output.join('\n');
        if (/^SET\s+DEF/i.test(sentence)) target.processLine('SET DEFINE &');
        if (MALFORMED.test(output)) malformed.push(`${sentence}  =>  ${output.split('\n').find((line) => MALFORMED.test(line))}`);
      }
    }
    expect(checked).toBeGreaterThan(150);
    expect(malformed).toEqual([]);
  });
});

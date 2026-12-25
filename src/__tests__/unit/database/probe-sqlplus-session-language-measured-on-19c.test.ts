/**
 * Probe - SQL*Plus speaks the language of its session, measured on ora19x (19.9.1) with NLS_LANG=FRENCH_FRANCE.AL32UTF8; the
 * French texts come from that home: UTL_LMS.GET_MESSAGE for the server (oraf.msb, pcmf.msb) and SQL*Plus itself for sp1f.msb and
 * sp2f.msb.
 *
 * Banner date, prompts, feedback, SP2- messages, headings and every ORA-/PLS- text follow NLS_LANGUAGE, `ALTER SESSION SET
 * NLS_LANGUAGE` switches the client and the server at once (its own answer is already in the new language), and SQLERRM,
 * DBMS_UTILITY.FORMAT_ERROR_STACK and USER_ERRORS.TEXT are written in the language of the session that raised or compiled. What
 * stays English in 19c stays English here: `ERROR:`, `PL/SQL: Statement ignored`, `LINE/COL ERROR`, the options of SHOW, the
 * statistics of AUTOTRACE, and a logon refused by the server (ORA-01017), while a refusal of the client itself (ORA-01005,
 * ORA-12154) is translated. Query data and PROMPT text are never translated.
 *
 * Read on the same captures: `sqlplus "/ as sysdba"` in one quoted word connects; `sqlplus /` and `CONNECT /` are an operating
 * system logon as OS_AUTHENT_PREFIX || user, never SP2-0306, and that user's logon with a typed password is ORA-01017; CLEAR says
 * what it cleared; PRINT without any variable is SP2-0568; a statement refused for lack of a connection still enters the buffer;
 * DISCONNECT without a connection says nothing; a text ending with a line break in DBMS_OUTPUT prints two empty lines per
 * break; a default on an OUT parameter is PLS-00230; reading DUMMY from DUAL is a full scan of 2 bytes, anything else is FAST DUAL
 * without an object name.
 *
 * Only the French catalogue is shipped: a session in another language keeps the American texts.
 *
 * Discriminated with `git stash push -- src/database src/network src/terminal`: 15 of the 16 cases fail. The WITNESS (no
 * NLS_LANG, American answers) passes either way.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { getOracleDatabase } from '@/terminal/commands/database';

const FRENCH = 'export NLS_LANG=FRENCH_FRANCE.AL32UTF8';

function buildServer(): LinuxServer {
  const server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  getOracleDatabase(server.id);
  return server;
}

async function script(server: LinuxServer, environment: string, invocation: string, typed: readonly string[]): Promise<string[]> {
  server.writeTextFile('/tmp/typed.sql', `${typed.join('\n')}\n`);
  server.writeTextFile('/tmp/run.sh', `${environment}\n${invocation} < /tmp/typed.sql\n`);
  return (await server.executeCommand('bash /tmp/run.sh')).split('\n');
}

const silent = (server: LinuxServer, typed: readonly string[], environment = FRENCH): Promise<string[]> =>
  script(server, environment, 'sqlplus -s / as sysdba', typed);

const told = (lines: readonly string[]): string[] => lines.map((line) => line.trimEnd()).filter((line) => line !== '');

describe('SQL*Plus speaks the language of its session', () => {
  it('WITNESS: without NLS_LANG the same statements answer in American', async () => {
    const lines = await silent(buildServer(), ['select * from nosuch;', 'select 1 from dual where 1=2;'], 'export TERM=xterm');
    expect(told(lines)).toEqual(['select * from nosuch', '              *', 'ERROR at line 1:', 'ORA-00942: table or view does not exist', 'no rows selected']);
  });

  it('banner, greeting, prompts and farewell', async () => {
    const lines = told(await script(buildServer(), FRENCH, 'sqlplus / as sysdba', ["select '&w' b from dual;", 'x', 'exit']));
    expect(lines[0]).toMatch(/^SQL\*Plus: Release 19\.0\.0\.0\.0 - Production on (?:Lun|Mar|Mer|Jeu|Ven|Sam|Dim)\. \S+ \d+ \d\d:\d\d:\d\d \d{4}$/);
    expect(lines).toContain('Connecté à :');
    expect(lines.find((line) => line.includes('valeur pour'))).toMatch(/^SQL> Entrez une valeur pour w : ancien\s+1 : select '&w' b from dual$/);
    expect(lines).toContain("nouveau   1 : select 'x' b from dual");
    expect(lines.find((line) => line.includes('connecté de'))).toMatch(/^SQL> Déconnecté de Oracle Database 19c Enterprise Edition Release/);
  });

  it('feedback of queries, DML, DDL and transactions', async () => {
    const lines = await silent(buildServer(), [
      'create table zzt(n number);', 'insert into zzt values (1);', 'insert into zzt select rownum from dual connect by level<4;', 'select n from zzt where n=9;',
      'delete from zzt;', 'commit;', 'rollback;', 'truncate table zzt;', 'set autocommit on', 'insert into zzt values (1);', 'set autocommit off', 'drop table zzt purge;',
      'set timing on', 'begin null; end;', '/',
    ]);
    expect(told(lines).slice(0, -1)).toEqual([
      'Table créée.', '1 ligne créée.', '3 lignes créées.', 'aucune ligne sélectionnée', '4 lignes supprimées.', 'Validation effectuée.', 'Annulation (rollback) effectuée.',
      'Table tronquée.', '1 ligne créée.', 'Validation (commit) effectuée.', 'Table supprimée.', 'Procédure PL/SQL terminée avec succès.',
    ]);
    expect(told(lines).at(-1)).toMatch(/^Ecoulé : 00 :00 :00\.\d\d$/);
  });

  it('server errors, wrapped after translation, with the texts 19c keeps in English', async () => {
    const lines = await silent(buildServer(), ['begin nosuch; end;', '/', "declare x number; begin x := 'a'; end;", '/', "exec raise_application_error(-20001,'mon texte');", 'desc nosuch']);
    expect(told(lines)).toEqual([
      'begin nosuch; end;', '      *', 'ERREUR à la ligne 1 :', 'ORA-06550: Ligne 1, colonne 7 :', "PLS-00201: l'identificateur 'NOSUCH' doit être déclaré", 'ORA-06550: Ligne 1, colonne 7 :', 'PL/SQL: Statement ignored',
      "declare x number; begin x := 'a'; end;", '*', 'ERREUR à la ligne 1 :', 'ORA-06502: PL/SQL : erreur numérique ou erreur sur une valeur: erreur de', 'conversion des caractères en chiffres', 'ORA-06512: à ligne 1',
      "BEGIN raise_application_error(-20001,'mon texte'); END;", '*', 'ERREUR à la ligne 1 :', 'ORA-20001: mon texte', 'ORA-06512: à ligne 1',
      'ERROR:', "ORA-04043: objet nosuch inexistant",
    ]);
  });

  it('client messages, never query data nor PROMPT text', async () => {
    const lines = await silent(buildServer(), ['foo', 'raise_application_error', 'show user', 'set foo', 'set linesize 0', 'column nothere', 'define nothere', '@/tmp/zznone', 'print',
      'prompt Connected.', 'set heading off feedback off pagesize 0', "select 'Connected.' from dual;", 'disconnect', 'disconnect', 'select 1 from dual;']);
    expect(told(lines)).toEqual([
      'SP2-0042: commande inconnue "foo" - reste de la ligne ignoré.', 'SP2-0734: commande inconnue au début de "raise_appl..." - le reste de la ligne est ignoré.', 'USER est "SYS"',
      'SP2-0158: option SET inconnue "foo"', 'SP2-0267: option linesize 0 hors limite (de 1 à 32767)', "SP2-0046: COLUMN 'nothere' n'est pas défini", 'SP2-0135: le symbole nothere est INDEFINI',
      'SP2-0310: impossible d\'ouvrir le fichier "/tmp/zznone.sql"', 'SP2-0568: Pas de variable attachée déclarée.', 'Connected.', 'Connected.', 'SP2-0640: Non connecté',
    ]);
  });

  it('ALTER SESSION switches at once, SQLERRM and the error stack follow, USER_ERRORS keeps the language of the compilation', async () => {
    const lines = await silent(buildServer(), [
      'set serveroutput on feedback off', "begin execute immediate 'select * from nosuch'; exception when others then dbms_output.put_line(sqlerrm); end;", '/',
      'create or replace procedure zzp as begin nosuch; end;', '/', 'set feedback on', 'alter session set nls_language=american;', 'show errors procedure zzp',
      "begin execute immediate 'select * from nosuch'; exception when others then dbms_output.put_line(sqlerrm); end;", '/', 'alter session set nls_language=french;',
      'set heading off', "select text from user_errors where name='ZZP' order by sequence;",
    ]);
    expect(told(lines)).toEqual([
      'ORA-00942: Table ou vue inexistante', 'Avertissement : Procédure créée avec erreurs de compilation.', 'Session altered.', 'Errors for PROCEDURE ZZP:', 'LINE/COL ERROR', `-------- ${'-'.repeat(65)}`,
      expect.stringMatching(/^1\/\d+\s+PL\/SQL: Statement ignored$/), expect.stringMatching(/^1\/\d+\s+PLS-00201: l'identificateur 'NOSUCH' doit être déclaré$/),
      'ORA-00942: table or view does not exist', 'PL/SQL procedure successfully completed.', 'Session modifiée.',
      expect.stringMatching(/l'identificateur 'NOSUCH' doit être déclaré|PL\/SQL: Statement ignored/), expect.stringMatching(/l'identificateur 'NOSUCH' doit être déclaré|PL\/SQL: Statement ignored/),
      '2 lignes sélectionnées.',
    ]);
  });

  it('a refusal of the server keeps English, a refusal of the client is translated', async () => {
    const lines = await silent(buildServer(), ['connect nobody/x', 'connect / as sysdba', 'connect zz/zz@nohost']);
    expect(told(lines)).toEqual([
      'ERROR:', 'ORA-01017: invalid username/password; logon denied', "Avertissement : vous n'êtes plus connecté à ORACLE.",
      'ERROR:', "ORA-12154: TNS : l'identificateur de connexion indiqué n'a pas pu être résolu", "Avertissement : vous n'êtes plus connecté à ORACLE.",
    ]);
  });

  it('DESCRIBE, ARCHIVE LOG LIST and an instance restart', async () => {
    const lines = told(await silent(buildServer(), ['desc dual', 'archive log list', 'shutdown immediate', 'startup']));
    expect(lines[0]).toMatch(/^ Nom\s+NULL \?   Type$/);
    expect(lines).toContain('Archivage automatique             Désactivé');
    expect(lines.filter((line) => /^(?:Base|Instance)/.test(line))).toEqual([
      'Base de données fermée.', 'Base de données démontée.', 'Instance ORACLE arrêtée.', 'Instance ORACLE lancée.', 'Base de données montée.', 'Base de données ouverte.',
    ]);
  });

  it('a session over Oracle Net follows its server session', async () => {
    const lines = told(await script(buildServer(), FRENCH, 'sqlplus -s system/oracle@localhost:1521/ORCL', ['select * from nosuch;', 'alter session set nls_language=american;', 'select * from nosuch;']));
    expect(lines.filter((line) => /ORA-|Session|ERR/.test(line))).toEqual([
      'ERREUR à la ligne 1 :', 'ORA-00942: Table ou vue inexistante', 'Session altered.', 'ERROR at line 1:', 'ORA-00942: table or view does not exist',
    ]);
  });
});

describe('Defects read on the same captures', () => {
  const AMERICAN = 'export TERM=xterm';

  it('the logon in one quoted word connects', async () => {
    const lines = await script(buildServer(), AMERICAN, 'sqlplus -s "/ as sysdba"', ['show user']);
    expect(told(lines)).toEqual(['USER is "SYS"']);
  });

  it('sqlplus / and CONNECT / are an operating system logon', async () => {
    const server = buildServer();
    expect(told(await script(server, AMERICAN, 'sqlplus -s -L /', []))).toEqual(['ERROR:', 'ORA-01017: invalid username/password; logon denied', 'SP2-0751: Unable to connect to Oracle.  Exiting SQL*Plus']);
    const owner = (await server.executeCommand('id -un')).trim().toUpperCase();
    await silent(server, [`create user ops$${owner} identified externally;`, `grant create session to ops$${owner};`], AMERICAN);
    expect(told(await script(server, AMERICAN, 'sqlplus -s /', ['show user', 'connect /', `connect ops$${owner}/x`]))).toEqual([
      `USER is "OPS$${owner}"`, 'ERROR:', 'ORA-01017: invalid username/password; logon denied', 'Warning: You are no longer connected to ORACLE.',
    ]);
  });

  it('CLEAR names what it cleared', async () => {
    const lines = await script(buildServer(), AMERICAN, 'sqlplus / as sysdba', ['clear columns breaks', 'cl comp', 'clear buffer', 'clear sql', 'clear timing', 'clear foo', 'exit']);
    expect(told(lines).slice(6, -2)).toEqual(['SQL> columns cleared', 'breaks cleared', 'SQL> computes cleared', 'SQL> buffer cleared', 'SQL> sql cleared', 'SQL> SQL> SP2-0158: unknown CLEAR option "foo"']);
  });

  it('a statement refused for lack of a connection enters the buffer', async () => {
    expect(told(await silent(buildServer(), ['disconnect', 'select 7 from dual;', 'list'], AMERICAN))).toEqual(['SP2-0640: Not connected', '  1* select 7 from dual']);
  });

  it('line breaks inside a DBMS_OUTPUT line', async () => {
    const outputOf = async (text: string): Promise<string[]> => {
      const lines = await silent(buildServer(), ['set serveroutput on feedback off tab on', `exec dbms_output.put_line(${text});`, 'prompt end'], 'export NLS_LANG=AMERICAN_AMERICA.AL32UTF8');
      return lines.slice(0, lines.indexOf('end'));
    };
    expect(await outputOf("'a'||chr(10)")).toEqual(['a', '', '']);
    expect(await outputOf("'a'||chr(10)||chr(10)")).toEqual(['a', '', '', '', '']);
    expect(await outputOf("'a'||chr(10)||'  b'")).toEqual(['a', '  b']);
    expect(await outputOf('chr(10)')).toEqual(['', '', '']);
  });

  it('a default on an OUT parameter is PLS-00230', async () => {
    const lines = await silent(buildServer(), ["create or replace procedure zzp(a number, b out varchar2 default 'x') as begin null; end;", '/', 'show errors'], AMERICAN);
    expect(told(lines).slice(0, 2)).toEqual(['Warning: Procedure created with compilation errors.', 'Errors for PROCEDURE ZZP:']);
    expect(told(lines).slice(4).join(' ').replace(/\s+/g, ' ')).toBe('1/25 PLS-00230: OUT and IN OUT formal parameters may not have default expressions');
  });

  it('DUAL is scanned only when DUMMY is read', async () => {
    const rows = async (query: string): Promise<string[]> => told(await silent(buildServer(), ['set autotrace traceonly explain', query], AMERICAN)).filter((line) => /^\|[* ]/.test(line)).slice(1);
    expect(await rows('select dummy from dual;')).toEqual([
      '|   0 | SELECT STATEMENT  |      |     1 |     2 |     2   (0)| 00:00:01 |', '|   1 |  TABLE ACCESS FULL| DUAL |     1 |     2 |     2   (0)| 00:00:01 |',
    ]);
    expect(await rows('select sysdate from dual;')).toEqual([
      '|   0 | SELECT STATEMENT |      |     1 |     2   (0)| 00:00:01 |', '|   1 |  FAST DUAL       |      |     1 |     2   (0)| 00:00:01 |',
    ]);
  });
});

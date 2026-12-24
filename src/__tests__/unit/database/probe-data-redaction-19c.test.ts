/**
 * DBMS_REDACT as measured on the 19.3 image (SQL*Plus, scratch accounts ZR, owner, and ZL, reader).
 * The mask is applied to the values of the select list, not to the rows: WHERE, HAVING, GROUP BY and ORDER BY still see the real
 * value, a function of the select list sees the masked one (LENGTH of a fully redacted name is 1, SUM of redacted salaries is 0).
 * The policy expression is evaluated for the session; EXEMPT REDACTION POLICY and SYS escape it, the owner of the table does not.
 * Before the change only the literal form SESSION_USER NOT IN (...) was read (any other expression masked everybody), WHERE filtered
 * masked rows, the formats of PARTIAL and REGEXP were not Oracle's, and any fault in the parameters was stored: 11 of the 12 cases
 * fall. The one that passes either way is the witness 'reads the real values without a policy', built in the same lab.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { typed } from '../../support/sqlplusTyping';

let shell: SqlPlusSubShell;
const sql = (text: string): string => typed(shell, text);
const cells = (query: string): string[] => sql(query).split('\n').map(line => line.trim()).filter(line => line !== '');
const redact = (routine: string, args: string): string => sql(`EXEC DBMS_REDACT.${routine}(object_schema=>'ZR', object_name=>'CL', policy_name=>'p1', ${args})`);
const mask = (column: string, args: string): string => redact('ALTER_POLICY', `action=>DBMS_REDACT.ADD_COLUMN, column_name=>'${column}', ${args}`);
const asReader = (): void => { sql('CONNECT zl/zl'); };
const asSysdba = (): void => { sql('CONNECT / AS SYSDBA'); };

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  shell = SqlPlusSubShell.create(new LinuxServer('linux-server', 'srv', 100, 100), ['/', 'as', 'sysdba']).subShell;
  for (const line of [
    'SET FEEDBACK OFF PAGESIZE 0 LINESIZE 150',
    'CREATE USER zr IDENTIFIED BY zr QUOTA UNLIMITED ON users;',
    'CREATE USER zl IDENTIFIED BY zl QUOTA UNLIMITED ON users;',
    'GRANT CREATE SESSION, CREATE TABLE TO zr, zl;',
    'CREATE TABLE zr.cl (id NUMBER, nom VARCHAR2(20), carte VARCHAR2(19), sal NUMBER(8,2), jour DATE, tel VARCHAR2(14), courriel VARCHAR2(30));',
    "INSERT INTO zr.cl VALUES (1,'Anne Dupin','4970-1012-3456-7890',2100.50,DATE '1980-05-14','06 12 34 56 78','anne.dupin@exemple.fr');",
    "INSERT INTO zr.cl VALUES (2,'Paul Roche','4970202345678901',4200,DATE '1975-11-02',NULL,'paul@exemple.fr');",
    'COMMIT;',
    'GRANT SELECT ON zr.cl TO zl;',
  ]) sql(line);
});

const maskedLab = (): void => {
  redact('ADD_POLICY', "column_name=>'CARTE', function_type=>DBMS_REDACT.PARTIAL, function_parameters=>'VVVVFVVVVFVVVVFVVVV,VVVV-VVVV-VVVV-VVVV,*,1,12', expression=>'1=1'");
  mask('SAL', 'function_type=>DBMS_REDACT.FULL');
  mask('NOM', 'function_type=>DBMS_REDACT.FULL');
  mask('JOUR', "function_type=>DBMS_REDACT.PARTIAL, function_parameters=>'m1d1Y'");
  mask('TEL', "function_type=>DBMS_REDACT.PARTIAL, function_parameters=>'VVFVVFVVFVVFVV,VV VV VV VV VV,X,3,6'");
  mask('COURRIEL', 'function_type=>DBMS_REDACT.REGEXP, regexp_pattern=>DBMS_REDACT.RE_PATTERN_EMAIL_ADDRESS, regexp_replace_string=>DBMS_REDACT.RE_REDACT_EMAIL_NAME, regexp_position=>DBMS_REDACT.RE_BEGINNING, regexp_occurrence=>DBMS_REDACT.RE_FIRST');
};

describe('what a masked account reads', () => {
  it('reads the real values without a policy', () => {
    asReader();
    expect(cells('SELECT carte FROM zr.cl ORDER BY id;')).toEqual(['4970-1012-3456-7890', '4970202345678901']);
  });

  it('writes each mask in the format of its function', () => {
    maskedLab();
    asReader();
    expect(cells('SELECT carte FROM zr.cl ORDER BY id;')).toEqual(['****-****-****-7890', '****-****-****-1']);
    expect(cells('SELECT sal FROM zr.cl;')).toEqual(['0', '0']);
    expect(cells("SELECT TO_CHAR(jour, 'YYYY-MM-DD') FROM zr.cl ORDER BY id;")).toEqual(['1980-01-01', '1975-01-01']);
    expect(cells('SELECT tel FROM zr.cl WHERE id = 1;')).toEqual(['06 XX XX 56 78']);
    expect(cells('SELECT courriel FROM zr.cl;')).toEqual(['xxxx@exemple.fr', 'xxxx@exemple.fr']);
  });

  it('computes on the masked value in the select list and on the real one everywhere else', () => {
    maskedLab();
    asReader();
    expect(cells('SELECT LENGTH(nom) FROM zr.cl;')).toEqual(['1', '1']);
    expect(cells('SELECT SUBSTR(carte, 1, 6) FROM zr.cl WHERE id = 1;')).toEqual(['****-*']);
    expect(cells('SELECT id FROM zr.cl WHERE sal > 3000;')).toEqual(['2']);
    expect(cells('SELECT id FROM zr.cl ORDER BY sal DESC;')).toEqual(['2', '1']);
    expect(cells('SELECT SUM(sal) + COUNT(nom) FROM zr.cl;')).toEqual(['2']);
    expect(cells("SELECT id || ':' || (SELECT MAX(sal) FROM zr.cl) FROM zr.cl;")).toEqual(['1:0', '2:0']);
    expect(cells('SELECT x FROM (SELECT sal x FROM zr.cl) WHERE x > 0;')).toEqual(['0', '0']);
    expect(cells('SELECT DISTINCT sal FROM zr.cl;')).toEqual(['0']);
  });

  it('refuses to copy a masked value, or to combine it with UNION', () => {
    maskedLab();
    asReader();
    const refused = /ORA-28081: Insufficient privileges - the command references a redacted object\./;
    expect(sql('CREATE TABLE copie AS SELECT * FROM zr.cl;')).toMatch(refused);
    sql('CREATE TABLE dest (n NUMBER);');
    expect(sql('INSERT INTO dest SELECT sal FROM zr.cl;')).toMatch(refused);
    expect(sql('INSERT INTO dest VALUES ((SELECT MAX(sal) FROM zr.cl));')).toMatch(refused);
    expect(sql('INSERT INTO dest SELECT id FROM zr.cl;')).not.toMatch(/ORA-/);
    expect(cells('SELECT COUNT(*) FROM dest;')).toEqual(['2']);
    expect(sql('SELECT sal FROM zr.cl UNION SELECT id FROM zr.cl;')).toMatch(/ORA-28094: SQL construct not supported by data redaction/);
  });
});

describe('who is masked', () => {
  it('masks the owner of the table, neither SYS nor a holder of EXEMPT REDACTION POLICY', () => {
    maskedLab();
    expect(cells('SELECT sal FROM zr.cl WHERE id = 2;')).toEqual(['4200']);
    sql('CONNECT zr/zr');
    expect(cells('SELECT sal FROM cl WHERE id = 2;')).toEqual(['0']);
    asSysdba();
    sql('GRANT EXEMPT REDACTION POLICY TO zl;');
    asReader();
    expect(cells('SELECT sal FROM zr.cl WHERE id = 2;')).toEqual(['4200']);
  });

  it('evaluates the expression for the session user', () => {
    maskedLab();
    redact('ALTER_POLICY', "action=>DBMS_REDACT.MODIFY_EXPRESSION, expression=>'SYS_CONTEXT(''USERENV'',''SESSION_USER'') != ''ZL'''");
    asReader();
    expect(cells('SELECT sal FROM zr.cl WHERE id = 2;')).toEqual(['4200']);
    sql('CONNECT zr/zr');
    expect(cells('SELECT sal FROM cl WHERE id = 2;')).toEqual(['0']);
  });

  it('evaluates the expression for the roles of the session', () => {
    maskedLab();
    sql('CREATE ROLE zrole;');
    redact('ALTER_POLICY', "action=>DBMS_REDACT.MODIFY_EXPRESSION, expression=>'SYS_CONTEXT(''SYS_SESSION_ROLES'',''ZROLE'') = ''FALSE'''");
    asReader();
    expect(cells('SELECT sal FROM zr.cl WHERE id = 2;')).toEqual(['0']);
    asSysdba();
    sql('GRANT zrole TO zl;');
    asReader();
    expect(cells('SELECT sal FROM zr.cl WHERE id = 2;')).toEqual(['4200']);
  });
});

describe('the life of a policy', () => {
  it('refuses a wrong name, a second policy and a repeated switch', () => {
    maskedLab();
    expect(redact('ADD_POLICY', "expression=>'1=1'")).toMatch(/ORA-28069: A data redaction policy already exists on this object\.\nORA-06512: at "SYS\.DBMS_REDACT_INT", line 3\nORA-06512: at "SYS\.DBMS_REDACT", line 21/);
    expect(sql("EXEC DBMS_REDACT.DROP_POLICY('ZR','CL','P1')")).toMatch(/ORA-28072: The specified policy name is incorrect\./);
    expect(sql("EXEC DBMS_REDACT.ENABLE_POLICY('ZR','CL','p1')")).toMatch(/ORA-28079: The policy was already enabled\./);
    sql("EXEC DBMS_REDACT.DISABLE_POLICY('ZR','CL','p1')");
    expect(sql("EXEC DBMS_REDACT.DISABLE_POLICY('ZR','CL','p1')")).toMatch(/ORA-28080: The policy was already disabled\./);
    asReader();
    expect(cells('SELECT sal FROM zr.cl WHERE id = 2;')).toEqual(['4200']);
  });

  it('refuses parameters it could not apply', () => {
    const partial = (column: string, parameters: string): string => redact('ADD_POLICY', `column_name=>'${column}', function_type=>DBMS_REDACT.PARTIAL, function_parameters=>'${parameters}', expression=>'1=1'`);
    expect(partial('CARTE', 'zorg')).toMatch(/ORA-28074: The "REDACT_PARTIAL_INPUT_FORMAT" field/);
    expect(partial('CARTE', 'VVV,VV,*,1,2')).toMatch(/ORA-28085: The input and output lengths of the redaction do not match\./);
    expect(partial('SAL', '9,3,1')).toMatch(/ORA-28074: The "REDACT_PARTIAL_MASKTO" field/);
    expect(partial('JOUR', 'm13d1y2000')).toMatch(/ORA-28074: The "REDACT_PARTIAL_DATE_MONTH" field/);
    expect(partial('RIEN', '9,1,2')).toMatch(/ORA-28066: invalid column "RIEN"/);
    expect(cells('SELECT COUNT(*) FROM redaction_policies;')).toEqual(['0']);
  });

  it('refuses an expression it could not evaluate', () => {
    const withExpression = (expression: string): string => redact('ADD_POLICY', `expression=>'${expression}'`);
    expect(withExpression('zorg=1')).toMatch(/ORA-28086: The data redaction policy expression has an error\.\nORA-00904: "ZORG": invalid identifier/);
    expect(withExpression("upper(''a'')=''A''")).toMatch(/ORA-28087: The policy expression has an unsupported \(use of\) operator 'UPPER'\./);
    expect(withExpression("SYS_CONTEXT(''ZZ'',''A'')=1")).toMatch(/ORA-28089: invalid SYS_CONTEXT namespace ZZ in policy expression/);
    expect(withExpression('1=')).toMatch(/ORA-00936: missing expression/);
  });

  it('disappears with its table', () => {
    maskedLab();
    sql('DROP TABLE zr.cl PURGE;');
    expect(cells('SELECT COUNT(*) FROM redaction_policies;')).toEqual(['0']);
  });

  it('ships no policy at all', () => {
    expect(cells('SELECT COUNT(*) FROM redaction_policies;')).toEqual(['0']);
  });
});

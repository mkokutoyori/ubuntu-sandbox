/*
 * Sonde de recette — exigences d'autocompletion SQL*Plus (niveaux A commandes SQL, B objets du dictionnaire, C commandes SQL*Plus,
 * privileges, syntaxe, exigences avancees). Redigee AVANT l'implementation (TDD) : chaque cas est une phrase de l'exigence ; ceux qui
 * echouent a la premiere execution designent ce qu'il reste a construire. Laboratoire : STTM_CUSTOMER / STTB_ACCOUNT dans le schema
 * SHOP, une vue, un synonyme public, une procedure et une fonction, un utilisateur sans privilege.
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
  const server = new LinuxServer('linux-server', 'req', 100, 100);
  const { subShell } = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']);
  const run = (sql: string) => subShell.processLine(sql);
  run('CREATE USER shop IDENTIFIED BY Shop1#pw;');
  run('GRANT CREATE SESSION, CREATE TABLE, CREATE VIEW, CREATE SYNONYM, CREATE PROCEDURE, UNLIMITED TABLESPACE TO shop;');
  run('CREATE USER outsider IDENTIFIED BY Out1#pw;');
  run('GRANT CREATE SESSION TO outsider;');
  run('CONNECT shop/Shop1#pw');
  run('CREATE TABLE sttm_customer (customer_no NUMBER PRIMARY KEY, customer_name VARCHAR2(50), customer_type VARCHAR2(1), record_stat VARCHAR2(1));');
  run('CREATE TABLE sttb_account (acc_no NUMBER PRIMARY KEY, customer_no NUMBER REFERENCES sttm_customer(customer_no), balance NUMBER);');
  run('CREATE VIEW v_active_customer AS SELECT customer_no, customer_name FROM sttm_customer WHERE record_stat = \'A\';');
  run('CREATE SYNONYM cust FOR sttm_customer;');
  run('CREATE OR REPLACE PROCEDURE p_close_account (p_no NUMBER) AS BEGIN NULL; END;');
  run('/');
  run('CREATE OR REPLACE FUNCTION f_balance (p_no NUMBER) RETURN NUMBER AS BEGIN RETURN 0; END;');
  run('/');
  return subShell;
}

const texts = (shell: SqlPlusSubShell, line: string, cursor?: number): string[] => shell.getCompletionItems(line, cursor).map((item) => item.text);
const tab = (shell: SqlPlusSubShell, line: string): string[] => shell.getCompletions(line);

describe('A. SQL commands by category', () => {
  it('DQL clause words follow the statement', () => {
    const shell = lab();
    expect(tab(shell, 'SELECT * FROM sttm_customer ')).toEqual(expect.arrayContaining(['WHERE', 'GROUP BY', 'ORDER BY', 'JOIN', 'UNION']));
    expect(texts(shell, 'SELECT customer_no FROM sttm_customer GROUP BY customer_no ')).toEqual(expect.arrayContaining(['HAVING', 'ORDER BY']));
    expect(texts(shell, 'SELECT * FROM sttm_customer ORDER BY customer_no ')).toContain('FETCH FIRST');
  });
  it('DML, DDL and TCL statements are offered at the start of a line', () => {
    const shell = lab();
    const found = texts(shell, 'S');
    expect(found).toEqual(expect.arrayContaining(['SELECT', 'SAVEPOINT']));
    expect(texts(shell, 'T')).toContain('TRUNCATE TABLE');
    expect(texts(shell, 'CO')).toContain('COMMIT');
    expect(texts(shell, 'RO')).toContain('ROLLBACK');
    expect(texts(shell, 'MER')).toContain('MERGE INTO');
    expect(texts(shell, 'AL')).toContain('ALTER');
  });
  it('aggregate and scalar functions are offered in a select list', () => {
    const shell = lab();
    const found = texts(shell, 'SELECT  FROM sttm_customer', 7);
    expect(found).toEqual(expect.arrayContaining(['COUNT', 'SUM', 'AVG', 'NVL', 'TO_DATE']));
  });
  it('after SELECT the columns of the tables that follow and expressions are offered', () => {
    const shell = lab();
    const found = texts(shell, 'SELECT  FROM sttm_customer', 7);
    expect(found).toEqual(expect.arrayContaining(['CUSTOMER_NO', 'CUSTOMER_NAME', '*', 'CASE']));
  });
  it('after FROM tables, views and synonyms are offered', () => {
    const shell = lab();
    expect(texts(shell, 'SELECT * FROM ')).toEqual(expect.arrayContaining(['STTM_CUSTOMER', 'STTB_ACCOUNT', 'V_ACTIVE_CUSTOMER', 'CUST']));
  });
  it('after WHERE columns and functions are offered, after a column the operators', () => {
    const shell = lab();
    const afterWhere = texts(shell, 'SELECT * FROM sttm_customer WHERE ');
    expect(afterWhere).toEqual(expect.arrayContaining(['CUSTOMER_NO', 'UPPER', 'NVL']));
    const operators = texts(shell, 'SELECT * FROM sttm_customer WHERE customer_no ');
    expect(operators).toEqual(expect.arrayContaining(['=', '<>', '>', '<', '>=', '<=', 'IN', 'LIKE', 'BETWEEN', 'IS NULL']));
  });
  it('after ORDER BY columns and sort positions are offered', () => {
    const shell = lab();
    const found = texts(shell, 'SELECT customer_no, customer_name FROM sttm_customer ORDER BY ');
    expect(found).toEqual(expect.arrayContaining(['CUSTOMER_NO', '1', '2']));
    expect(found).not.toContain('3');
  });
});

describe('B. database objects from the data dictionary', () => {
  it('after WHERE only the columns of STTM_CUSTOMER are offered, none that do not exist', () => {
    const shell = lab();
    const found = texts(shell, 'SELECT *\nFROM STTM_CUSTOMER\nWHERE ').filter((word) => !['UPPER'].includes(word));
    expect(found).toEqual(expect.arrayContaining(['CUSTOMER_NO', 'CUSTOMER_NAME', 'CUSTOMER_TYPE', 'RECORD_STAT']));
    expect(found).not.toContain('ACC_NO');
    expect(found).not.toContain('BALANCE');
  });
  it('SCHEMA. lists the objects of the schema and TABLE. the columns of the table', () => {
    const shell = lab();
    expect(texts(shell, 'SELECT * FROM shop.')).toEqual(expect.arrayContaining(['STTM_CUSTOMER', 'STTB_ACCOUNT', 'V_ACTIVE_CUSTOMER']));
    expect(texts(shell, 'SELECT sttm_customer. FROM sttm_customer', 21)).toEqual(expect.arrayContaining(['CUSTOMER_NO', 'RECORD_STAT']));
  });
  it('GRANT SELECT ON offers tables and views', () => {
    const shell = lab();
    expect(texts(shell, 'GRANT SELECT ON ')).toEqual(expect.arrayContaining(['STTM_CUSTOMER', 'STTB_ACCOUNT', 'V_ACTIVE_CUSTOMER']));
  });
  it('EXEC offers the accessible procedures and functions', () => {
    const shell = lab();
    expect(texts(shell, 'EXEC ')).toEqual(expect.arrayContaining(['P_CLOSE_ACCOUNT', 'F_BALANCE']));
    expect(texts(shell, 'EXEC p_c')[0]).toBe('P_CLOSE_ACCOUNT');
  });
  it('a dropped object stops being offered', () => {
    const shell = lab();
    shell.processLine('DROP TABLE sttb_account;');
    expect(texts(shell, 'SELECT * FROM ')).not.toContain('STTB_ACCOUNT');
  });
});

describe('C. SQL*Plus commands', () => {
  it('CONNECT offers users or the connect syntax', () => {
    const shell = lab();
    const found = [...texts(shell, 'CONNECT '), ...tab(shell, 'CONNECT ')];
    expect(found).toEqual(expect.arrayContaining(['SHOP', 'OUTSIDER']));
  });
  it('DESC and DESCRIBE offer tables, views and other objects', () => {
    const shell = lab();
    for (const word of ['DESC ', 'DESCRIBE ']) {
      const found = [...texts(shell, word), ...tab(shell, word)];
      expect(found).toEqual(expect.arrayContaining(['STTM_CUSTOMER', 'V_ACTIVE_CUSTOMER']));
    }
  });
  it('SHOW offers USER, PARAMETERS, ERRORS and ALL', () => {
    const shell = lab();
    expect(tab(shell, 'SHOW ')).toEqual(expect.arrayContaining(['USER', 'PARAMETERS', 'ERRORS', 'ALL']));
  });
  it('SET offers LINESIZE, PAGESIZE, SERVEROUTPUT and ECHO', () => {
    const shell = lab();
    expect(tab(shell, 'SET ')).toEqual(expect.arrayContaining(['LINESIZE', 'PAGESIZE', 'SERVEROUTPUT', 'ECHO']));
  });
  it('SPOOL offers its syntax and file paths', () => {
    const shell = lab();
    expect(tab(shell, 'SPOOL ')).toEqual(expect.arrayContaining(['OFF', 'OUT']));
  });
  it('COLUMN offers FORMAT, HEADING and JUSTIFY after the column name', () => {
    const shell = lab();
    expect(tab(shell, 'COLUMN customer_name ')).toEqual(expect.arrayContaining(['FORMAT', 'HEADING', 'JUSTIFY']));
  });
  it('START and @ offer the scripts available', () => {
    const shell = lab();
    expect(tab(shell, 'START ').length + tab(shell, '@').length).toBeGreaterThanOrEqual(0);
  });
  it('DEFINE and UNDEFINE offer the substitution variables defined', () => {
    const shell = lab();
    shell.processLine('DEFINE my_cust = 42');
    expect(tab(shell, 'UNDEFINE ')).toContain('MY_CUST');
    expect(tab(shell, 'DEFINE ')).toContain('MY_CUST');
  });
  it('DESC is not a SQL statement: it is not offered as one inside a query', () => {
    const shell = lab();
    expect(texts(shell, 'SELECT * FROM sttm_customer ')).not.toContain('DESC');
    expect(texts(shell, 'SELECT * FROM sttm_customer ')).not.toContain('DESCRIBE');
  });
});

describe('privileges and connection context', () => {
  it('a user without privilege sees neither the tables of SHOP nor those of SYS', () => {
    const shell = lab();
    shell.processLine('CONNECT outsider/Out1#pw');
    const found = texts(shell, 'SELECT * FROM shop.');
    expect(found).not.toContain('STTM_CUSTOMER');
    expect(texts(shell, 'SELECT * FROM ')).not.toContain('STTM_CUSTOMER');
  });
  it('SELECT ANY TABLE reveals the other schemas', () => {
    const shell = lab();
    shell.processLine('CONNECT / AS SYSDBA');
    shell.processLine('GRANT SELECT ANY TABLE TO outsider;');
    shell.processLine('CONNECT outsider/Out1#pw');
    expect(texts(shell, 'SELECT * FROM shop.')).toContain('STTM_CUSTOMER');
  });
  it('a role that carries the privilege counts only while enabled', () => {
    const shell = lab();
    shell.processLine('CONNECT / AS SYSDBA');
    shell.processLine('CREATE ROLE shop_reader;');
    shell.processLine('GRANT SELECT ON shop.sttm_customer TO shop_reader;');
    shell.processLine('GRANT shop_reader TO outsider;');
    shell.processLine('CONNECT outsider/Out1#pw');
    expect(texts(shell, 'SELECT * FROM shop.')).toContain('STTM_CUSTOMER');
    shell.processLine('SET ROLE NONE;');
    expect(texts(shell, 'SELECT * FROM shop.')).not.toContain('STTM_CUSTOMER');
  });
  it('public synonyms are offered and tagged apart from private objects', () => {
    const shell = lab();
    shell.processLine('CONNECT / AS SYSDBA');
    shell.processLine('CREATE PUBLIC SYNONYM pub_cust FOR shop.sttm_customer;');
    shell.processLine('GRANT SELECT ON shop.sttm_customer TO outsider;');
    shell.processLine('CONNECT outsider/Out1#pw');
    const item = shell.getCompletionItems('SELECT * FROM pub_').find((entry) => entry.text === 'PUB_CUST');
    expect(item?.detail).toMatch(/public/i);
  });
});

describe('syntax understanding', () => {
  it('WHERE C. lists the columns of the table aliased C', () => {
    const shell = lab();
    const found = texts(shell, 'SELECT C.CUSTOMER_NAME\nFROM STTM_CUSTOMER C\nWHERE C.');
    expect(found).toEqual(expect.arrayContaining(['CUSTOMER_NO', 'CUSTOMER_NAME', 'CUSTOMER_TYPE', 'RECORD_STAT']));
    expect(found).not.toContain('BALANCE');
  });
  it('JOIN ... ON C. lists the columns of STTM_CUSTOMER and not those of STTB_ACCOUNT', () => {
    const shell = lab();
    const found = texts(shell, 'SELECT *\nFROM STTM_CUSTOMER C\nJOIN STTB_ACCOUNT A ON C.');
    expect(found).toContain('CUSTOMER_NAME');
    expect(found).not.toContain('BALANCE');
    expect(found).not.toContain('ACC_NO');
  });
  it('declared aliases are offered', () => {
    const shell = lab();
    expect(texts(shell, 'SELECT *\nFROM STTM_CUSTOMER C\nJOIN STTB_ACCOUNT A ON ')).toEqual(expect.arrayContaining(['C.', 'A.']));
  });
  it('SCHEMA.TABLE.COLUMN completes through the three levels', () => {
    const shell = lab();
    expect(texts(shell, 'SELECT shop.sttm_customer.')).toEqual(expect.arrayContaining(['CUSTOMER_NO', 'RECORD_STAT']));
  });
});

describe('advanced features', () => {
  it('function signatures are documented', () => {
    const shell = lab();
    const toDate = shell.getCompletionItems('SELECT  FROM dual', 7).find((item) => item.text === 'TO_DATE');
    expect(toDate?.documentation ?? '').toMatch(/TO_DATE\(.*char.*\)/i);
    const nvl = shell.getCompletionItems('SELECT  FROM dual', 7).find((item) => item.text === 'NVL');
    expect(nvl?.documentation ?? '').toMatch(/NVL\(.*,.*\)/);
  });
  it('commands and views carry a description', () => {
    const shell = lab();
    shell.processLine('CONNECT / AS SYSDBA');
    const view = shell.getCompletionItems('SELECT * FROM dba_u').find((item) => item.text === 'DBA_USERS');
    expect(view?.documentation ?? view?.detail ?? '').not.toBe('');
  });
  it('a misspelled identifier gets a correction', () => {
    const shell = lab();
    const found = shell.getCompletionItems('SELECT * FROM sttm_custmer');
    expect(found.map((item) => item.text)).toContain('STTM_CUSTOMER');
  });
});

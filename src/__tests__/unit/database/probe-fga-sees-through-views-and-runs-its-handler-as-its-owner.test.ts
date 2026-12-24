/**
 * Fine-grained auditing measured on Oracle 19.3 (container, 2026-12-24): a column policy ignores a view query that does not use
 * the column, the handler runs with its owner's rights, its failure refuses the statement (ORA-28144, then the handler's own
 * stack), and dropping the table drops its policies.
 *
 * Before the change `SELECT nom FROM zh.vue` was recorded, a reader without EXECUTE on the handler got PLS-00201 for every
 * audited SELECT, the failure came without ORA-28144, and DBA_AUDIT_POLICIES kept the policies of a dropped table: 4 cases fall
 * (git stash on the sources). The witness (a query that reads the column, straight or through the view) passes either way.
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
const lines = (query: string): string[] => sql(query).split('\n').map(line => line.trim()).filter(line => line !== '');
const audited = (): string[] => lines('SELECT db_user || \'|\' || sql_text FROM dba_fga_audit_trail ORDER BY extended_timestamp;');
const addPolicy = (more = ''): string => sql(`EXEC DBMS_FGA.ADD_POLICY(object_schema=>'ZH', object_name=>'CLIENTS', policy_name=>'CARTES', audit_column=>'CARTE'${more})`);
const WITH_HANDLER = ", handler_schema=>'ZH', handler_module=>'ALERTER'";

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  shell = SqlPlusSubShell.create(new LinuxServer('linux-server', 'srv', 100, 100), ['/', 'as', 'sysdba']).subShell;
  for (const line of [
    'SET FEEDBACK OFF PAGESIZE 0 LINESIZE 150',
    'CREATE USER zh IDENTIFIED BY zh QUOTA UNLIMITED ON users;',
    'CREATE USER zk IDENTIFIED BY zk;',
    'GRANT CREATE SESSION TO zk;',
    'CREATE TABLE zh.clients (id NUMBER, nom VARCHAR2(20), carte VARCHAR2(19));',
    "INSERT INTO zh.clients VALUES (1, 'Anne', '4970-7890');",
    'COMMIT;',
    'CREATE VIEW zh.vue AS SELECT id, nom, SUBSTR(carte, -4) fin FROM zh.clients;',
    'CREATE VIEW zh.tout (numero, qui, secret) AS SELECT id, nom, carte FROM zh.clients;',
    'CREATE VIEW zh.double AS SELECT nom, fin FROM zh.vue;',
    'CREATE TABLE zh.alertes (qui VARCHAR2(30), objet VARCHAR2(60));',
    'GRANT SELECT ON zh.clients TO zk;',
    'GRANT SELECT ON zh.vue TO zk;',
    'GRANT SELECT ON zh.tout TO zk;',
    'GRANT SELECT ON zh.double TO zk;',
  ]) sql(line);
});

describe('a column policy', () => {
  it('records the reads of the column, straight or through a view', () => {
    addPolicy();
    sql('CONNECT zk/zk');
    for (const query of ['SELECT * FROM zh.clients;', 'SELECT nom, fin FROM zh.vue;', 'SELECT qui FROM zh.tout WHERE secret IS NOT NULL;', 'SELECT * FROM zh.double;']) sql(query);
    sql('CONNECT / AS SYSDBA');
    expect(audited()).toEqual(['ZK|SELECT * FROM zh.clients', 'ZK|SELECT nom, fin FROM zh.vue', 'ZK|SELECT qui FROM zh.tout WHERE secret IS NOT NULL', 'ZK|SELECT * FROM zh.double']);
  });

  it('ignores the view queries that leave the column out', () => {
    addPolicy();
    sql('CONNECT zk/zk');
    for (const query of ['SELECT nom FROM zh.vue;', 'SELECT qui FROM zh.tout;', 'SELECT COUNT(*) FROM zh.vue;', 'SELECT nom FROM zh.double;', 'SELECT fin FROM zh.vue;']) sql(query);
    sql('CONNECT / AS SYSDBA');
    expect(audited()).toEqual(['ZK|SELECT fin FROM zh.vue']);
  });

  it('calls the handler with the rights of its owner', () => {
    sql("CREATE PROCEDURE zh.alerter(s VARCHAR2, o VARCHAR2, p VARCHAR2) AS PRAGMA AUTONOMOUS_TRANSACTION; BEGIN INSERT INTO zh.alertes VALUES (SYS_CONTEXT('USERENV','SESSION_USER'), s||'.'||o||'/'||p); COMMIT; END;");
    addPolicy(WITH_HANDLER);
    sql('CONNECT zk/zk');
    expect(lines('SELECT carte FROM zh.clients;')).toEqual(['4970-7890']);
    sql('CONNECT / AS SYSDBA');
    expect(lines("SELECT qui || ' ' || objet FROM zh.alertes;")).toEqual(['ZK ZH.CLIENTS/CARTES']);
  });

  it('refuses the statement whose handler fails', () => {
    sql("CREATE PROCEDURE zh.alerter(s VARCHAR2, o VARCHAR2, p VARCHAR2) AS\nBEGIN\n  RAISE_APPLICATION_ERROR(-20001, 'alarme');\nEND;");
    addPolicy(WITH_HANDLER);
    sql('CONNECT zk/zk');
    expect(sql('SELECT carte FROM zh.clients;')).toContain('ERROR at line 1:\nORA-28144: Failed to execute fine-grained audit handler\nORA-20001: alarme\nORA-06512: at "ZH.ALERTER", line 3\nORA-06512: at line 1');
    expect(lines('SELECT nom FROM zh.clients;')).toEqual(['Anne']);
  });

  it('goes away with its table', () => {
    addPolicy();
    expect(lines('SELECT policy_name FROM dba_audit_policies;')).toEqual(['CARTES']);
    sql('DROP TABLE zh.clients;');
    expect(lines('SELECT policy_name FROM dba_audit_policies;')).toEqual([]);
  });
});

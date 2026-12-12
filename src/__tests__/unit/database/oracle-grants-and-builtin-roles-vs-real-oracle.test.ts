/*
 * Sonde — GRANT / REVOKE et rôles prédéfinis contre Oracle Database Free 23.26.4 (docker), un même script des deux côtés (statement par statement).
 * Écarts mesurés puis fermés : le rôle DBA ne portait que 33 privilèges système sur 287 (Oracle Free 23ai ; 235 sur Oracle 19c, mesure b101) (SYSTEM ne pouvait pas faire DROP ROLE), 84 rôles
 * Oracle-maintained manquaient ; GRANT ALL sur un objet stockait « ALL » au lieu des privilèges propres au type d'objet ; EXECUTE sur une table,
 * SELECT sur une procédure, INSERT sur une séquence, ALTER sur une vue, SELECT sur un type étaient acceptés ; WITH ADMIN OPTION sur un privilège
 * objet, GRANT SELECT (col), deux fois le même bénéficiaire, un privilège objet inconnu, DEFAULT ROLE d'un rôle non accordé, CREATE USER "" /
 * CREATE ROLE "" étaient acceptés ; REVOKE d'un privilège système non accordé répondait ORA-01927 au lieu d'ORA-01952 ; REVOKE INSERT (col) est
 * refusé par ORA-01750 (une lecture antérieure du contraire était fausse). Discrimination (git stash des sources suivies) : 20 des 22 cas
 * tombent avant le correctif ; les deux témoins (privilèges de CONNECT, GRANT SELECT simple) passent avant et après.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { typed } from '../../support/sqlplusTyping';

let shell: SqlPlusSubShell;
const run = (sql: string): string => typed(shell, sql);
const count = (sql: string): number => Number(/^\s*(\d+)\s*$/m.exec(run(sql))?.[1] ?? NaN);

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); resetAllOracleInstances(); Logger.reset();
  const server = new LinuxServer('linux-server', 'grt', 100, 100);
  shell = SqlPlusSubShell.create(server, ['system/oracle']).subShell;
  run('CREATE USER s1 IDENTIFIED BY "Passw0rd#1";');
  run('GRANT CREATE SESSION TO s1;');
  run('CREATE TABLE t_all (a NUMBER, b NUMBER);');
  run('CREATE VIEW v_all AS SELECT * FROM t_all;');
  run('CREATE SEQUENCE q_all;');
  run('CREATE OR REPLACE PROCEDURE p_all AS BEGIN NULL; END;');
  run('CREATE TYPE ty_all AS OBJECT (a NUMBER);');
});

const privilegesOf = (table: string): string[] => run(`SELECT privilege FROM dba_tab_privs WHERE grantee = 'S1' AND table_name = '${table}' ORDER BY 1;`)
  .split('\n').map((line) => line.trim()).filter((line) => /^[A-Z ]+$/.test(line) && line !== 'PRIVILEGE');

describe('predefined roles', () => {
  it('WITNESS: CONNECT holds CREATE SESSION and SET CONTAINER', () => {
    expect(count("SELECT COUNT(*) FROM dba_sys_privs WHERE grantee = 'CONNECT';")).toBe(2);
  });
  it('DBA holds the 235 system privileges of the real role', () => {
    expect(count("SELECT COUNT(*) FROM dba_sys_privs WHERE grantee = 'DBA';")).toBe(235);
  });
  it('the 89 Oracle-maintained roles exist and SYSTEM, a DBA, may drop a role', () => {
    expect(count("SELECT COUNT(*) FROM dba_roles WHERE role <> 'DELETE_CATALOG_ROLE';")).toBe(89);
    run('CREATE ROLE r3 IDENTIFIED EXTERNALLY;');
    expect(run('DROP ROLE r3;')).toContain('Role dropped.');
  });
});

describe('GRANT ALL expands per object type', () => {
  it('table, view, sequence, procedure and type', () => {
    run('GRANT ALL ON t_all TO s1;'); run('GRANT ALL PRIVILEGES ON v_all TO s1;'); run('GRANT ALL ON q_all TO s1;');
    run('GRANT ALL ON p_all TO s1;'); run('GRANT ALL ON ty_all TO s1;');
    expect(privilegesOf('T_ALL')).toEqual(['ALTER', 'ASSERTION REFERENCES', 'DEBUG', 'DELETE', 'FLASHBACK', 'INDEX', 'INSERT', 'ON COMMIT REFRESH', 'QUERY REWRITE', 'READ', 'REFERENCES', 'SELECT', 'UPDATE']);
    expect(privilegesOf('V_ALL')).toEqual(['DEBUG', 'DELETE', 'FLASHBACK', 'INSERT', 'MERGE VIEW', 'ON COMMIT REFRESH', 'QUERY REWRITE', 'READ', 'REFERENCES', 'SELECT', 'UPDATE']);
    expect(privilegesOf('Q_ALL')).toEqual(['ALTER', 'SELECT']);
    expect(privilegesOf('P_ALL')).toEqual(['DEBUG', 'EXECUTE']);
    expect(privilegesOf('TY_ALL')).toEqual(['DEBUG', 'EXECUTE']);
  });
  it('REVOKE ALL removes what is held and does not complain when run twice', () => {
    run('GRANT ALL ON t_all TO s1;');
    expect(run('REVOKE ALL ON t_all FROM s1;')).toContain('Revoke succeeded.');
    expect(count("SELECT COUNT(*) FROM dba_tab_privs WHERE grantee = 'S1' AND table_name = 'T_ALL';")).toBe(0);
    expect(run('REVOKE ALL ON t_all FROM s1;')).toContain('Revoke succeeded.');
  });
});

describe('refusals', () => {
  it.each([
    ['GRANT EXECUTE ON t_all TO s1;', 'ORA-02224'],
    ['GRANT WRITE ON t_all TO s1;', 'ORA-02224'],
    ['GRANT SELECT ON p_all TO s1;', 'ORA-02225'],
    ['GRANT INSERT ON q_all TO s1;', 'ORA-02205'],
    ['GRANT ALTER ON v_all TO s1;', 'ORA-02204'],
    ['GRANT SELECT ON ty_all TO s1;', 'ORA-02305'],
    ['GRANT BOGUS ON t_all TO s1;', 'ORA-00990'],
    ['GRANT SELECT ON t_all TO s1, s1;', 'ORA-01700'],
    ['GRANT SELECT ON t_all TO s1 WITH ADMIN OPTION;', 'ORA-00993'],
    ['GRANT SELECT (a) ON t_all TO s1;', 'ORA-00969'],
    ['REVOKE SELECT (a) ON t_all FROM s1;', 'ORA-00969'],
    ['CREATE USER "" IDENTIFIED BY x;', 'ORA-01741'],
    ['CREATE ROLE "";', 'ORA-01741'],
    ['REVOKE CREATE TABLE FROM s1;', 'ORA-01952'],
    ['ALTER USER s1 DEFAULT ROLE connect;', 'ORA-01955'],
  ])('%s -> %s', (sql, code) => {
    expect(run(sql)).toContain(code);
  });
  it('REVOKE INSERT (a) is refused by ORA-01750', () => {
    run('GRANT INSERT (a) ON t_all TO s1;');
    expect(run('REVOKE INSERT (a) ON t_all FROM s1;')).toContain('ORA-01750');
  });
  it('WITNESS: a plain GRANT SELECT works', () => {
    expect(run('GRANT SELECT ON t_all TO s1;')).toContain('Grant succeeded.');
  });
});

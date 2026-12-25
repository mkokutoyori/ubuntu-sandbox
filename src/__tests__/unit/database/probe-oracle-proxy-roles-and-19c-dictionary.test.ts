/**
 * Proxy authentication roles, unified policy dictionary and the list of dictionary views, measured on Oracle 19.3 EE.
 *
 * Before the change a proxy session kept every role of its client after WITH NO ROLES, SET ROLE brought back a role the
 * grant withheld, WITH ROLE took one name and refused a list or ALL EXCEPT, a dropped user stayed in PROXY_USERS, and
 * AUDIT_UNIFIED_POLICIES, PROXY_USERS and 32 views had columns or names that 19.3 does not have.
 *
 * 28 of the first 32 cases fall without the change (the 3 cases on grants of older exports, added later, describe a function of that change). The 4 that pass either way are the grant without a clause, WITH ROLE and one role,
 * the client who logs on directly (witnesses that the proxy lab is sound) and the two views that 19.3 does have.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { proxyGrantOf } from '@/database/oracle/security/ProxyAuthorization';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
});

type Run = (sql: string) => string;

function lab(): Run {
  const shell = SqlPlusSubShell.create(new LinuxServer('linux-server', 'ora-proxy', 0, 0), ['/', 'as', 'sysdba']).subShell;
  const run: Run = (sql) => shell.processLine(sql).output.join('\n');
  run('SET HEADING OFF');
  run('SET FEEDBACK OFF');
  return run;
}

function proxyLab(clause: string): Run {
  const run = lab();
  run('CREATE USER client IDENTIFIED BY "Aa_123456";');
  run('CREATE USER front IDENTIFIED BY "Aa_123456";');
  for (const role of ['r_lire', 'r_ecrire', 'r_gerer', 'r_autre']) run(`CREATE ROLE ${role};`);
  run('GRANT CREATE SESSION, r_lire, r_ecrire, r_gerer TO client;');
  run('GRANT CREATE SESSION TO front;');
  run(`ALTER USER client GRANT CONNECT THROUGH front ${clause};`);
  return run;
}

const roles = (run: Run): string[] => run('SELECT role FROM session_roles ORDER BY role;').split('\n').map(line => line.trim()).filter(line => line !== '');

const throughProxy = (run: Run): void => { run('CONNECT front[client]/Aa_123456'); };

describe('roles of a proxy session', () => {
  it.each([
    ['', ['R_ECRIRE', 'R_GERER', 'R_LIRE']],
    ['WITH ROLE r_lire', ['R_LIRE']],
    ['WITH ROLE r_lire, r_gerer', ['R_GERER', 'R_LIRE']],
    ['WITH ROLE ALL EXCEPT r_lire', ['R_ECRIRE', 'R_GERER']],
    ['WITH NO ROLES', []],
  ])('GRANT CONNECT THROUGH front %s enables %j', (clause, expected) => {
    const run = proxyLab(clause);
    throughProxy(run);
    expect(run('SHOW USER')).toMatch(/CLIENT/);
    expect(roles(run)).toEqual(expected);
  });

  it('SET ROLE cannot reach a role the grant withholds', () => {
    const run = proxyLab('WITH ROLE r_lire');
    throughProxy(run);
    expect(run('SET ROLE r_ecrire;')).toMatch(/ORA-01924: role 'R_ECRIRE' not granted or does not exist/);
    run('SET ROLE ALL;');
    expect(roles(run)).toEqual(['R_LIRE']);
  });

  it('SET ROLE ALL brings no role back after WITH NO ROLES', () => {
    const run = proxyLab('WITH NO ROLES');
    throughProxy(run);
    run('SET ROLE ALL;');
    expect(roles(run)).toEqual([]);
  });

  it('the client who logs on directly keeps every role', () => {
    const run = proxyLab('WITH NO ROLES');
    run('CONNECT client/Aa_123456');
    expect(roles(run)).toEqual(['R_ECRIRE', 'R_GERER', 'R_LIRE']);
  });
});

describe('ALTER USER ... GRANT CONNECT THROUGH', () => {
  it.each([
    ['WITH ROLE r_autre', "ORA-01924: role 'R_AUTRE' not granted or does not exist", 0],
    ['WITH ROLE nulle_part', "ORA-01924: role 'NULLE_PART' not granted or does not exist", 56],
    ['WITH ROLE ALL', 'ORA-28160: missing EXCEPT keyword', null],
  ])('%s is refused', (clause, message, column) => {
    const run = proxyLab('');
    const lines = run(`ALTER USER client GRANT CONNECT THROUGH front ${clause};`).split('\n');
    expect(lines).toContain(message);
    if (column !== null) expect(lines.find(line => line.trim() === '*')?.indexOf('*')).toBe(column);
  });

  it('a new grant replaces the constraint of the previous one', () => {
    const run = proxyLab('WITH ROLE r_lire, r_gerer');
    run('ALTER USER client GRANT CONNECT THROUGH front WITH ROLE ALL EXCEPT r_ecrire;');
    expect(run("SELECT authorization_constraint||'|'||role FROM dba_proxies;").trim()).toBe('PROXY MAY NOT ACTIVATE ROLE|R_ECRIRE');
    expect(run("SELECT proxy||'|'||client||'|'||flags FROM proxy_users;").trim()).toBe('FRONT|CLIENT|PROXY MAY NOT ACTIVATE ROLE');
  });

  it('USER_PROXIES shows the proxy what it may do, and nothing to the client', () => {
    const run = proxyLab('WITH ROLE r_lire');
    run('CONNECT front/Aa_123456');
    expect(run("SELECT client||'|'||role FROM user_proxies;").trim()).toBe('CLIENT|R_LIRE');
    run('CONNECT client/Aa_123456');
    expect(run("SELECT client||'|'||role FROM user_proxies;").trim()).not.toMatch(/R_LIRE/);
  });

  it.each([
    [{ role: null, noRoles: false }, 'ALL', []], [{ role: 'R_LIRE', noRoles: false }, 'ONLY', ['R_LIRE']], [{ role: null, noRoles: true }, 'NONE', []],
  ])('a grant saved by an older export %j is read as %s', (old, roleMode, granted) => {
    const base = { client: 'CLIENT', proxy: 'FRONT', authenticationRequired: false };
    expect(proxyGrantOf({ ...base, ...old })).toEqual({ ...base, roleMode, roles: granted });
  });

  it('dropping the client forgets its proxies', () => {
    const run = proxyLab('');
    run('DROP USER client;');
    expect(run('SELECT COUNT(*) FROM proxy_users;').trim()).toBe('0');
  });
});

describe('unified audit policies', () => {
  it('only the last action before ON is an object action', () => {
    const run = lab();
    run('CREATE TABLE piece (id NUMBER);');
    run('CREATE AUDIT POLICY p_piece ACTIONS SELECT, INSERT ON piece;');
    const rows = run("SELECT audit_option||'|'||audit_option_type||'|'||object_name FROM audit_unified_policies WHERE policy_name = 'P_PIECE' ORDER BY 1;");
    expect(rows.split('\n').map(line => line.trim()).filter(Boolean)).toEqual(['INSERT|OBJECT ACTION|PIECE', 'SELECT|STANDARD ACTION|NONE']);
  });

  it('a base table of SYS can be named, an unknown one is ORA-00942', () => {
    const run = lab();
    run('SET FEEDBACK ON');
    expect(run('CREATE AUDIT POLICY p_sys ACTIONS SELECT ON sys.obj$;')).toMatch(/Audit policy created\./);
    expect(run('CREATE AUDIT POLICY p_rien ACTIONS SELECT ON sys.rien;')).toMatch(/ORA-00942/);
  });

  it('an action that applies to no object is ORA-46356', () => {
    const run = lab();
    run('CREATE TABLE piece (id NUMBER);');
    expect(run('CREATE AUDIT POLICY p_faux ACTIONS CREATE TABLE ON piece;')).toMatch(/ORA-46356: missing or invalid action audit option\./);
  });

  it('the shipped policies hold the number of options measured on 19.3', () => {
    const run = lab();
    run('SET PAGESIZE 0');
    const counts = Object.fromEntries(run("SELECT policy_name||' '||COUNT(*) FROM audit_unified_policies GROUP BY policy_name;")
      .split('\n').map(line => line.trim().split(/\s+/)).filter(cells => cells.length === 2));
    expect(counts).toMatchObject({ ORA_DV_AUDPOL: '2180', ORA_DV_AUDPOL2: '19', ORA_RAS_POLICY_MGMT: '35', ORA_SECURECONFIG: '49' });
  });
});

describe('the dictionary of 19.3', () => {
  it.each([
    'dba_ddl_log', 'dba_gg_extract', 'dba_sensitive_columns', 'dba_tsdp_policy', 'dba_mfa_users', 'dba_data_roles', 'dba_scheduler_files',
    'v$nodes', 'v$threads', 'v$session_metric', 'v$system_metric', 'v$cluster_instance',
  ])('%s does not exist', (view) => {
    expect(lab()(`SELECT * FROM ${view};`)).toMatch(/ORA-00942/);
  });

  it('v$sysmetric and dba_scheduler_jobs still answer', () => {
    const run = lab();
    for (const view of ['v$sysmetric', 'dba_scheduler_jobs']) expect(run(`SELECT COUNT(*) FROM ${view};`)).toMatch(/^\s*\d+\s*$/);
  });

  it('DESC writes an object type and an NCLOB without a length', () => {
    const run = lab();
    run('CREATE TYPE adresse AS OBJECT (rue VARCHAR2(30));');
    run('/');
    run('CREATE TABLE lieu (a adresse, n NCLOB);');
    const lines = run('DESC lieu').split('\n').map(line => line.trim().split(/\s+/).join(' '));
    expect(lines).toContain('A ADRESSE');
    expect(lines).toContain('N NCLOB');
  });
});

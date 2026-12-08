/**
 * Schema privileges (GRANT <system privilege> ON SCHEMA <schema> TO <grantee>) are enforced, not only listed.
 * Reference: Oracle Database Free 23.26.4 (PDB FREEPDB1), same statements typed in SQL*Plus:
 * a grantee of SELECT ANY TABLE ON SCHEMA zzo reads zzo.t1, gets ORA-00942 on another schema's table, cannot insert
 * (ORA-41900 in 23ai) and gets ORA-00942 again after the REVOKE.
 * Before the change the statement did not parse ("Expected keyword 'TO'"): 1 of the 5 cases falls, the positive read by the grantee.
 * The other four pass either way: the owner reading its own table (witness), and three refusals (another schema, a write, a read after
 * the revoke), which are what a user without the privilege gets. The dictionary side (DBA_SCHEMA_PRIVS, ORA-25705, ORA-25709,
 * ORA-00990) is pinned by probe-oracle-security-vs-real-oracle. The SYS-schema block below was added with the ANY-privilege rule (the reference
 * answers ORA-00942 for SELECT ANY TABLE on a SYS table, SELECT ANY DICTIONARY reads it): its first two cases fall before the fix, the third is the witness.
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

const sysdba = (name: string) => {
  const shell = SqlPlusSubShell.create(new LinuxServer('linux-server', name, 100, 100), ['/', 'as', 'sysdba']).subShell;
  shell.processLine('SET FEEDBACK ON');
  return shell;
};
const run = (sh: ReturnType<typeof sysdba>, sql: string): string => sh.processLine(sql).output.join('\n');

function lab(name: string) {
  const sh = sysdba(name);
  for (const user of ['zzo', 'zzp', 'zzs']) {
    run(sh, `CREATE USER ${user} IDENTIFIED BY "Aa1234";`);
    run(sh, `GRANT CREATE SESSION, CREATE TABLE, UNLIMITED TABLESPACE TO ${user};`);
  }
  run(sh, 'CREATE TABLE zzo.t1 (id NUMBER);');
  run(sh, 'INSERT INTO zzo.t1 VALUES (1);');
  run(sh, 'CREATE TABLE zzp.t1 (id NUMBER);');
  run(sh, 'COMMIT;');
  run(sh, 'GRANT SELECT ANY TABLE ON SCHEMA zzo TO zzs;');
  return sh;
}

describe('schema privileges against a real Oracle', () => {
  it('WITNESS: the owner reads its own table', () => {
    const sh = lab('sp-1');
    run(sh, 'CONNECT zzo/Aa1234');
    const out = run(sh, 'SELECT COUNT(*) FROM zzo.t1;');
    expect(out).not.toMatch(/ORA-/);
    expect(out).toMatch(/1 row selected/);
    sh.dispose();
  });

  it('the grantee reads a table of the schema', () => {
    const sh = lab('sp-2');
    run(sh, 'CONNECT zzs/Aa1234');
    const out = run(sh, 'SELECT COUNT(*) FROM zzo.t1;');
    expect(out).not.toMatch(/ORA-/);
    expect(out).toMatch(/1 row selected/);
    sh.dispose();
  });

  it('the grantee does not read another schema', () => {
    const sh = lab('sp-3');
    run(sh, 'CONNECT zzs/Aa1234');
    expect(run(sh, 'SELECT COUNT(*) FROM zzp.t1;')).toMatch(/ORA-00942/);
    sh.dispose();
  });

  it('the grantee cannot write with a read privilege', () => {
    const sh = lab('sp-4');
    run(sh, 'CONNECT zzs/Aa1234');
    expect(run(sh, 'INSERT INTO zzo.t1 VALUES (2);')).toMatch(/ORA-/);
    sh.dispose();
  });

  it('the revoke closes the access', () => {
    const sh = lab('sp-5');
    run(sh, 'REVOKE SELECT ANY TABLE ON SCHEMA zzo FROM zzs;');
    run(sh, 'CONNECT zzs/Aa1234');
    expect(run(sh, 'SELECT COUNT(*) FROM zzo.t1;')).toMatch(/ORA-00942/);
    sh.dispose();
  });
});

describe('ANY table privileges and the SYS schema against a real Oracle', () => {
  function sysLab(name: string) {
    const sh = sysdba(name);
    run(sh, 'CREATE TABLE sys.zzsy (id NUMBER);');
    run(sh, 'INSERT INTO sys.zzsy VALUES (1);');
    run(sh, 'COMMIT;');
    run(sh, 'CREATE USER zza IDENTIFIED BY "Aa1234";');
    run(sh, 'GRANT CREATE SESSION, SELECT ANY TABLE TO zza;');
    run(sh, 'CREATE USER zzd IDENTIFIED BY "Aa1234";');
    run(sh, 'GRANT CREATE SESSION, SELECT ANY DICTIONARY TO zzd;');
    return sh;
  }

  it('SELECT ANY TABLE does not reach a table owned by SYS (ORA-00942 on the reference)', () => {
    const sh = sysLab('sy-1');
    run(sh, 'CONNECT zza/Aa1234');
    expect(run(sh, 'SELECT COUNT(*) FROM sys.zzsy;')).toContain('ORA-00942');
    sh.dispose();
  });

  it('SELECT ANY DICTIONARY reaches it, for reading only', () => {
    const sh = sysLab('sy-2');
    run(sh, 'CONNECT zzd/Aa1234');
    const read = run(sh, 'SELECT COUNT(*) FROM sys.zzsy;');
    expect(read).not.toMatch(/ORA-/);
    expect(read).toMatch(/1 row selected/);
    expect(run(sh, 'UPDATE sys.zzsy SET id = 2;')).toMatch(/ORA-/);
    sh.dispose();
  });

  it('WITNESS: SELECT ANY TABLE still reaches a table of an ordinary schema', () => {
    const sh = sysLab('sy-3');
    run(sh, 'CREATE USER zzo IDENTIFIED BY "Aa1234";');
    run(sh, 'GRANT CREATE SESSION, CREATE TABLE, UNLIMITED TABLESPACE TO zzo;');
    run(sh, 'CREATE TABLE zzo.t1 (id NUMBER);');
    run(sh, 'CONNECT zza/Aa1234');
    const read = run(sh, 'SELECT COUNT(*) FROM zzo.t1;');
    expect(read).not.toMatch(/ORA-/);
    sh.dispose();
  });
});

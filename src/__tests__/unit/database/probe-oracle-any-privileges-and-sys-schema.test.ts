/**
 * SELECT ANY TABLE does not reach the SYS schema, SELECT ANY DICTIONARY reads it (ORA-00942 on the reference for the first).
 * Three cases: the first two fell before the ANY-privilege rule; the third, a table of an ordinary schema, passes either way (witness).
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

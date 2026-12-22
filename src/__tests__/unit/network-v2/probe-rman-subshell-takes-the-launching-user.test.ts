/**
 * A RMAN sub-shell opened for a named user connects to the target as that user, like the SQL*Plus one, whoever the machine has logged on.
 * Measured in production conditions (root is not OSDBA): the RMAN steps of the tutorial engine, played for oracle on a machine logged on as root, printed `connected to target database`
 * and then ORA-01017: invalid username/password; logon denied at the first SQL statement. The interactive terminal was not affected: it opens RMAN under the identity of its own shell.
 * Discriminated with git stash on src outside the tests: 2 of the 3 cases fall; the refusal of root passes either way (it proves the lab really checks the identity).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { restoreProductionDefaults } from '../../support/productionDefaults';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  restoreProductionDefaults();
  lab = await buildRmanLab();
});

function rmanAs(user: string) {
  return ReactiveRmanSubShell.create(lab.prod, ['target', '/'], { user }).subShell;
}

describe('the user a RMAN sub-shell is launched for', () => {
  it('runs a SQL statement as oracle on a machine logged on as root', () => {
    expect(rmanAs('oracle').processLine('ALTER SYSTEM SWITCH LOGFILE;').output).toContain('Statement processed');
  });

  it('is the OSUSER of its database session', () => {
    const rman = rmanAs('oracle');
    rman.processLine('SHOW RETENTION POLICY;');
    const sqlplus = SqlPlusSubShell.create(lab.prod, ['/', 'as', 'sysdba'], 'oracle').subShell;
    expect(sqlplus.processLine("SELECT osuser FROM v$session WHERE program LIKE 'rman@%';").output.join('\n')).toMatch(/^oracle\s*$/m);
    rman.dispose();
  });

  it('is refused when it is root, who is not in the dba group', () => {
    expect(rmanAs('root').processLine('ALTER SYSTEM SWITCH LOGFILE;').output.join('\n')).toContain('ORA-01017');
  });
});

/*
 * Probe: the refusals RMAN gives when the instance is not in the state a command needs. The simulator wrote RMAN-06403 sentences of its own ("database must be mounted
 * (not open)", "database must be NOMOUNT or MOUNT to restore the control file"...). Measured on the real RMAN 23.26.4 (gvenzl/oracle-free container, official wording kept
 * as printed, ORA-01034 keeps the 19c text the simulator announces):
 *   OPEN      SWITCH DATABASE|DATAFILE n TO COPY      RMAN-03002 failure of switch to copy / RMAN-06572: database is open and datafile 1 is not offline
 *   OPEN      RESTORE CONTROLFILE FROM AUTOBACKUP     RMAN-06496: must use the TO clause when the database is mounted or open (MOUNT too)
 *   OPEN      RESTORE SPFILE FROM AUTOBACKUP          RMAN-06564: must use the TO clause when the instance is started with SPFILE
 *   OPEN      RESTORE DATABASE                        ORA-19870 / ORA-19573 cannot obtain exclusive enqueue for datafile 1
 *   NOMOUNT   BACKUP, RESTORE, RECOVER, SWITCH        ORA-01507: database not mounted
 *   SHUTDOWN  BACKUP, RECOVER                         RMAN-06403: could not obtain a fully authorized session + ORA-01034 + ORA-27101
 *   SHUTDOWN  RESTORE                                 the same, preceded by RMAN-12010: automatic channel allocation initialization failed
 * Not reproduced: the second line of the ORA-19573 stack (ORA-19890, ORA-45909), which the engine never printed.
 *
 * Discriminated with git stash on src: 11 of 13 fall before the fix; the witnesses (SWITCH in MOUNT is not refused by 06572, RESTORE CONTROLFILE in NOMOUNT is not refused by
 * 06496) pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let server: LinuxServer;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'ora-refusals', 100, 100);
  await sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;');
});

const sql = async (...lines: string[]): Promise<string> => String(await server.executeCommand(`sqlplus -S / as sysdba <<'EOF'\n${lines.join('\n')}\nEOF`));
const rman = async (...lines: string[]): Promise<string> => String(await server.executeCommand(`rman target / <<'EOF'\n${lines.join('\n')}\nEOF`));

describe('an open database', () => {
  it('SWITCH DATABASE TO COPY names the first datafile that is not offline', async () => {
    const output = await rman('SWITCH DATABASE TO COPY;');
    expect(output).toContain('RMAN-03002: failure of switch to copy command at');
    expect(output).toContain('RMAN-06572: database is open and datafile 1 is not offline');
  });
  it('SWITCH DATAFILE 3 TO COPY names that datafile', async () => {
    expect(await rman('SWITCH DATAFILE 3 TO COPY;')).toContain('RMAN-06572: database is open and datafile 3 is not offline');
  });
  it('RESTORE CONTROLFILE FROM AUTOBACKUP wants a TO clause', async () => {
    const output = await rman('RESTORE CONTROLFILE FROM AUTOBACKUP;');
    expect(output).toContain('RMAN-03002: failure of restore command at');
    expect(output).toContain('RMAN-06496: must use the TO clause when the database is mounted or open');
  });
  it('RESTORE SPFILE FROM AUTOBACKUP wants a TO clause', async () => {
    expect(await rman('RESTORE SPFILE FROM AUTOBACKUP;')).toContain('RMAN-06564: must use the TO clause when the instance is started with SPFILE');
  });
  it('RESTORE DATABASE cannot take the exclusive enqueue of an online datafile', async () => {
    await rman('BACKUP DATABASE;');
    const output = await rman('RESTORE DATABASE;');
    expect(output).toContain('ORA-19573: cannot obtain exclusive enqueue for datafile 1');
    expect(output.match(/RMAN-03002/g)).toHaveLength(1);
  });
  it('invents no RMAN-06403 sentence of its own', async () => {
    const output = await rman('SWITCH DATABASE TO COPY;', 'RESTORE CONTROLFILE FROM AUTOBACKUP;');
    expect(output).not.toContain('RMAN-06403');
  });
});

describe('a mounted database', () => {
  it('witness: SWITCH is not refused by RMAN-06572', async () => {
    await sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT');
    expect(await rman('SWITCH DATAFILE 1 TO COPY;')).not.toContain('RMAN-06572');
  });
  it('RESTORE CONTROLFILE FROM AUTOBACKUP still wants a TO clause', async () => {
    await sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT');
    expect(await rman('RESTORE CONTROLFILE FROM AUTOBACKUP;')).toContain('RMAN-06496');
  });
});

describe('a started but unmounted instance', () => {
  beforeEach(async () => { await sql('SHUTDOWN IMMEDIATE', 'STARTUP NOMOUNT'); });
  it('RECOVER DATABASE answers ORA-01507', async () => {
    const output = await rman('RECOVER DATABASE;');
    expect(output).toContain('RMAN-03002: failure of recover command at');
    expect(output).toContain('ORA-01507: database not mounted');
  });
  it('SWITCH DATABASE TO COPY answers ORA-01507', async () => {
    expect(await rman('SWITCH DATABASE TO COPY;')).toContain('ORA-01507: database not mounted');
  });
  it('witness: RESTORE CONTROLFILE FROM AUTOBACKUP is not asked for a TO clause', async () => {
    expect(await rman('RESTORE CONTROLFILE FROM AUTOBACKUP;')).not.toContain('RMAN-06496');
  });
});

describe('a stopped instance', () => {
  beforeEach(async () => { await sql('SHUTDOWN IMMEDIATE'); });
  it('RECOVER DATABASE could not obtain a fully authorized session', async () => {
    const output = await rman('RECOVER DATABASE;');
    expect(output).toContain('RMAN-06403: could not obtain a fully authorized session');
    expect(output).toContain('ORA-27101: shared memory realm does not exist');
    expect(output).not.toContain('RMAN-12010');
  });
  it('RESTORE DATABASE puts RMAN-12010 before it', async () => {
    const output = await rman('RESTORE DATABASE;');
    expect(output.indexOf('RMAN-12010: automatic channel allocation initialization failed')).toBeGreaterThan(-1);
    expect(output.indexOf('RMAN-12010')).toBeLessThan(output.indexOf('RMAN-06403'));
  });
});

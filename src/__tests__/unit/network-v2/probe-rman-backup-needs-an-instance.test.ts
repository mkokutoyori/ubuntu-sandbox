/*
 * Probe: BACKUP DATABASE, BACKUP TABLESPACE and BACKUP ARCHIVELOG ran to completion against an instance that was SHUTDOWN (a piece was written and listed) and
 * the tutorial's own compatibility matrix says they are refused there. Measured on the Lumiere lab after SHUTDOWN IMMEDIATE: `rman target / <<EOF BACKUP DATABASE; EOF`
 * answered "connected to target database (not started)", printed a piece handle and recorded a backup set. A backup reads the control file, so it needs the
 * instance mounted. The texts are the ones the real RMAN 23.26.4 printed in a gvenzl/oracle-free container: after SHUTDOWN, `RMAN-06403: could not obtain a fully
 * authorized session` then `ORA-01034` and `ORA-27101` (RESTORE puts `RMAN-12010` first); in NOMOUNT, `ORA-01507: database not mounted` alone. The simulator keeps the
 * 19c wording of ORA-01034. BACKUP SPFILE is left alone: it needs no control file.
 *
 * Discriminated with git stash on src: 5 of 9 fall before the fix; the witnesses (a backup of the mounted ARCHIVELOG database, of the open one, BACKUP SPFILE on a stopped
 * instance, RESTORE DATABASE in MOUNT) pass either way. RESTORE DATABASE in NOMOUNT, which the tutorial's matrix refuses, went through and rewrote the datafiles.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let server: LinuxServer;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'ora-state', 100, 100);
  await sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;');
});

const sql = async (...lines: string[]): Promise<string> => String(await server.executeCommand(`sqlplus -S / as sysdba <<'EOF'\n${lines.join('\n')}\nEOF`));
const rman = async (...lines: string[]): Promise<string> => String(await server.executeCommand(`rman target / <<'EOF'\n${lines.join('\n')}\nEOF`));

describe('a backup needs the control file', () => {
  it('witness: the open ARCHIVELOG database is backed up', async () => {
    expect(await rman('BACKUP DATABASE;')).toContain('piece handle=');
  });
  it('witness: the mounted ARCHIVELOG database is backed up', async () => {
    await sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT');
    expect(await rman('BACKUP DATABASE;')).toContain('piece handle=');
  });
  it('witness: BACKUP SPFILE needs no control file and still runs on a stopped instance', async () => {
    await sql('SHUTDOWN IMMEDIATE');
    expect(await rman('BACKUP SPFILE;')).not.toContain('RMAN-06403');
  });
  it('refuses BACKUP DATABASE on a stopped instance and writes nothing', async () => {
    await sql('SHUTDOWN IMMEDIATE');
    const output = await rman('BACKUP DATABASE;');
    expect(output).toContain('RMAN-06403: could not obtain a fully authorized session');
    expect(output).toContain('ORA-01034: ORACLE not available');
    expect(output).toContain('ORA-27101: shared memory realm does not exist');
    expect(output).not.toContain('piece handle=');
  });
  it('refuses BACKUP TABLESPACE and BACKUP ARCHIVELOG ALL on a stopped instance', async () => {
    await sql('SHUTDOWN IMMEDIATE');
    expect(await rman('BACKUP TABLESPACE USERS;')).toContain('RMAN-06403');
    expect(await rman('BACKUP ARCHIVELOG ALL;')).toContain('RMAN-06403');
  });
  it('refuses BACKUP DATABASE in NOMOUNT', async () => {
    await sql('SHUTDOWN IMMEDIATE', 'STARTUP NOMOUNT');
    const output = await rman('BACKUP DATABASE;');
    expect(output).toContain('ORA-01507: database not mounted');
    expect(output).not.toContain('piece handle=');
  });
  it('witness: RESTORE DATABASE in MOUNT restores from the backup', async () => {
    await rman('BACKUP DATABASE;');
    await sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT');
    expect(await rman('RESTORE DATABASE;')).toContain('restore complete');
  });
  it('refuses RESTORE DATABASE in NOMOUNT, where the control file has not been read', async () => {
    await rman('BACKUP DATABASE;');
    await sql('SHUTDOWN IMMEDIATE', 'STARTUP NOMOUNT');
    const output = await rman('RESTORE DATABASE;');
    expect(output).toContain('ORA-01507: database not mounted');
    expect(output).not.toContain('restore complete');
  });
  it('records no backup set from the refused commands', async () => {
    await sql('SHUTDOWN IMMEDIATE');
    await rman('BACKUP DATABASE;');
    expect(await rman('LIST BACKUP SUMMARY;')).not.toMatch(/\bTAG\d{8}T/);
  });
});

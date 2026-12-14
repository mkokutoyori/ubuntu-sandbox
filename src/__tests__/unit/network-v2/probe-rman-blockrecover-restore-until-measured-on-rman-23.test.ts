/**
 * BLOCKRECOVER ... RESTORE UNTIL measured on RMAN 23.26.4 (throwaway container from the image of `ora`, ARCHIVELOG, a 10 MB tablespace backed up, one block zeroed with dd):
 * - `restore until time 'sysdate-1'` (before the backup) stops with RMAN-03002, RMAN-06026 and RMAN-06023 (no backup or copy of datafile 20 found to restore);
 * - `restore until scn 100`, below the RESETLOGS SCN of the database, stops with RMAN-03002 and RMAN-20208 (UNTIL CHANGE is before RESETLOGS change) before anything is restored;
 * - `restore until time 'sysdate+1'` and `restore until scn <above the backup>` restore the block as without the clause;
 * - on a block that is not corrupt the clause changes nothing (the two media recovery lines).
 * The simulator refused the clause as an unknown verb. `restore until sequence n` is parsed; when no archived log of that sequence is known its bound is not applied (the lab is NOARCHIVELOG, so no case here).
 * Discriminated with git stash on src/terminal: 5 of the 6 cases fall; the witness (the same statement without the clause repairs the file) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { BackupKey, DeviceCatalogRegistry } from '@/terminal/subshells/rman';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

let lab: RmanLab;
let srv: LinuxServer;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); resetAllOracleInstances(); Logger.reset(); BackupKey._reset(); DeviceCatalogRegistry._reset();
  lab = await buildRmanLab();
  srv = lab.prod;
});

const USERS = '/u01/app/oracle/oradata/ORCL/users01.dbf';
const sh = (cmd: string): string => srv.executeShellCommandSync(cmd);
const rman = (...lines: string[]): string => sh(`echo "${lines.join('\n')}" | rman target /`);
const corruptedAfterBackup = (): void => {
  rman('BACKUP DATAFILE 4 TAG T1;', 'EXIT;');
  sh(`echo "plus un datafile" > ${USERS}`);
  rman('VALIDATE DATABASE;', 'EXIT;');
};

describe('BLOCKRECOVER ... RESTORE UNTIL', () => {
  it('finds no backup before the backup was taken', () => {
    corruptedAfterBackup();
    const out = rman("BLOCKRECOVER DATAFILE 4 BLOCK 5 RESTORE UNTIL TIME 'sysdate-1';", 'EXIT;');
    expect(out).toContain('RMAN-06026: some targets not found - aborting restore');
    expect(out).toContain('RMAN-06023: no backup or copy of datafile 4 found to restore');
  });

  it('refuses an SCN before the RESETLOGS change', () => {
    corruptedAfterBackup();
    const out = rman('BLOCKRECOVER DATAFILE 4 BLOCK 5 RESTORE UNTIL SCN 1;', 'EXIT;');
    expect(out).toContain('RMAN-20208: UNTIL CHANGE is before RESETLOGS change');
    expect(out).not.toContain('restoring block');
  });

  it('restores with a time after the backup', () => {
    corruptedAfterBackup();
    const out = rman("BLOCKRECOVER DATAFILE 4 BLOCK 5 RESTORE UNTIL TIME 'sysdate+1';", 'EXIT;');
    expect(out).toContain('restored block(s) from backup piece 1');
    expect(out).toContain('media recovery complete');
  });

  it('restores with an SCN after the backup', () => {
    corruptedAfterBackup();
    const out = rman('BLOCKRECOVER DATAFILE 4 BLOCK 5 RESTORE UNTIL SCN 99999999;', 'EXIT;');
    expect(out).toContain('restored block(s) from backup piece 1');
  });

  it('changes nothing for a block that is not corrupt', () => {
    rman('BACKUP DATAFILE 4 TAG T1;', 'EXIT;');
    const out = rman("BLOCKRECOVER DATAFILE 4 BLOCK 5 RESTORE UNTIL TIME 'sysdate-1';", 'EXIT;');
    expect(out).toContain('media recovery complete');
    expect(out).not.toContain('RMAN-06026');
  });

  it('witness: without the clause the corrupt file is repaired', () => {
    corruptedAfterBackup();
    rman('BLOCKRECOVER DATAFILE 4 BLOCK 5;', 'EXIT;');
    expect(sh(`head -c 60 ${USERS}`)).toContain('ORACLE DATAFILE');
  });
});

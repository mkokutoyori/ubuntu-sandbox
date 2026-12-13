/**
 * BLOCKRECOVER measured on RMAN 23.26.4 (throwaway container from the image of `ora`, one block of USERS zeroed with dd, VALIDATE then BLOCKRECOVER):
 * - a corrupt block restored from a backup set prints `restoring block(s)`, `specifying block(s) to restore from backup set`, `restoring blocks of datafile`, `reading from backup piece <p>`,
 *   `piece handle=<p> tag=<T>`, `restored block(s) from backup piece 1`, `block restore complete`, then `starting media recovery` and `media recovery complete`;
 * - a block that is not corrupt prints only the two media recovery lines (no restore at all, whatever FROM clause is given);
 * - `FROM TAG 'T'` picks the backups of that tag, and with corruption and an unknown tag the run stops with RMAN-03002, RMAN-06026 and RMAN-06023 (no backup or copy of datafile n found to restore);
 * - several `DATAFILE n BLOCK m` groups are one restore; `FROM DATAFILECOPY` restores from the copy (`channel ORA_DISK_1: restoring block(s) from datafile copy <path>`), and with no copy stops like an unknown tag.
 * The simulator refused `FROM TAG` and a second DATAFILE group as an unknown verb, restored a block that was not corrupt and left out the `piece handle` and the media recovery lines.
 * Not modelled: a real multi-piece set is read piece by piece up to the one that holds the block (3 of 4 pieces on the container); the simulator reads the first piece.
 * Discriminated with git stash on src/terminal: 7 of the 8 cases fall; the witness (the repair itself, the datafile gets its backup content back) passes either way.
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
const corrupt = (): void => {
  sh(`echo "plus un datafile" > ${USERS}`);
  rman('VALIDATE DATABASE;', 'EXIT;');
};

describe('BLOCKRECOVER', () => {
  it('prints only the media recovery lines for a block that is not corrupt', () => {
    rman("BACKUP DATAFILE 4 TAG T1;", 'EXIT;');
    const out = rman('BLOCKRECOVER DATAFILE 4 BLOCK 5 FROM TAG T1;', 'EXIT;');
    expect(out).toContain('starting media recovery');
    expect(out).toContain('media recovery complete');
    expect(out).not.toContain('restoring block');
  });

  it('prints the piece handle and the media recovery lines for a corrupt block', () => {
    rman("BACKUP DATAFILE 4 TAG T1;", 'EXIT;');
    corrupt();
    const out = rman('BLOCKRECOVER DATAFILE 4 BLOCK 5;', 'EXIT;');
    const lines = out.split('\n');
    const at = (text: string): number => lines.findIndex(line => line.includes(text));
    expect(lines[at('piece handle=')]).toMatch(/^channel ORA_DISK_1: piece handle=\S+ tag=T1$/);
    expect(at('reading from backup piece')).toBeLessThan(at('piece handle='));
    expect(at('block restore complete')).toBeLessThan(at('starting media recovery'));
    expect(at('starting media recovery')).toBeLessThan(at('media recovery complete'));
  });

  it('takes FROM TAG and stops on an unknown tag', () => {
    rman("BACKUP DATAFILE 4 TAG T1;", 'EXIT;');
    corrupt();
    const unknown = rman("BLOCKRECOVER DATAFILE 4 BLOCK 5 FROM TAG NOSUCH;", 'EXIT;');
    expect(unknown).toContain('RMAN-06026: some targets not found - aborting restore');
    expect(unknown).toContain('RMAN-06023: no backup or copy of datafile 4 found to restore');
    const known = rman("BLOCKRECOVER DATAFILE 4 BLOCK 5 FROM TAG T1;", 'EXIT;');
    expect(known).toContain('restored block(s) from backup piece 1');
  });

  it('restores once for two DATAFILE groups', () => {
    rman("BACKUP DATAFILE 4 TAG T1;", 'EXIT;');
    corrupt();
    const out = rman('BLOCKRECOVER DATAFILE 4 BLOCK 5 DATAFILE 4 BLOCK 6 FROM BACKUPSET;', 'EXIT;');
    expect(out.match(/restoring blocks of datafile 00004/g)?.length).toBe(1);
    expect(out).not.toContain('RMAN-01009');
  });

  it('restores from a datafile copy', () => {
    rman('BACKUP AS COPY DATAFILE 4 TAG C1;', 'EXIT;');
    corrupt();
    const out = rman('BLOCKRECOVER DATAFILE 4 BLOCK 5 FROM DATAFILECOPY;', 'EXIT;');
    expect(out).toMatch(/channel ORA_DISK_1: restoring block\(s\) from datafile copy \S+/);
    expect(out).toContain('media recovery complete');
    expect(lab.sql(srv, 'SELECT file# FROM v$database_block_corruption;')).toMatch(/no rows selected/);
  });

  it('stops without a datafile copy', () => {
    rman('BACKUP DATAFILE 4 TAG T1;', 'EXIT;');
    corrupt();
    const out = rman('BLOCKRECOVER DATAFILE 4 BLOCK 5 FROM DATAFILECOPY;', 'EXIT;');
    expect(out).toContain('RMAN-06023: no backup or copy of datafile 4 found to restore');
  });

  it('prints nothing to restore for a block that is not corrupt, from a copy too', () => {
    rman('BACKUP AS COPY DATAFILE 4 TAG C1;', 'EXIT;');
    const out = rman('BLOCKRECOVER DATAFILE 4 BLOCK 5 FROM DATAFILECOPY;', 'EXIT;');
    expect(out).not.toContain('restoring block');
    expect(out).toContain('media recovery complete');
  });

  it('witness: the repair gives the datafile its backup content back', () => {
    rman("BACKUP DATAFILE 4 TAG T1;", 'EXIT;');
    corrupt();
    rman('BLOCKRECOVER DATAFILE 4 BLOCK 5;', 'EXIT;');
    expect(sh(`head -c 60 ${USERS}`)).toContain('ORACLE DATAFILE');
  });
});

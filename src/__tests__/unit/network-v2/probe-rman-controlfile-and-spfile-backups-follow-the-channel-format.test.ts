/**
 * BACKUP CURRENT CONTROLFILE and BACKUP SPFILE with a configured channel FORMAT. The 19c ALLOCATE CHANNEL / CONFIGURE references make the channel FORMAT the name of every
 * backup piece the channel creates when BACKUP gives none, and the CONFIGURE page describes `BACKUP CURRENT CONTROLFILE FORMAT` as an ordinary piece followed by the
 * autobackup, which alone keeps the CONTROLFILE AUTOBACKUP FORMAT (%F in the recovery area by default). Measured in the RMAN book lab (chapter 9): with
 * `CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/sauvegardes/%d_%T_%U.bkp'`, the control file piece went to the fast recovery area under its OMF name.
 * Discriminated with git stash on src/terminal: 2 of 4 cases fall (the control file piece, the spfile piece). Pass either way: the witness (a datafile backup follows the
 * configured format) and the autobackup piece, which keeps its own %F format in the recovery area.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { BackupKey, DeviceCatalogRegistry } from '@/terminal/subshells/rman';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

let lab: RmanLab;
const FORMAT = "CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/vol/backup/k_%U';";
const rman = (...lines: string[]) => lab.sh(lab.prod, `rman target / <<'EOF'\n${lines.join('\n')}\nEOF`);
const handles = (output: string) => [...output.matchAll(/piece handle=(\S+)/g)].map((match) => match[1]);
const backupPieces = (output: string) => handles(output).filter((handle) => !handle.includes('/autobackup/'));

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset(); BackupKey._reset(); DeviceCatalogRegistry._reset();
  lab = await buildRmanLab();
  lab.sh(lab.prod, 'mkdir -p /vol/backup');
  lab.sh(lab.prod, 'chown oracle:oinstall /vol/backup');
});

describe('control file and spfile backups follow the configured channel format', () => {
  it('WITNESS: a datafile backup follows it', () => {
    const pieces = backupPieces(rman(FORMAT, 'BACKUP DATAFILE 4;'));
    expect(pieces.length).toBe(1);
    expect(pieces[0]).toMatch(/^\/vol\/backup\/k_\w{8}_1_1$/);
  });

  it('BACKUP CURRENT CONTROLFILE writes its piece with the channel format', () => {
    const output = rman(FORMAT, 'CONFIGURE CONTROLFILE AUTOBACKUP OFF;', 'BACKUP CURRENT CONTROLFILE;');
    expect(output).toContain('including current control file in backup set');
    expect(backupPieces(output)).toEqual([expect.stringMatching(/^\/vol\/backup\/k_\w{8}_1_1$/)]);
  });

  it('BACKUP SPFILE writes its piece with the channel format', () => {
    const output = rman(FORMAT, 'CONFIGURE CONTROLFILE AUTOBACKUP OFF;', 'BACKUP SPFILE;');
    expect(output).toContain('including current SPFILE in backup set');
    expect(backupPieces(output)).toEqual([expect.stringMatching(/^\/vol\/backup\/k_\w{8}_1_1$/)]);
  });

  it('the autobackup that follows keeps its own format in the recovery area', () => {
    const output = rman(FORMAT, 'CONFIGURE CONTROLFILE AUTOBACKUP ON;', 'BACKUP CURRENT CONTROLFILE;');
    const autobackups = handles(output).filter((handle) => handle.includes('/autobackup/'));
    expect(autobackups.length).toBe(1);
    expect(autobackups[0]).toContain('/fast_recovery_area/');
  });
});

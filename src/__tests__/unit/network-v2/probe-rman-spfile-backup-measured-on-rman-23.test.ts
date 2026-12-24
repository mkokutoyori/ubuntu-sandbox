/**
 * Measured on RMAN 23.26.4 (Docker container `ora`): a set that holds the SPFILE is listed by LIST BACKUP with the two lines
 * `  SPFILE Included: Modification time: DD-MON-YY` and `  SPFILE db_unique_name: NAME` after its piece, and LIST BACKUP BY FILE ends with
 * `List of SPFILE Backups` / `Modification Time BS Key  S #Pieces #Copies Compressed Tag` (rule `----------------- ------- - ------- ------- ---------- ---`).
 * The catalog kept a BACKUP SPFILE as a FULL set without datafiles, so neither appeared; it now has its own BackupType.
 * Not reproduced: the SPFILE carried by a control file autobackup (the simulator's autobackup holds the control file only).
 * Discriminated with git stash on src: 2 of the 3 cases fall; the third (no SPFILE set among the datafile backups) is the non-regression witness.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
});

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));

describe('a backup of the SPFILE', () => {
  it('is listed with its Modification time and db_unique_name lines', () => {
    rman("BACKUP SPFILE TAG 'SP1';");
    expect(rman('LIST BACKUP;')).toMatch(/Tag: SP1\n {8}Piece Name: \S+\n {2}SPFILE Included: Modification time: \d\d-[A-Z]{3}-\d\d\n {2}SPFILE db_unique_name: \w+/);
  });

  it('has its own section in LIST BACKUP BY FILE', () => {
    rman("BACKUP SPFILE TAG 'SP1';");
    const out = rman('LIST BACKUP BY FILE;');
    expect(out).toContain('List of SPFILE Backups\n======================\n\nModification Time BS Key  S #Pieces #Copies Compressed Tag\n----------------- ------- - ------- ------- ---------- ---\n');
    expect(out).toMatch(/\n\d\d-[A-Z]{3}-\d\d {9}\d+ +A 1 +1 +NO +SP1/);
    expect(out).not.toContain('List of Datafile Backups');
  });

  it('is not listed among the datafile backups of a database backup', () => {
    rman("BACKUP SPFILE TAG 'SP1';", "BACKUP DATAFILE 4 TAG 'DF4';");
    const out = rman('LIST BACKUP BY FILE;');
    expect(out).toContain('List of Datafile Backups');
    expect(out.slice(out.indexOf('List of Datafile Backups'), out.indexOf('List of SPFILE Backups'))).not.toContain('SP1');
  });
});

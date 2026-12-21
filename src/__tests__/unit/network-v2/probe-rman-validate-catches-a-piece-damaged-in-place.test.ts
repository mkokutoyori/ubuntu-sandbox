/**
 * Authority: the 19c Backup and Recovery User's Guide, "Validating Database Files and Backups": "When validating files on disk or tape, RMAN reads all blocks in the backup piece or
 * image copy"; the official page of ORA-19870, "error while restoring backup piece string", "should be followed by other errors indicating the cause of the problem"; and the 19c captures
 * of probe-rman-*-measured-on-rman-23, which print `ORA-19870: error while restoring backup piece <path>`.
 * Measured before the fix, while preparing chapter 13 of the RMAN book: `dd if=/dev/zero of=<piece> bs=1k seek=1 count=1 conv=notrunc` zeroed a kilobyte inside the piece, and
 * VALIDATE BACKUPSET as well as RESTORE ... VALIDATE still answered `validation complete`: the damaged image no longer parsed, and an image that does not parse was taken for an old piece
 * without one. A piece overwritten by text was refused with the older wording `ORA-19870: error reading backup piece`.
 * Not decided here: the line that follows ORA-19870 for a block that fails its check. The simulator keeps `ORA-19501: read error on file "<path>"`; the 19c error page of ORA-19599
 * ("block number string is corrupt in string string") names the case for a backup or a copy, not for a restore, and no capture shows it (TODO.md, [rman-tutorial]).
 * Discriminated with git stash on src/terminal and src/database: 3 of the 4 cases fall. Passes either way: the witness, an intact piece that validates.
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

function backupOfDatafileFour(): { key: number; piece: string } {
  rman('BACKUP DATAFILE 4;');
  const listing = rman('LIST BACKUP OF DATAFILE 4;');
  return { key: Number(listing.match(/^(\d+)\s+Full\s/m)?.[1]), piece: listing.match(/Piece Name: (\S+)/)?.[1] ?? '' };
}

describe('VALIDATE catches a piece damaged in place', () => {
  it('witness: an intact piece validates', () => {
    const { key } = backupOfDatafileFour();
    const out = rman(`VALIDATE BACKUPSET ${key};`);
    expect(out).toMatch(/^channel ORA_DISK_1: validation complete/m);
    expect(out).not.toContain('ORA-19870');
  });

  it('VALIDATE BACKUPSET stops on a kilobyte zeroed inside the piece', () => {
    const { key, piece } = backupOfDatafileFour();
    lab.sh(lab.prod, `dd if=/dev/zero of=${piece} bs=1024 seek=1 count=1 conv=notrunc`);
    const out = rman(`VALIDATE BACKUPSET ${key};`);
    expect(out).toContain(`ORA-19870: error while restoring backup piece ${piece}`);
    expect(out).not.toMatch(/validation complete/);
  });

  it('RESTORE ... VALIDATE stops on the same damaged piece', () => {
    const { piece } = backupOfDatafileFour();
    lab.sh(lab.prod, `dd if=/dev/zero of=${piece} bs=1024 seek=1 count=1 conv=notrunc`);
    const out = rman('RESTORE DATAFILE 4 VALIDATE;');
    expect(out).toContain(`ORA-19870: error while restoring backup piece ${piece}`);
  });

  it('a piece overwritten by text is refused with the 19c wording', () => {
    const { key, piece } = backupOfDatafileFour();
    lab.sh(lab.prod, `echo "not a piece" > ${piece}`);
    expect(rman(`VALIDATE BACKUPSET ${key};`)).toContain(`ORA-19870: error while restoring backup piece ${piece}`);
  });
});

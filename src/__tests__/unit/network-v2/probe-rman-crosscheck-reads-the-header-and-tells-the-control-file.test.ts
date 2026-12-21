/**
 * Authority: the 19c RMAN reference, CROSSCHECK (rcmrf/CROSSCHECK.html): "If a backup is on disk, then CROSSCHECK determines whether the header of the file is valid"; "The CROSSCHECK
 * command checks only objects marked AVAILABLE or EXPIRED"; EXPIRED means the object "is not found"; and "run the CROSSCHECK BACKUP command again to restore those files to AVAILABLE
 * status". V$BACKUP_PIECE.STATUS and V$ARCHIVED_LOG.STATUS read the control file RMAN updates (A, X, D).
 * Measured before the fix, while preparing chapter 13 of the RMAN book on the Refuge lab: after a CROSSCHECK that found the autobackup piece missing, LIST BACKUP SUMMARY showed X and
 * V$BACKUP_PIECE still showed A; the piece put back and crosschecked again was announced AVAILABLE but stayed X in LIST; an archived log put back stayed EXPIRED; and a kilobyte
 * zeroed inside the body of a piece, header intact, made CROSSCHECK mark it EXPIRED, since it ran the full block check of VALIDATE; and a piece marked UNAVAILABLE by CHANGE was checked
 * like the others and announced AVAILABLE or EXPIRED.
 * Discriminated with git stash on src/terminal and src/database: 5 of the 8 cases fall. Pass either way: the witness, an intact piece AVAILABLE in both views; the damaged piece still
 * refused by VALIDATE, which is what tells the damage apart from an absence; and V$BACKUP_PIECE back to A once the piece is put back, vacuously before the fix since the view never left
 * A (the second case is the one that shows it now follows CROSSCHECK).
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

const pieceStatus = (piece: string): string | undefined =>
  lab.sql(lab.prod, `SELECT status FROM v$backup_piece WHERE handle = '${piece}';`).match(/^([AXD])\s*$/m)?.[1];

const listStatus = (key: number): string | undefined =>
  rman('LIST BACKUP SUMMARY;').match(new RegExp(`^${key}\\s+B\\s+\\S+\\s+([AXU])\\s`, 'm'))?.[1];

describe('CROSSCHECK reads the header and tells the control file', () => {
  it('witness: an intact piece is AVAILABLE in CROSSCHECK, LIST and V$BACKUP_PIECE', () => {
    const { key, piece } = backupOfDatafileFour();
    expect(rman('CROSSCHECK BACKUP;')).not.toContain("found to be 'EXPIRED'");
    expect(listStatus(key)).toBe('A');
    expect(pieceStatus(piece)).toBe('A');
  });

  it('a piece moved away is X in V$BACKUP_PIECE as in LIST', () => {
    const { key, piece } = backupOfDatafileFour();
    lab.sh(lab.prod, `mv ${piece} /tmp/rangee.bkp`);
    expect(rman('CROSSCHECK BACKUP;')).toContain(`crosschecked backup piece: found to be 'EXPIRED'\nbackup piece handle=${piece}`);
    expect(listStatus(key)).toBe('X');
    expect(pieceStatus(piece)).toBe('X');
  });

  it('the piece put back is AVAILABLE again in LIST', () => {
    const { key, piece } = backupOfDatafileFour();
    lab.sh(lab.prod, `mv ${piece} /tmp/rangee.bkp`);
    rman('CROSSCHECK BACKUP;');
    lab.sh(lab.prod, `mv /tmp/rangee.bkp ${piece}`);
    expect(rman('CROSSCHECK BACKUP;')).toContain(`crosschecked backup piece: found to be 'AVAILABLE'\nbackup piece handle=${piece}`);
    expect(listStatus(key)).toBe('A');
  });

  it('the piece put back is A again in V$BACKUP_PIECE', () => {
    const { piece } = backupOfDatafileFour();
    lab.sh(lab.prod, `mv ${piece} /tmp/rangee.bkp`);
    rman('CROSSCHECK BACKUP;');
    lab.sh(lab.prod, `mv /tmp/rangee.bkp ${piece}`);
    rman('CROSSCHECK BACKUP;');
    expect(pieceStatus(piece)).toBe('A');
  });

  it('a kilobyte zeroed inside the body leaves the header valid: CROSSCHECK keeps the piece AVAILABLE', () => {
    const { key, piece } = backupOfDatafileFour();
    lab.sh(lab.prod, `dd if=/dev/zero of=${piece} bs=1024 seek=1 count=1 conv=notrunc`);
    expect(rman('CROSSCHECK BACKUP;')).toContain(`crosschecked backup piece: found to be 'AVAILABLE'\nbackup piece handle=${piece}`);
    expect(listStatus(key)).toBe('A');
  });

  it('the same damaged piece is still refused by VALIDATE', () => {
    const { key, piece } = backupOfDatafileFour();
    lab.sh(lab.prod, `dd if=/dev/zero of=${piece} bs=1024 seek=1 count=1 conv=notrunc`);
    expect(rman(`VALIDATE BACKUPSET ${key};`)).toContain(`ORA-19870: error while restoring backup piece ${piece}`);
  });

  it('a piece marked UNAVAILABLE is not crosschecked', () => {
    const { key, piece } = backupOfDatafileFour();
    rman(`CHANGE BACKUPSET ${key} UNAVAILABLE;`);
    lab.sh(lab.prod, `mv ${piece} /tmp/rangee.bkp`);
    expect(rman('CROSSCHECK BACKUP;')).not.toContain(`backup piece handle=${piece}`);
    expect(listStatus(key)).toBe('U');
  });

  it('an archived log put back is no longer EXPIRED', () => {
    for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;', 'ALTER SYSTEM SWITCH LOGFILE;']) lab.sql(lab.prod, statement);
    const name = lab.sql(lab.prod, 'SELECT name FROM v$archived_log WHERE sequence# = (SELECT MAX(sequence#) FROM v$archived_log);').match(/^(\/\S+)\s*$/m)?.[1] ?? '';
    lab.sh(lab.prod, `mv ${name} /tmp/journal.arc`);
    expect(rman('CROSSCHECK ARCHIVELOG ALL;')).toContain('validation failed for archived log');
    lab.sh(lab.prod, `mv /tmp/journal.arc ${name}`);
    expect(rman('CROSSCHECK ARCHIVELOG ALL;')).not.toContain('validation failed for archived log');
    expect(rman('LIST EXPIRED ARCHIVELOG ALL;')).not.toContain(name);
  });
});

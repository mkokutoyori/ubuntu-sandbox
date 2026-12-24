/**
 * Measured on RMAN 23.26.4 (Docker container `ora`, ARCHIVELOG, sequences 13 to 15): a log whose file was moved away is still listed with status `A` by LIST ARCHIVELOG ALL until
 * CROSSCHECK ARCHIVELOG ALL runs (`validation failed for archived log` + `archived log file name=... RECID=n STAMP=n`, `Crosschecked 3 objects`); it is then listed with `X`.
 * LIST EXPIRED ARCHIVELOG ALL lists only the `X` logs (none: `specification does not match any archived log in the repository`). DELETE NOPROMPT ARCHIVELOG on a log whose file
 * is missing and not crosschecked deletes nothing and prints RMAN-06207/06208 (`warning: 1 objects could not be deleted for DISK channel(s) due to mismatched status`), RMAN-06210 to RMAN-06213
 * and `RMAN-06214: Archivelog      <path>`. DELETE NOPROMPT EXPIRED ARCHIVELOG ALL prints `deleted archived log`, `archived log file name=... RECID=n STAMP=n` and
 * `Deleted 1 EXPIRED objects` without listing first, and the log leaves the repository; with nothing expired it prints the specification message after the channel lines.
 * Discriminated with git stash on src/terminal: all 5 cases fall (LIST ARCHIVELOG hid a log whose file moved, with no `X` status; LIST/DELETE EXPIRED ARCHIVELOG were unknown commands; DELETE ARCHIVELOG ignored a missing file);
 * the assertions on sequences 1 and 3 are witnesses that the untouched logs stay `A`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
let movedPath: string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  for (let index = 0; index < 3; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
  const listing = lab.rman(lab.prod, 'CONNECT TARGET /;\nLIST ARCHIVELOG SEQUENCE 2;');
  movedPath = /Name: (\S+)/.exec(listing)?.[1] ?? '';
});

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));
const statusOf = (output: string, sequence: number): string | undefined => new RegExp(`^\\d+ +1 +${sequence} +(\\w) `, 'm').exec(output)?.[1];
const moveAway = (): void => { lab.sh(lab.prod, `mv ${movedPath} /tmp/moved.arc`); };

describe('expired archived logs', () => {
  it('lists a log whose file moved as available until a crosscheck marks it expired', () => {
    expect(movedPath).not.toBe('');
    moveAway();
    expect(statusOf(rman('LIST ARCHIVELOG ALL;'), 2)).toBe('A');
    const crosscheck = rman('CROSSCHECK ARCHIVELOG ALL;');
    expect(crosscheck).toContain(`validation failed for archived log\narchived log file name=${movedPath}`);
    expect(crosscheck).toContain('Crosschecked 3 objects');
    expect(statusOf(rman('LIST ARCHIVELOG ALL;'), 2)).toBe('X');
    expect(statusOf(rman('LIST ARCHIVELOG ALL;'), 1)).toBe('A');
  });

  it('LIST EXPIRED ARCHIVELOG ALL lists only the expired ones', () => {
    expect(rman('LIST EXPIRED ARCHIVELOG ALL;')).toContain('specification does not match any archived log in the repository');
    moveAway();
    rman('CROSSCHECK ARCHIVELOG ALL;');
    const output = rman('LIST EXPIRED ARCHIVELOG ALL;');
    expect(statusOf(output, 2)).toBe('X');
    expect(statusOf(output, 1)).toBeUndefined();
    expect(statusOf(output, 3)).toBeUndefined();
  });

  it('DELETE ARCHIVELOG on a missing, not crosschecked, file deletes nothing and lists it as mismatched', () => {
    moveAway();
    const output = rman('DELETE NOPROMPT ARCHIVELOG SEQUENCE 2;');
    expect(output).toContain('RMAN-06207: warning: 1 objects could not be deleted for DISK channel(s) due\nRMAN-06208:          to mismatched status.  Use CROSSCHECK command to fix status\nRMAN-06210: List of Mismatched objects\nRMAN-06211: ==========================\nRMAN-06212:   Object Type   Filename/Handle\nRMAN-06213: --------------- ---------------------------------------------------\n');
    expect(output).toContain(`RMAN-06214: Archivelog      ${movedPath}`);
    expect(output).not.toContain('deleted archived log');
    expect(statusOf(rman('LIST ARCHIVELOG ALL;'), 2)).toBe('A');
  });

  it('DELETE EXPIRED ARCHIVELOG removes the expired record without listing first', () => {
    moveAway();
    rman('CROSSCHECK ARCHIVELOG ALL;');
    const output = rman('DELETE NOPROMPT EXPIRED ARCHIVELOG ALL;');
    expect(output).toMatch(/channel ORA_DISK_1: SID=\d+ device type=DISK\ndeleted archived log\narchived log file name=\S+ RECID=\d+ STAMP=\d+\nDeleted 1 EXPIRED objects\n/);
    expect(output).not.toContain('List of Archived Log Copies');
    const after = rman('LIST ARCHIVELOG ALL;');
    expect(statusOf(after, 2)).toBeUndefined();
    expect(statusOf(after, 1)).toBe('A');
  });

  it('DELETE EXPIRED ARCHIVELOG with nothing expired says so', () => {
    expect(rman('DELETE NOPROMPT EXPIRED ARCHIVELOG ALL;')).toMatch(/device type=DISK\nspecification does not match any archived log in the repository[\s\S]*Recovery Manager complete\.\s*$/);
  });
});

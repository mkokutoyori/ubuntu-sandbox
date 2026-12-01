/**
 * Measured on RMAN 23.26.4 (Docker container `ora`), compared with the simulator:
 * - a LIST whose specification matches nothing prints its message straight after the repository notice (the simulator put a blank line between them);
 * - LIST COPY OF DATAFILE n | TABLESPACE t | DATABASE | CONTROLFILE | ARCHIVELOG ALL answers only about that kind of copy (the simulator printed the three messages), lists real datafile copies in the
 *   `Key File S Completion Time Ckp SCN Ckp Time Sparse` table with `Name:` and `Tag:` lines, and ends an unknown datafile in RMAN-03002 + 20201/06010;
 * - LIST BACKUP TAG t and LIST BACKUPSET n[, n] exist (they were unknown commands); an unknown set number ends in RMAN-03002 + RMAN-20215 + RMAN-06159;
 * - CHANGE BACKUPSET n UNAVAILABLE | AVAILABLE prints `changed backup piece unavailable`, the piece handle with RECID and STAMP and `Changed 1 objects to UNAVAILABLE status` (AVAILABLE allocates a channel
 *   first), and an unknown set ends in RMAN-03002 `failure of unavailable command` + 20215 + 06159 (the simulator answered RMAN-06024); CHANGE BACKUP TAG nosuch DELETE says the specification matches nothing;
 * - DELETE EXPIRED BACKUP prints no `using channel` line.
 * Not reproduced: the `Container ID: n, PDB Name:` line of a datafile copy (a container database), the SPFILE lines of a set, LIST EXPIRED COPY.
 * Discriminated with git stash on src: all 16 cases fall (no witness: the lab itself is witnessed by the backups the cases make and by probe-rman-switch-delete-crosscheck-measured-on-rman-23).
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
const NOTICE = 'using target database control file instead of recovery catalog';
const setKeyOf = (tag: string): string => /^(\d+)\s+B\s+\S+\s+A\s+DISK.*\s(\S+)\s*$/m.exec(rman('LIST BACKUP SUMMARY;').split('\n').filter(line => line.endsWith(tag)).join('\n'))?.[1] ?? '';

describe('message-only answers come straight after the notice', () => {
  it.each(['LIST EXPIRED BACKUP;', 'LIST ARCHIVELOG ALL;', 'LIST BACKUP TAG nosuch;', 'LIST BACKUP OF DATAFILE 4;'])('%s', command => {
    const out = rman(command);
    expect(out).toContain(`${NOTICE}\nspecification does not match any`);
  });
});

describe('LIST COPY', () => {
  it('OF DATAFILE n says only that no datafile copy matches', () => {
    const out = rman('LIST COPY OF DATAFILE 4;');
    expect(out).toContain(`${NOTICE}\nspecification does not match any datafile copy in the repository`);
    expect(out).not.toContain('control file copy');
  });

  it('OF CONTROLFILE says only that no control file copy matches', () => {
    const out = rman('LIST COPY OF CONTROLFILE;');
    expect(out).toContain('specification does not match any control file copy in the repository');
    expect(out).not.toContain('datafile copy');
  });

  it('OF DATAFILE 999 ends in the lookup stack', () => {
    expect(rman('LIST COPY OF DATAFILE 999;')).toMatch(/RMAN-03002: failure of list command at .*\nRMAN-20201: datafile not found in the recovery catalog\nRMAN-06010: error while looking up datafile: 999/);
  });

  it('lists a datafile copy in the measured table with its name and tag', () => {
    rman("BACKUP AS COPY DATAFILE 4 TAG 'CPY';");
    const out = rman('LIST COPY OF DATABASE;');
    expect(out).toContain('List of Datafile Copies\n=======================\n\nKey     File S Completion Time Ckp SCN    Ckp Time        Sparse\n------- ---- - --------------- ---------- --------------- ------\n');
    expect(out).toMatch(/\n\d+ +4 +A +\d\d-[A-Z]{3}-\d\d +\d+ +\d\d-[A-Z]{3}-\d\d +NO +\n {8}Name: \S+\n {8}Tag: CPY/);
  });
});

describe('LIST BACKUP TAG and LIST BACKUPSET', () => {
  it('LIST BACKUP TAG lists only the sets of that tag', () => {
    rman("BACKUP DATAFILE 4 TAG 'ONE';", "BACKUP DATAFILE 3 TAG 'TWO';");
    const out = rman('LIST BACKUP TAG two;');
    expect(out).toContain('Tag: TWO');
    expect(out).not.toContain('Tag: ONE');
  });

  it('LIST BACKUPSET n lists that set', () => {
    rman("BACKUP DATAFILE 4 TAG 'ONE';");
    const key = setKeyOf('ONE');
    expect(key).not.toBe('');
    expect(rman(`LIST BACKUPSET ${key};`)).toContain('Tag: ONE');
  });

  it('LIST BACKUPSET 999 ends in the backup set lookup stack', () => {
    expect(rman('LIST BACKUPSET 999;')).toMatch(/RMAN-03002: failure of list command at .*\nRMAN-20215: backup set not found\nRMAN-06159: error while looking up backup set/);
  });
});

describe('CHANGE and DELETE EXPIRED', () => {
  it('CHANGE BACKUPSET n UNAVAILABLE prints the piece, its RECID and STAMP and the count', () => {
    rman("BACKUP DATAFILE 4 TAG 'ONE';");
    const out = rman(`CHANGE BACKUPSET ${setKeyOf('ONE')} UNAVAILABLE;`);
    expect(out).toMatch(/changed backup piece unavailable\nbackup piece handle=\S+ RECID=\d+ STAMP=\d+\nChanged 1 objects to UNAVAILABLE status/);
  });

  it('CHANGE ... AVAILABLE puts the set back, with a channel first', () => {
    rman("BACKUP DATAFILE 4 TAG 'ONE';");
    const key = setKeyOf('ONE');
    rman(`CHANGE BACKUPSET ${key} UNAVAILABLE;`);
    const out = rman(`CHANGE BACKUPSET ${key} AVAILABLE;`);
    expect(out).toContain('allocated channel: ORA_DISK_1');
    expect(out).toContain('Changed 1 objects to AVAILABLE status');
  });

  it('CHANGE BACKUPSET 999 UNAVAILABLE ends in the backup set lookup stack', () => {
    expect(rman('CHANGE BACKUPSET 999 UNAVAILABLE;')).toMatch(/RMAN-03002: failure of unavailable command at .*\nRMAN-20215: backup set not found\nRMAN-06159: error while looking up backup set/);
  });

  it('CHANGE BACKUP TAG nosuch DELETE says the specification matches nothing', () => {
    expect(rman("CHANGE BACKUP TAG 'nosuch' DELETE;")).toContain('specification does not match any backup in the repository');
  });

  it('DELETE EXPIRED BACKUP prints no using channel line', () => {
    const out = rman('DELETE EXPIRED BACKUP;');
    expect(out).toContain('specification does not match any backup in the repository');
    expect(out).not.toContain('using channel');
  });
});

/**
 * Measured on RMAN 23.26.4 (Docker container `ora`, gvenzl/oracle-free:full), one command per cmdfile, then compared with the simulator:
 * SWITCH DATAFILE 999 / TABLESPACE nosuch TO COPY and CROSSCHECK BACKUP OF DATAFILE 999 / TABLESPACE nosuch end in RMAN-03002 + RMAN-20201/06010 or 20202/06019 (the SWITCH ones were a RMAN-01009 parse error);
 * DELETE BACKUPSET 999 ends in RMAN-20215 + RMAN-06159 (it printed "specification does not match any backup"); CROSSCHECK and DELETE print neither "Starting ... at" nor "Finished ... at", and a
 * DELETE of a set prints no "RMAN retention policy" lines (only DELETE OBSOLETE does); the repository notice precedes the stack of a failed LIST or SWITCH (it was missing);
 * LIST BACKUP BY FILE rules the TY column with one dash and the Tag column with three (`-  --`, `---`), as LIST BACKUP SUMMARY does for Tag.
 * CROSSCHECK BACKUP OF DATAFILE n | TABLESPACE t was refused as an unknown command; it now checks only the sets that hold those files.
 * Not reproduced, measured: the real SPFILE section of LIST BACKUP BY FILE (the catalog keeps no SPFILE set type), LIST FAILURE (a parse error on 23.26 where Data Recovery Advisor is gone, while the simulator announces 19c and keeps it), the CROSSCHECK of backup copies.
 * Discriminated with git stash on src: 10 of the 11 cases fall; the one that passes either way is the TEMOIN, CROSSCHECK BACKUP still lists the pieces.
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

describe('unknown targets of SWITCH and CROSSCHECK', () => {
  it('SWITCH DATAFILE 999 TO COPY fails in the lookup, after the repository notice', () => {
    const out = rman('SWITCH DATAFILE 999 TO COPY;');
    expect(out).toContain(`${NOTICE}\nRMAN-00571`);
    expect(out).toMatch(/RMAN-03002: failure of switch to copy command at .*\nRMAN-20201: datafile not found in the recovery catalog\nRMAN-06010: error while looking up datafile: 999/);
  });

  it('SWITCH TABLESPACE nosuch TO COPY fails in the lookup', () => {
    expect(rman('SWITCH TABLESPACE nosuch TO COPY;')).toMatch(/RMAN-20202: Tablespace not found in the recovery catalog\nRMAN-06019: could not translate tablespace name "NOSUCH"/);
  });

  it('CROSSCHECK BACKUP OF DATAFILE 999 allocates its channel then fails in the lookup', () => {
    const out = rman('CROSSCHECK BACKUP OF DATAFILE 999;');
    expect(out).toContain('allocated channel: ORA_DISK_1');
    expect(out).toMatch(/RMAN-03002: failure of crosscheck command at .*\nRMAN-20201: datafile not found in the recovery catalog\nRMAN-06010: error while looking up datafile: 999/);
  });

  it('CROSSCHECK BACKUP OF TABLESPACE nosuch fails in the lookup', () => {
    expect(rman('CROSSCHECK BACKUP OF TABLESPACE nosuch;')).toContain('RMAN-06019: could not translate tablespace name "NOSUCH"');
  });

  it('LIST BACKUP OF DATAFILE 999 prints the notice before its stack', () => {
    expect(rman('LIST BACKUP OF DATAFILE 999;')).toContain(`${NOTICE}\nRMAN-00571`);
  });
});

describe('CROSSCHECK and DELETE banners', () => {
  const backup = ["BACKUP DATAFILE 4 TAG 'ONE';", "BACKUP DATAFILE 3 TAG 'TWO';"];

  it('CROSSCHECK BACKUP prints no Starting or Finished line', () => {
    const out = rman(...backup, 'CROSSCHECK BACKUP;');
    const after = out.slice(out.indexOf('crosschecked backup piece'));
    expect(after).not.toMatch(/Starting crosscheck|Finished crosscheck/);
    expect(after).toMatch(/Crosschecked \d+ objects/);
  });

  it('TEMOIN — CROSSCHECK BACKUP still lists the pieces', () => {
    expect(rman(...backup, 'CROSSCHECK BACKUP;')).toContain("crosschecked backup piece: found to be 'AVAILABLE'");
  });

  it('CROSSCHECK BACKUP OF DATAFILE 4 checks only the sets that hold datafile 4', () => {
    const out = rman(...backup, 'CROSSCHECK BACKUP OF DATAFILE 4;');
    expect(out).toContain('Crosschecked 1 objects');
  });

  it('DELETE BACKUPSET 999 fails with the backup set lookup stack', () => {
    const out = rman('DELETE BACKUPSET 999;');
    expect(out).toMatch(/RMAN-03002: failure of delete command at .*\nRMAN-20215: backup set not found\nRMAN-06159: error while looking up backup set/);
    expect(out).not.toContain('Starting delete');
  });

  it('DELETE of a known set deletes it, without banners or retention lines', () => {
    rman(...backup);
    const key = /^(\d+)\s+B\s+F\s+A\s+DISK.*\sONE\s*$/m.exec(rman('LIST BACKUP SUMMARY;'))?.[1] ?? '';
    expect(key).not.toBe('');
    const out = rman(`DELETE NOPROMPT BACKUPSET ${key};`);
    expect(out).toContain('deleted backup piece');
    expect(out).toContain('Deleted 1 objects');
    expect(out.slice(out.indexOf('deleted backup piece'))).not.toMatch(/Starting delete|Finished delete/);
    expect(out).not.toContain('RMAN retention policy will be applied');
  });
});

describe('LIST BACKUP BY FILE rules', () => {
  it('rules TY with one dash and Tag with three', () => {
    rman("BACKUP DATAFILE 4 TAG 'ONE';");
    const out = rman('LIST BACKUP BY FILE;');
    expect(out).toContain('---- ------- -  -- - ---------- --------- ------- ------- ---------- ---\n');
  });
});

/**
 * CONFIGURE DEVICE TYPE SBT measured on RMAN 23.26.4 (container ora, 13 forms, cleared in the same batch): `configure device type sbt parallelism 2` prints only the new line
 * `CONFIGURE DEVICE TYPE 'SBT_TAPE' PARALLELISM 2 BACKUP TYPE TO BACKUPSET;` (no old line, the disk line is a default); once it is stored SHOW DEVICE TYPE lists it before the disk line, preceded by
 * RMAN-06908/06909 the first time parallelism above 1 is shown, SHOW ALL adds the `FOR DEVICE TYPE SBT_TAPE` default lines of the autobackup format and of the datafile and archivelog copies, and
 * `backup type to compressed backupset` prints old and new lines with the type first; `configure device type sbt clear` resets it and SHOW DEVICE TYPE then still lists
 * `CONFIGURE DEVICE TYPE SBT_TAPE PARALLELISM 1 BACKUP TYPE TO BACKUPSET; # default` (unquoted) while SHOW ALL no longer does. The simulator stored the tape line on the disk line.
 * Discriminated with git stash on src/terminal: 4 of the 5 cases fall; the witness (the disk line is untouched by a tape configuration) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  const lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

const disk = 'CONFIGURE DEVICE TYPE DISK PARALLELISM 1 BACKUP TYPE TO BACKUPSET; # default';

describe('the SBT_TAPE device configuration', () => {
  it('prints only the new line', () => {
    const out = run('CONFIGURE DEVICE TYPE SBT PARALLELISM 2;');
    expect(out).toContain("new RMAN configuration parameters:\nCONFIGURE DEVICE TYPE 'SBT_TAPE' PARALLELISM 2 BACKUP TYPE TO BACKUPSET;\nnew RMAN configuration parameters are successfully stored");
    expect(out).not.toContain('old RMAN configuration parameters');
  });

  it('SHOW DEVICE TYPE lists the tape line first, with the parallelism warning once', () => {
    run('CONFIGURE DEVICE TYPE SBT PARALLELISM 2;');
    const first = run('SHOW DEVICE TYPE;');
    expect(first).toContain(`CONFIGURE DEVICE TYPE 'SBT_TAPE' PARALLELISM 2 BACKUP TYPE TO BACKUPSET;\nRMAN-06908: warning: operation will not run in parallel on the allocated channels\nRMAN-06909: warning: parallelism require Enterprise Edition\n${disk}`);
    expect(run('SHOW DEVICE TYPE;')).not.toContain('RMAN-06908');
  });

  it('SHOW ALL adds the SBT_TAPE default lines before the disk ones', () => {
    run('CONFIGURE DEVICE TYPE SBT PARALLELISM 2;');
    const out = run('SHOW ALL;');
    expect(out).toContain("CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE SBT_TAPE TO '%F'; # default\nCONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '%F'; # default");
    expect(out).toContain('CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE SBT_TAPE TO 1; # default\nCONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE DISK TO 1; # default');
    expect(out).toContain('CONFIGURE ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE SBT_TAPE TO 1; # default\nCONFIGURE ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE DISK TO 1; # default');
  });

  it('a backup type prints old and new lines; CLEAR leaves the default line in SHOW DEVICE TYPE only', () => {
    run('CONFIGURE DEVICE TYPE SBT PARALLELISM 2;');
    expect(run('CONFIGURE DEVICE TYPE SBT BACKUP TYPE TO COMPRESSED BACKUPSET;')).toContain("old RMAN configuration parameters:\nCONFIGURE DEVICE TYPE 'SBT_TAPE' PARALLELISM 2 BACKUP TYPE TO BACKUPSET;\nnew RMAN configuration parameters:\nCONFIGURE DEVICE TYPE 'SBT_TAPE' BACKUP TYPE TO COMPRESSED BACKUPSET PARALLELISM 2;");
    expect(run('CONFIGURE DEVICE TYPE SBT CLEAR;')).toContain('RMAN configuration parameters are successfully reset to default value');
    expect(run('SHOW DEVICE TYPE;')).toContain('CONFIGURE DEVICE TYPE SBT_TAPE PARALLELISM 1 BACKUP TYPE TO BACKUPSET; # default');
    expect(run('SHOW ALL;')).not.toContain('SBT_TAPE');
  });

  it('WITNESS: the disk line is untouched', () => {
    run('CONFIGURE DEVICE TYPE SBT PARALLELISM 2;');
    expect(run('SHOW DEVICE TYPE;')).toContain(disk);
  });
});

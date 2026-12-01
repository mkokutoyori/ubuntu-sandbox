/**
 * Measured on RMAN 23.26.4 (docker exec ora, rman target / < script): a datafile number or a tablespace name the database does not hold is refused by BACKUP,
 * BACKUP AS COPY, BACKUP VALIDATE, RESTORE, RECOVER, VALIDATE and LIST BACKUP OF with the same stack after the banner lines: RMAN-03002 `failure of <verb> command at ...`,
 * then RMAN-20201 `datafile not found in the recovery catalog` and RMAN-06010 `error while looking up datafile: 999`, or RMAN-20202 `Tablespace not found in the
 * recovery catalog` and RMAN-06019 `could not translate tablespace name "NOSUCHTS"` (the first unknown one of a list decides). The simulator answered a successful
 * empty backup set for BACKUP DATAFILE 999 and BACKUP TABLESPACE nosuchts, "recovering datafile 999" for RECOVER, RMAN-06023 for VALIDATE and a silent "specification
 * does not match" for LIST, and printed only RMAN-06010/06019 for RESTORE.
 * Discriminated with `git stash push -- src/terminal`: 9 of the 10 cases fall. WITNESS that passes either way: BACKUP DATAFILE 1 backs the file up.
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
const DATAFILE = /RMAN-03002: failure of (\w+) command at \d\d\/\d\d\/\d{4} \d\d:\d\d:\d\d\nRMAN-20201: datafile not found in the recovery catalog\nRMAN-06010: error while looking up datafile: 999/;
const TABLESPACE = /RMAN-03002: failure of (\w+) command at \d\d\/\d\d\/\d{4} \d\d:\d\d:\d\d\nRMAN-20202: Tablespace not found in the recovery catalog\nRMAN-06019: could not translate tablespace name "NOSUCHTS"/;

describe('unknown datafile or tablespace measured on RMAN 23.26', () => {
  it.each([
    ['BACKUP DATAFILE 999;', 'backup'],
    ['BACKUP DATAFILE 1,999;', 'backup'],
    ['BACKUP AS COPY DATAFILE 999;', 'backup'],
    ['BACKUP VALIDATE DATAFILE 999;', 'backup'],
    ['RESTORE DATAFILE 999;', 'restore'],
    ['RECOVER DATAFILE 999;', 'recover'],
    ['VALIDATE DATAFILE 999;', 'validate'],
    ['LIST BACKUP OF DATAFILE 999;', 'list'],
  ])('%s fails with the datafile stack', (command, verb) => {
    const match = DATAFILE.exec(rman(command));
    expect(match?.[1]).toBe(verb);
  });

  it('BACKUP TABLESPACE with an unknown name in the list fails with the tablespace stack', () => {
    expect(TABLESPACE.exec(rman('BACKUP TABLESPACE users, nosuchts;'))?.[1]).toBe('backup');
    expect(TABLESPACE.exec(rman('RESTORE TABLESPACE nosuchts;'))?.[1]).toBe('restore');
  });

  it('witness: a datafile the database holds is still backed up', () => {
    const out = rman('BACKUP DATAFILE 1;');
    expect(out).toContain('input datafile file number=00001');
    expect(out).not.toContain('RMAN-20201');
  });
});

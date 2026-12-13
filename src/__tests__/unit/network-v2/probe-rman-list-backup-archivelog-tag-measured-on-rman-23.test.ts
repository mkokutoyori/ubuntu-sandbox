/**
 * LIST BACKUP OF ARCHIVELOG <range> TAG 't' measured on RMAN 23.26.4 (container ora_scratch, ARCHIVELOG, logs 2 and 3 backed up under tags T2 and T3, 5 forms): the tag keeps the sets of that tag
 * whose logs meet the range (`sequence 3 tag 'T3'` lists one set, `from sequence 2 tag 'T2'` the set of T2 only, `all tag 'T3'` the set of T3), and a range that no set of the tag meets, or an
 * unknown tag, prints `specification does not match any backup in the repository`. The simulator answered `unknown command` as soon as a range was followed by TAG (only ARCHIVELOG ALL accepted it).
 * Discriminated with git stash on src/terminal: 4 of the 5 cases fall (`unknown command`); the ARCHIVELOG ALL form passes either way (witness).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));
const NONE = 'specification does not match any backup in the repository';

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  for (let index = 0; index < 3; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
  rman("BACKUP ARCHIVELOG SEQUENCE 2 THREAD 1 TAG T2;", "BACKUP ARCHIVELOG SEQUENCE 3 THREAD 1 TAG T3;");
});

describe('LIST BACKUP OF ARCHIVELOG range TAG', () => {
  it('lists the set of the tag that meets the sequence', () => {
    const out = rman("LIST BACKUP OF ARCHIVELOG SEQUENCE 3 TAG 'T3';");
    expect(out).toContain('Tag: T3');
    expect(out).not.toContain('Tag: T2');
    expect(out).toMatch(/\n *1 +3 +\d+ +\d\d-[A-Z]{3}-\d\d +\d+/);
  });

  it('keeps the set of the tag when the range is open', () => {
    const out = rman("LIST BACKUP OF ARCHIVELOG FROM SEQUENCE 2 TAG 'T2';");
    expect(out).toContain('Tag: T2');
    expect(out).not.toContain('Tag: T3');
  });

  it('says so when the tag has no set in the range', () => {
    expect(rman("LIST BACKUP OF ARCHIVELOG SEQUENCE 3 TAG 'T2';")).toContain(NONE);
  });

  it('says so for an unknown tag', () => {
    expect(rman("LIST BACKUP OF ARCHIVELOG SEQUENCE 3 TAG 'NOSUCH';")).toContain(NONE);
  });

  it('witness: ARCHIVELOG ALL with a tag was already accepted', () => {
    const out = rman("LIST BACKUP OF ARCHIVELOG ALL TAG 'T3';");
    expect(out).toContain('Tag: T3');
    expect(out).not.toContain('Tag: T2');
  });
});

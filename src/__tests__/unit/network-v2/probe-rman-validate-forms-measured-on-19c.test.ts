/**
 * The forms of VALIDATE, measured on RMAN 19.3.0.0.0 (container ora19, captures of 24-DEC-26; VALIDATE only reads): options come before or after the object, several backup sets are validated in one job,
 * a datafile is named by its path, BLOCK takes lists and ranges and several DATAFILE clauses, PLUS ARCHIVELOG runs a complete job for the archived logs first, ARCHIVELOG takes SEQUENCE BETWEEN,
 * DATAFILECOPY takes FROM TAG and LIKE, CORRUPTION LIST is empty on a sound database, DEVICE TYPE is refused by RMAN-06950 after "Starting validate" and before any channel,
 * BACKUPSET n PLUS ARCHIVELOG fails on RMAN-00600 [8334], a missing archived log gives RMAN-06059 and SKIP INACCESSIBLE goes on.
 * Discriminated with git stash on src/terminal: 14 of the 15 cases fall; the one that passes either way is the witness (VALIDATE DATAFILE by number, already right).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const USERS = '/u01/app/oracle/oradata/ORCL/users01.dbf';
let lab: RmanLab;
const rman = (...lines: string[]): string => lab.prod.executeShellCommandSync(`rman target / <<'Q'\n${lines.join('\n')}\nQ`);
const inputFiles = (out: string): number[] => [...out.matchAll(/input datafile file number=(\d+)/g)].map(match => Number(match[1])).sort();
const examined = (out: string): number[] => [...out.matchAll(/^\d+\s+OK\s+\d+\s+\d+\s+(\d+)/gm)].map(match => Number(match[1]));
const jobs = (out: string): number => out.split('Starting validate at').length - 1;
const archiveOneLog = (): void => {
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;', 'ALTER SYSTEM SWITCH LOGFILE;']) lab.sql(lab.prod, statement);
};
const logs = (): string[] => [...rman('list archivelog all;').matchAll(/Name: (\S+)/g)].map(match => match[1]);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
});

describe('VALIDATE options and objects', () => {
  it('witness: VALIDATE DATAFILE by number', () => {
    expect(inputFiles(rman('validate datafile 4;'))).toEqual([4]);
  });
  it.each(['validate skip readonly check logical datafile 4;', 'validate datafile 4 check logical skip offline skip readonly;', `validate datafile '${USERS}';`, "validate tablespace 'USERS' skip readonly;"])('%s validates datafile 4', (statement) => {
    const out = rman(statement);
    expect(inputFiles(out)).toEqual([4]);
    expect(out).toContain('Finished validate at');
  });
  it('an unknown path is not found', () => {
    const out = rman("validate datafile '/nope.dbf';");
    expect(out).toContain('RMAN-20201: datafile not found in the recovery catalog');
    expect(out).toContain('RMAN-06010: error while looking up datafile: /nope.dbf');
  });
  it('blocks are examined one by one, from lists, ranges and several clauses', () => {
    expect(examined(rman('validate datafile 4 block 1 to 5;'))).toEqual([5]);
    expect(examined(rman('validate datafile 4 block 1, 2 datafile 3 block 3;')).sort()).toEqual([1, 2]);
  });
  it('DEVICE TYPE is refused before any channel', () => {
    for (const statement of ['validate device type disk datafile 4;', 'validate datafile 4 device type disk;']) {
      const out = rman(statement);
      expect(out).toContain('RMAN-06950: invalid validate option specified: DEVICE TYPE');
      expect(jobs(out)).toBe(1);
      expect(out).not.toContain('ORA_DISK_1');
    }
  });
  it('CORRUPTION LIST has nothing to validate on a sound database', () => {
    expect(rman('validate corruption list;')).toContain('validate cancelled because there are no files to validate');
  });
});

describe('VALIDATE BACKUPSET, DATAFILECOPY and ARCHIVELOG', () => {
  it('validates several backup sets in one job and refuses all of them for an unknown key', () => {
    const out = rman('backup datafile 4;', 'backup datafile 3;', 'validate backupset 1, 2;', 'validate backupset 1, 999;');
    const [, first, second] = out.split('Starting validate at');
    expect(first.match(/validation complete/g)).toHaveLength(2);
    expect(second).toContain('RMAN-20215: backup set not found');
    expect(second).not.toContain('validation complete');
  });
  it('BACKUPSET n PLUS ARCHIVELOG is the internal error of 19.3', () => {
    expect(rman('backup datafile 4;', 'validate backupset 1 plus archivelog;')).toContain('RMAN-00600: internal error, arguments [8334] [PLUS ARCHIVELOG] [411] [] []');
  });
  it('selects copies by tag and by pattern', () => {
    const out = rman("backup as copy datafile 4 tag 'keepit';", "validate datafilecopy from tag 'keepit';", "validate datafilecopy like '/u01%';", "validate datafilecopy like '/none%';", "validate datafilecopy from tag 'nope';");
    const [, tagged, like, none, unknown] = out.split('Starting validate at');
    for (const part of [tagged, like]) expect(part).toContain('including datafile copy of datafile 00004');
    expect(none).toContain('specification does not match any datafile copy in the repository');
    expect(unknown).toContain('RMAN-20232: tag does not match any datafile copy in the recovery catalog');
  });
  it('PLUS ARCHIVELOG validates the logs in a job of their own', () => {
    archiveOneLog();
    const out = rman('validate datafile 4 plus archivelog;');
    expect(jobs(out)).toBe(2);
    expect(out.indexOf('input archived log')).toBeGreaterThan(-1);
    expect(out.indexOf('input archived log')).toBeLessThan(out.indexOf('input datafile file number=00004'));
  });
  it('a missing archived log fails, unless SKIP INACCESSIBLE', () => {
    archiveOneLog();
    const [path] = logs();
    expect(path).toBeDefined();
    lab.prod.executeShellCommandSync(`rm ${path}`);
    expect(rman('validate archivelog all;')).toContain('RMAN-06059');
    const out = rman('validate archivelog all skip inaccessible;');
    expect(out).toContain(`skipping inaccessible file ${path}`);
    expect(out).not.toContain('RMAN-06059');
  });
  it('a range that selects nothing cancels the validation', () => {
    const out = rman('validate archivelog sequence between 900 and 901;');
    expect(out).toContain('specification does not match any archived log in the repository');
    expect(out).toContain('validate cancelled because there are no files to validate');
  });
});

/**
 * MAXSETSIZE measured on RMAN 23.26.4 (container ora, 9 forms; configuration cleared in the same batch): a datafile larger than MAXSETSIZE, given in the BACKUP clause or by CONFIGURE MAXSETSIZE,
 * stops the backup after `Starting backup` with RMAN-03002 and RMAN-06183 `datafile or datafile copy <path> (file number n) larger than MAXSETSIZE`, no channel announced for the set and no set written;
 * with a limit at or above every file the backup runs as one statement; `maxsetsize 1` stays RMAN-06192. The simulator read the clause as MAXPIECESIZE (cutting the backup into one set per piece) and
 * never read CONFIGURE MAXSETSIZE (a stored criterion without effect).
 * Not built: how several files are spread over several sets under the limit (40 MB + 7 MB + 21 MB under 50 MB gave three sets on 23.26.4, in the order 11, 7, 19: it depends on used blocks), TODO.md.
 * Discriminated with git stash on src/terminal: all 5 cases fall (the DATAFILE and TABLESPACE patterns did not even accept the clause, and the witness needs it accepted).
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
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT']) lab.sql(lab.prod, statement);
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

const refused = /RMAN-03002: failure of backup command at [^\n]*\nRMAN-06183: datafile or datafile copy \S+users01\.dbf \(file number 4\) larger than MAXSETSIZE/;

describe('MAXSETSIZE', () => {
  it('a datafile larger than the clause is RMAN-06183 and nothing is written', () => {
    const out = run('BACKUP DATAFILE 4 MAXSETSIZE 50M TAG M1;');
    expect(out).toMatch(refused);
    expect(out).not.toContain('starting full datafile backup set');
    expect(run('LIST BACKUP SUMMARY TAG M1;')).toContain('specification does not match any backup in the repository');
  });

  it('the same refusal applies to a tablespace and to the whole database', () => {
    expect(run('BACKUP TABLESPACE USERS MAXSETSIZE 50M;')).toMatch(refused);
    expect(run('BACKUP DATABASE MAXSETSIZE 50M;')).toContain('RMAN-06183: datafile or datafile copy');
  });

  it('CONFIGURE MAXSETSIZE is read by BACKUP and CLEAR lifts it', () => {
    run('CONFIGURE MAXSETSIZE TO 50M;');
    expect(run('BACKUP DATAFILE 4 TAG M2;')).toMatch(refused);
    run('CONFIGURE MAXSETSIZE CLEAR;');
    expect(run('BACKUP DATAFILE 4 TAG M3;')).toContain('Finished backup at');
  });

  it('a limit below 1 KB is still RMAN-06192', () => {
    expect(run('BACKUP DATAFILE 4 MAXSETSIZE 1;')).toContain('RMAN-06192: maximum value for MAXPIECESIZE or MAXSETSIZE must be between 1 KB and 2048 GB');
  });

  it('WITNESS: a limit above the file lets the backup run', () => {
    const out = run('BACKUP DATAFILE 4 MAXSETSIZE 500M TAG M4;');
    expect(out).toContain('Finished backup at');
    expect(out).not.toContain('RMAN-06183');
  });
});

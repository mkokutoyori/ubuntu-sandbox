/**
 * RECOVER DATAFILE n,m and RECOVER TABLESPACE a, b measured on RMAN 23.26.4 (container ora_scratch, ARCHIVELOG, MOUNT, files restored from a copy and from sets, 6 forms): a list is accepted like a single
 * file, the output is `starting media recovery` then `media recovery complete, elapsed time: ...` and NO `recovering datafile n` line (the real tool never prints one, for one file or
 * several); a number that is not a datafile stops at RMAN-20201 + RMAN-06010 for the first unknown one. The simulator answered `unknown command` for a list of datafiles and printed a
 * `recovering datafile N` line the real tool does not.
 * Not measured: the archived log lines of a recovery that needs logs, with a list.
 * Discriminated with git stash on src/terminal: 4 of the 6 cases fall (the list, the space after the comma, the extra line of a single file, the unknown number); the tablespace list and the single
 * tablespace pass either way (witnesses: the base already recovered them).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  const lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;', 'ALTER SYSTEM SWITCH LOGFILE;']) lab.sql(lab.prod, statement);
  run = line => lab.rman(lab.prod, `CONNECT TARGET /;\n${line}`);
  run('BACKUP AS COPY DATAFILE 4 TAG MC1;');
  run('BACKUP DATAFILE 3 TAG MS1;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT']) lab.sql(lab.prod, statement);
  run('RESTORE DATAFILE 4,3;');
});

describe('RECOVER with a list', () => {
  it('recovers a list of datafiles with the two lines of the real tool', () => {
    const out = run('RECOVER DATAFILE 4,3;');
    expect(out).toMatch(/starting media recovery\n(?:[^\n]*\n)*media recovery complete, elapsed time: \d\d:\d\d:\d\d/);
    expect(out).not.toContain('recovering datafile');
    expect(out).not.toContain('RMAN-');
  });

  it('accepts a space after the comma', () => {
    expect(run('RECOVER DATAFILE 4, 3;')).toContain('media recovery complete');
  });

  it('recovers every tablespace of a list', () => {
    const out = run('RECOVER TABLESPACE users, undotbs1;');
    expect(out).toContain('media recovery complete');
    expect(out).not.toContain('RMAN-');
  });

  it('a single datafile prints no `recovering datafile` line either', () => {
    expect(run('RECOVER DATAFILE 4;')).not.toContain('recovering datafile');
  });

  it('a number that is not a datafile stops at RMAN-20201 and RMAN-06010', () => {
    const out = run('RECOVER DATAFILE 4, 99;');
    expect(out).toContain('RMAN-20201: datafile not found in the recovery catalog');
    expect(out).toContain('RMAN-06010: error while looking up datafile: 99');
  });

  it('witness: one tablespace recovers as before', () => {
    expect(run('RECOVER TABLESPACE users;')).toContain('media recovery complete');
  });
});

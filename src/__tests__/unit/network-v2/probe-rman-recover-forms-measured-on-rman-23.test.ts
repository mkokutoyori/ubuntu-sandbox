/**
 * RECOVER forms measured on RMAN 23.26.4 (container ora, database OPEN, no copy, no corruption; 7 forms).
 * `recover tablespace|datafile` of an ONLINE file under an open database is `starting media recovery` / `media recovery failed` then RMAN-03002 + ORA-00283 + RMAN-11003 (`alter database recover` / ` if
 * needed start partial` on two lines) + ORA-00283 + ORA-01124 `cannot recover data file N - file is in use or recovery` + ORA-01110 + the ORA-00283 Help line; `recover copy of database|datafile` with no copy
 * prints `no copy of datafile N found to recover` per file and nothing about `recovering copy`; `recover database noredo` on an open database prints only the Starting/channel/Finished lines;
 * `recover corruption list` and `blockrecover corruption list` with no corruption print `starting media recovery` / `media recovery complete, elapsed time:` and no block-restore line.
 * The simulator completed the first family (`recovering tablespace USERS`, `media recovery complete`), printed `recovering copy of database`, refused NOREDO and printed block-restore lines.
 * Corrected on 19.3 EE, the version of the banner: the statement is ` if needed datafile N` (` if needed start` for the whole database) and no Help line follows; NOREDO on a mounted database applies the level 1 backups and no redo.
 * Not measured and left as before: a tablespace of several files (the first online file is named), `recover database until time` (RMAN-06555, TODO.md).
 * Discriminated with git stash on src/terminal and src/database: 5 of the 6 cases fall; the witness (an offline file recovers) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;
let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

describe('RECOVER of an online file under an open database', () => {
  it('TABLESPACE and DATAFILE are the ORA-01124 stack', () => {
    for (const line of ['RECOVER TABLESPACE USERS;', 'RECOVER DATAFILE 1;']) {
      const out = run(line);
      expect(out).toMatch(/starting media recovery\nmedia recovery failed\n[\s\S]*RMAN-03002: failure of recover command at [^\n]*\nORA-00283: recovery session canceled due to errors\nRMAN-11003: failure during parse\/execution of SQL statement: alter database recover\n if needed datafile \d+\nORA-00283: recovery session canceled due to errors\nORA-01124: cannot recover data file \d+ - file is in use or recovery\nORA-01110: data file \d+: '\/\S+'\s*$/);
      expect(out).not.toContain('media recovery complete');
    }
  });

  it('WITNESS: an offline file recovers', () => {
    lab.sql(lab.prod, 'ALTER DATABASE DATAFILE 4 OFFLINE;');
    const out = run('RECOVER DATAFILE 4;');
    expect(out).not.toContain('ORA-01124');
    expect(out).toContain('Finished recover at');
  });
});

describe('the other RECOVER forms', () => {
  it('RECOVER COPY OF DATABASE names each file and does not print recovering copy', () => {
    const out = run('RECOVER COPY OF DATABASE;');
    expect(out).toMatch(/no copy of datafile 1 found to recover\nno copy of datafile 2 found to recover/);
    expect(out).not.toContain('recovering copy');
    expect(out).toMatch(/Finished recover at \S+\s*$/);
  });

  it('RECOVER COPY OF DATAFILE n', () => {
    const out = run('RECOVER COPY OF DATAFILE 1;');
    expect(out).toContain('no copy of datafile 1 found to recover');
    expect(out).not.toContain('recovering copy');
  });

  it('RECOVER DATABASE NOREDO prints only the banners on an open database', () => {
    const out = run('RECOVER DATABASE NOREDO;');
    expect(out).toMatch(/Starting recover at \S+\n[\s\S]*channel ORA_DISK_1[^\n]*\n+Finished recover at \S+\s*$/);
    expect(out).not.toContain('media recovery');
    expect(out).not.toContain('RMAN-01009');
  });

  it('RECOVER CORRUPTION LIST and BLOCKRECOVER CORRUPTION LIST are media recovery lines', () => {
    for (const line of ['RECOVER CORRUPTION LIST;', 'BLOCKRECOVER CORRUPTION LIST;']) {
      const out = run(line);
      expect(out).toMatch(/starting media recovery\nmedia recovery complete, elapsed time: \d\d:\d\d:\d\d\n/);
      expect(out).not.toContain('restoring block');
    }
  });
});

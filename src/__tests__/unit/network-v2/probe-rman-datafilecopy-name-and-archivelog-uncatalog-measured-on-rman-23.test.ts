/**
 * Datafile copies and archived logs by name measured on RMAN 23.26.4 (throwaway container from the image of `ora`, ARCHIVELOG):
 * - `backup as copy datafile 7 format '/tmp/one.cpy'` writes exactly `/tmp/one.cpy` (`output file name=/tmp/one.cpy tag=... RECID=n STAMP=s`); typing it again, or copying two files to one fixed name, stops the second
 *   copy with RMAN-03009 `failure of backup command on ORA_DISK_1 channel`, ORA-19504 `failed to create file`, ORA-27038 `created file already exists` and `Additional information: 1`; `%f` makes the names unique;
 * - `change datafilecopy '<p>' uncatalog` prints `uncataloged datafile copy`, `datafile copy file name=<p> RECID=n STAMP=s`, `Uncataloged 1 objects`; an unknown name is RMAN-03002 (uncatalog), RMAN-20230 and
 *   RMAN-06015 `error while looking up datafile copy name: <p>`; `catalog datafilecopy '<p>'` brings it back under a new RECID and ACCEPTS `tag 'T'` (the listing then shows T);
 * - `change archivelog all uncatalog` lists `uncataloged archived log` + `archived log file name=<p> RECID=n STAMP=s` per log, then `Uncataloged N objects`; with none in the repository it answers
 *   `specification does not match any archived log in the repository`; `catalog archivelog '<p>'` prints the RECID and STAMP too.
 * The simulator appended `.df<n>` to every datafile copy name, never failed on an existing name, printed RMAN-03002 for a channel-level backup failure and answered `unknown command` to the uncatalog
 * forms. Discriminated with git stash on src/terminal and src/database: all 8 first cases fall (the `%f` case too: the old names carried the `.df<n>` suffix); cataloging a path that is already cataloged replaces its record under a new RECID (measured: a later `change datafilecopy all uncatalog` removes one object and `change archivelog all uncatalog` lists the log once).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let run: (line: string) => string;
let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;', 'ALTER SYSTEM SWITCH LOGFILE;', 'ALTER SYSTEM SWITCH LOGFILE;']) lab.sql(lab.prod, statement);
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

const recid = (out: string): number => Number(/RECID=(\d+)/.exec(out)![1]);

describe('datafile copy names', () => {
  it('uses the format as the file name', () => {
    expect(run("BACKUP AS COPY DATAFILE 4 FORMAT '/tmp/one.cpy' TAG DF4;")).toMatch(/^output file name=\/tmp\/one\.cpy tag=DF4 RECID=\d+ STAMP=\d+$/m);
  });

  it('stops on a name that exists', () => {
    run("BACKUP AS COPY DATAFILE 4 FORMAT '/tmp/one.cpy';");
    const out = run("BACKUP AS COPY DATAFILE 4 FORMAT '/tmp/one.cpy';");
    expect(out).toMatch(/RMAN-03009: failure of backup command on ORA_DISK_1 channel at \d\d\/\d\d\/\d{4}/);
    expect(out).toContain('ORA-19504: failed to create file "/tmp/one.cpy"\nORA-27038: created file already exists\nAdditional information: 1');
  });

  it('stops the second of two files copied to one fixed name', () => {
    const out = run("BACKUP AS COPY DATAFILE 3, 4 FORMAT '/tmp/two.cpy';");
    expect(out.match(/output file name=/g)?.length).toBe(1);
    expect(out).toContain('ORA-27038: created file already exists');
  });

  it('witness: %f gives each file its own name', () => {
    const out = run("BACKUP AS COPY DATAFILE 3, 4 FORMAT '/tmp/two_%f.cpy';");
    expect(out).toContain('output file name=/tmp/two_3.cpy');
    expect(out).toContain('output file name=/tmp/two_4.cpy');
  });
});

describe('datafile copy by name', () => {
  beforeEach(() => { run("BACKUP AS COPY DATAFILE 4 FORMAT '/tmp/one.cpy' TAG DF4;"); });

  it('uncatalogs and catalogs back, with a new tag when one is given', () => {
    const out = run("CHANGE DATAFILECOPY '/tmp/one.cpy' UNCATALOG;");
    expect(out).toMatch(/^uncataloged datafile copy\ndatafile copy file name=\/tmp\/one\.cpy RECID=\d+ STAMP=\d+\nUncataloged 1 objects/);
    expect(run('LIST COPY OF DATAFILE 4;')).toContain('specification does not match any datafile copy in the repository');
    const back = run("CATALOG DATAFILECOPY '/tmp/one.cpy' TAG 'DF4B';");
    expect(back).toMatch(/^cataloged datafile copy\ndatafile copy file name=\/tmp\/one\.cpy RECID=\d+ STAMP=\d+/);
    expect(recid(back)).toBeGreaterThan(recid(out));
    expect(run('LIST COPY OF DATAFILE 4;')).toContain('Tag: DF4B');
  });

  it('replaces the record when an already cataloged copy is cataloged again', () => {
    const first = recid(run("CATALOG DATAFILECOPY '/tmp/one.cpy';"));
    const second = recid(run("CATALOG DATAFILECOPY '/tmp/one.cpy';"));
    expect(second).toBeGreaterThan(first);
    expect(run('LIST COPY OF DATAFILE 4;').match(/Name: \/tmp\/one\.cpy/g)?.length).toBe(1);
    expect(run("CHANGE DATAFILECOPY ALL UNCATALOG;")).toContain('Uncataloged 1 objects');
  });

  it('refuses an unknown name', () => {
    const out = run("CHANGE DATAFILECOPY '/nonexistent' UNCATALOG;");
    expect(out).toContain('RMAN-20230: datafile copy not found in the repository');
    expect(out).toContain('RMAN-06015: error while looking up datafile copy name: /nonexistent');
  });
});

describe('archived logs by name', () => {
  it('uncatalogs every archived log and then finds none', () => {
    const logs = [...run('LIST ARCHIVELOG ALL;').matchAll(/Name: (\S+)/g)].length;
    expect(logs).toBeGreaterThan(0);
    const out = run('CHANGE ARCHIVELOG ALL UNCATALOG;');
    expect(out.match(/^uncataloged archived log$/gm)?.length).toBe(logs);
    expect(out).toMatch(/^archived log file name=\S+ RECID=\d+ STAMP=\d+$/m);
    expect(out).toContain(`Uncataloged ${logs} objects`);
    expect(run('CHANGE ARCHIVELOG ALL UNCATALOG;')).toContain('specification does not match any archived log in the repository');
  });

  it('replaces the record when an archived log is cataloged again under its own name', () => {
    const path = /Name: (\S+)/.exec(run('LIST ARCHIVELOG ALL;'))![1];
    const before = (run('LIST ARCHIVELOG ALL;').match(/Name: /g) ?? []).length;
    const first = recid(run(`CATALOG ARCHIVELOG '${path}';`));
    expect(recid(run(`CATALOG ARCHIVELOG '${path}';`))).toBeGreaterThan(first);
    expect((run('LIST ARCHIVELOG ALL;').match(/Name: /g) ?? []).length).toBe(before);
  });

  it('prints the RECID and STAMP when an archived log is cataloged back', () => {
    const path = /Name: (\S+)/.exec(run('LIST ARCHIVELOG ALL;'))![1];
    run(`CHANGE ARCHIVELOG '${path}' UNCATALOG;`);
    expect(run(`CATALOG ARCHIVELOG '${path}';`)).toMatch(/^cataloged archived log\narchived log file name=\S+ RECID=\d+ STAMP=\d+/);
  });
});

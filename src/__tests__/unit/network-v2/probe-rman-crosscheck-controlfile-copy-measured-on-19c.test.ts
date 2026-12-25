/**
 * CROSSCHECK of control file copies measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora, 17 forms, one copy made with `backup as copy current controlfile tag cfc1`): `crosscheck copy of controlfile [tag t]`,
 * `crosscheck controlfilecopy tag t|'name'` and `crosscheck copy tag t` print `validation succeeded for control file copy` / `control file copy file name=... RECID= STAMP=` / `Crosschecked 1 objects` on a
 * freshly allocated channel (the simulator answered `unknown command`); an unknown tag or file name is RMAN-20220 (+ RMAN-06090 with the name, a relative name resolved under $ORACLE_HOME/dbs) after the
 * channel; `crosscheck copy of controlfile tag nope` is only `specification does not match any control file copy in the repository`; `crosscheck controlfilecopy all` is a syntax error that expects
 * "tag, double-quoted-string, integer, single-quoted-string" at column 28. `crosscheck datafilecopy all` and `crosscheck controlfilecopy` now announce a fresh channel like the other copy forms.
 * `completed after|before|between '...'` after `copy` or `copy of controlfile [tag t]` (accepted by 23.26.4, measured with a copy made minutes before) selects the copies by completion time. `crosscheck copy of database` (accepted by 23.26.4: the datafile copy notice only) crosschecks the datafile copies.
 * Discriminated with git stash on src/terminal: 5 of the first 6 cases fall (the witness, the copy exists, passes either way); the COMPLETED, COPY OF DATABASE and COPY OF SPFILE cases, added with their changes, each fall alone before them.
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
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
  run('BACKUP AS COPY CURRENT CONTROLFILE TAG CFC1;');
});

const validated = /validation succeeded for control file copy\ncontrol file copy file name=\S+ RECID=\d+ STAMP=\d+\nCrosschecked 1 objects\s*$/;

describe('CROSSCHECK of control file copies', () => {
  it('COPY OF CONTROLFILE, with and without a tag, validates the copy', () => {
    expect(run('CROSSCHECK COPY OF CONTROLFILE;')).toMatch(validated);
    expect(run('CROSSCHECK COPY OF CONTROLFILE TAG CFC1;')).toMatch(validated);
  });

  it('CONTROLFILECOPY by tag validates the copy on a fresh channel', () => {
    expect(run('CROSSCHECK CONTROLFILECOPY TAG CFC1;')).toMatch(/^released channel: ORA_DISK_1\nallocated channel: ORA_DISK_1\nchannel ORA_DISK_1: SID=\d+ device type=DISK\nvalidation succeeded/);
  });

  it('COPY TAG covers every kind of copy and says what is absent', () => {
    const out = run('CROSSCHECK COPY TAG CFC1;');
    expect(out).toContain('specification does not match any datafile copy in the repository');
    expect(out).toContain('specification does not match any archived log in the repository');
    expect(out).toMatch(validated);
  });

  it('an unknown tag or name is RMAN-20220 after the channel, an unknown tag on COPY OF CONTROLFILE is only a notice', () => {
    expect(run('CROSSCHECK CONTROLFILECOPY TAG NOPE;')).toMatch(/channel ORA_DISK_1: SID=\d+ device type=DISK\n[\s\S]*RMAN-20220: control file copy not found in the repository\s*$/);
    expect(run("CROSSCHECK CONTROLFILECOPY 'nope';")).toMatch(/RMAN-20220: control file copy not found in the repository\nRMAN-06090: error while looking up control file copy: \S+\/dbs\/nope\s*$/);
    expect(run('CROSSCHECK COPY OF CONTROLFILE TAG NOPE;')).toMatch(/specification does not match any control file copy in the repository\s*$/);
  });

  it('CONTROLFILECOPY ALL is a syntax error at column 28', () => {
    const out = run('CROSSCHECK CONTROLFILECOPY ALL;');
    expect(out).toContain('found "all": expecting one of: "tag, double-quoted-string, integer, single-quoted-string"');
    expect(out).toContain('at line 1 column 28 file: standard input');
  });

  it('COMPLETED AFTER keeps a recent copy, COMPLETED BEFORE drops it', () => {
    expect(run("CROSSCHECK COPY OF CONTROLFILE COMPLETED AFTER 'SYSDATE-1';")).toMatch(validated);
    expect(run("CROSSCHECK COPY COMPLETED AFTER 'SYSDATE-1';")).toMatch(validated);
    expect(run("CROSSCHECK COPY OF CONTROLFILE TAG CFC1 COMPLETED BEFORE 'SYSDATE-1';")).toContain('specification does not match any control file copy in the repository');
  });

  it('COPY OF DATABASE only looks at datafile copies', () => {
    const out = run('CROSSCHECK COPY OF DATABASE;');
    expect(out).toContain('specification does not match any datafile copy in the repository');
    expect(out).not.toContain('control file copy');
  });

  it('COPY OF SPFILE is RMAN-06535 after the channel', () => {
    expect(run('CROSSCHECK COPY OF SPFILE;')).toMatch(/channel ORA_DISK_1: SID=\d+ device type=DISK\n[\s\S]*RMAN-03002: failure of crosscheck command at [^\n]*\nRMAN-06535: LIST COPY OF SPFILE is not supported/);
  });

  it('WITNESS: the copy exists', () => {
    expect(run('LIST COPY OF CONTROLFILE;')).toContain('Tag: CFC1');
  });
});

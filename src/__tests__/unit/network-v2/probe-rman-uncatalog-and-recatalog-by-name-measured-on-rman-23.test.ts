/**
 * UNCATALOG and CATALOG by name measured on RMAN 23.26.4 (throwaway container from the image of `ora`, one control file backup piece and one control file copy):
 * - `change controlfilecopy '<p>' uncatalog` prints `uncataloged control file copy`, `control file copy file name=<p> RECID=n STAMP=s`, `Uncataloged 1 objects`, and LIST COPY OF CONTROLFILE then finds none;
 *   `change backuppiece '<p>' uncatalog` prints the same with `backup piece` / `handle=`;
 * - `catalog controlfilecopy '<p>'` brings the file back under a NEW RECID with the tag the file carries (`cataloged control file copy`, `control file copy file name=<p> RECID=n+1 STAMP=s`);
 *   `catalog backuppiece '<p>'` prints `channel default: cataloged backup piece` and `backup piece handle=<p> RECID=n STAMP=s`, the listing shows the piece under a new key and its old tag;
 * - a TAG clause after those two forms is a syntax error (found "tag": expecting one of: "comma, ;"), and a missing file fails `on default channel` until a command of the session has opened a channel (then `on ORA_DISK_1 channel`, measured with list, validate, crosscheck and backup before it).
 * The simulator answered `unknown command` to the uncatalog forms and to catalog controlfilecopy, and printed `cataloged backup piece: <p>` (a wording the real tool does not use).
 * The tag the file carries is kept by remembering the uncataloged set per path in the catalogue session: a file the simulator never knew is not re-cataloged by this path.
 * Discriminated with git stash on src/terminal: 6 of the 7 cases fall; the witness (an unknown backup piece name is still RMAN-20260) passes either way.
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
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
  run("backup current controlfile format '/tmp/cf1.bkp' tag 'CT1';");
  run("backup as copy current controlfile format '/tmp/cf2.cpy' tag 'CT2';");
});

const recid = (out: string): number => Number(/RECID=(\d+)/.exec(out)![1]);

describe('uncatalog by name', () => {
  it('forgets a control file copy and says so', () => {
    const out = run("change controlfilecopy '/tmp/cf2.cpy' uncatalog;");
    expect(out).toMatch(/^uncataloged control file copy\ncontrol file copy file name=\/tmp\/cf2\.cpy RECID=\d+ STAMP=\d+\nUncataloged 1 objects/);
    expect(run('list copy of controlfile;')).toContain('specification does not match any control file copy in the repository');
  });

  it('forgets a backup piece and says so', () => {
    const out = run("change backuppiece '/tmp/cf1.bkp' uncatalog;");
    expect(out).toMatch(/^uncataloged backup piece\nbackup piece handle=\/tmp\/cf1\.bkp RECID=\d+ STAMP=\d+\nUncataloged 1 objects/);
  });

  it('witness: an unknown piece name is still RMAN-20260', () => {
    expect(run("change backuppiece '/nonexistent' uncatalog;")).toContain('RMAN-20260: backup piece not found in the repository');
  });
});

describe('catalog by name', () => {
  it('brings a control file copy back under a new RECID with its tag', () => {
    const first = recid(run("change controlfilecopy '/tmp/cf2.cpy' uncatalog;"));
    const out = run("catalog controlfilecopy '/tmp/cf2.cpy';");
    expect(out).toMatch(/^cataloged control file copy\ncontrol file copy file name=\/tmp\/cf2\.cpy RECID=\d+ STAMP=\d+/);
    expect(recid(out)).toBeGreaterThan(first);
    expect(run('list copy of controlfile;')).toContain('Tag: CT2');
  });

  it('brings a backup piece back with the measured wording and its tag', () => {
    run("change backuppiece '/tmp/cf1.bkp' uncatalog;");
    const out = run("catalog backuppiece '/tmp/cf1.bkp';");
    expect(out).toMatch(/^channel default: cataloged backup piece\nbackup piece handle=\/tmp\/cf1\.bkp RECID=\d+ STAMP=\d+/);
    expect(run('list backup of controlfile;')).toContain('Tag: CT1');
  });

  it('refuses a TAG clause', () => {
    for (const statement of ["catalog controlfilecopy '/tmp/cf2.cpy' tag 'CT3';", "catalog backuppiece '/tmp/cf1.bkp' tag 'CT4';"]) {
      const out = run(statement);
      expect(out).toContain('RMAN-01009: syntax error: found "tag": expecting one of: "comma, ;"');
      expect(out).toMatch(/RMAN-01007: at line 1 column \d+ file: standard input/);
    }
  });

  it('a missing file fails on the default channel of a fresh session, on ORA_DISK_1 once a command opened one', () => {
    const fresh = lab.prod.executeShellCommandSync("printf \"catalog controlfilecopy '/nonexistent/file';\\n\" | rman target /");
    expect(fresh).toMatch(/RMAN-03009: failure of catalog command on default channel at /);
    expect(run("catalog controlfilecopy '/nonexistent/file';")).toMatch(/RMAN-03009: failure of catalog command on ORA_DISK_1 channel at /);
  });
});

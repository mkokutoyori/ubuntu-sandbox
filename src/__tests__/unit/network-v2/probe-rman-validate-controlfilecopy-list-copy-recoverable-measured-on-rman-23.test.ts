/**
 * VALIDATE CONTROLFILECOPY '<name>' and LIST COPY ... RECOVERABLE measured on RMAN 23.26.4 (container ora, ARCHIVELOG, no datafile copy, no control file copy, three archived log copies; 7 forms).
 * `validate controlfilecopy '<absent>'` prints the validate banner and the channel, then RMAN-03002 + RMAN-20220 + RMAN-06090 `error while looking up control file copy: <name>` (the same shape as the datafile copy
 * form). `list copy recoverable` leaves out the `no datafile copy` notice and keeps the control file notice and the archived log copies; `list copy of database|datafile n|tablespace t recoverable` prints nothing
 * when there is no datafile copy; `of archivelog all recoverable` equals the plain form. The simulator answered `unknown command` to all of them. With datafile copies present the output of RECOVERABLE was not
 * measured (no copy may be made on the container): the simulator keeps answering `unknown command` there, and for `of controlfile recoverable`.
 * Discriminated with git stash on src/terminal: 4 of the 7 cases fall; the three that pass either way: the plain `list copy` and `validate controlfilecopy all` with no copy (witnesses: datafile notice kept, RMAN-20220 alone) and the datafile-copies-present case (the honest refusal existed as `unknown command` before).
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
});

describe('VALIDATE CONTROLFILECOPY', () => {
  it("of an absent name is RMAN-20220 + RMAN-06090 after the channel", () => {
    const out = run("VALIDATE CONTROLFILECOPY '/nonexistent/c.ctl';");
    expect(out).toMatch(/Starting validate at \S+\n(?:using target database[^\n]*\n)?allocated channel: ORA_DISK_1\nchannel ORA_DISK_1: SID=\d+ device type=DISK\n[\s\S]*RMAN-03002: failure of validate command at [^\n]*\nRMAN-20220: control file copy not found in the repository\nRMAN-06090: error while looking up control file copy: \/nonexistent\/c\.ctl\s*$/);
  });

  it('WITNESS: ALL with no copy is RMAN-20220 alone', () => {
    const out = run('VALIDATE CONTROLFILECOPY ALL;');
    expect(out).toContain('RMAN-20220: control file copy not found in the repository');
    expect(out).not.toContain('RMAN-06090');
  });
});

describe('LIST COPY RECOVERABLE', () => {
  it('leaves out the datafile copy notice and keeps the control file one', () => {
    const out = run('LIST COPY RECOVERABLE;');
    expect(out).toContain('specification does not match any control file copy in the repository');
    expect(out).not.toContain('specification does not match any datafile copy in the repository');
  });

  it('WITNESS: the plain LIST COPY keeps the datafile copy notice', () => {
    expect(run('LIST COPY;')).toContain('specification does not match any datafile copy in the repository');
  });

  it('OF DATABASE and OF TABLESPACE print nothing when no datafile copy exists', () => {
    expect(run('LIST COPY OF DATABASE RECOVERABLE;').replace(/^using target database[^\n]*\n/, '').trim()).toBe('');
    expect(run('LIST COPY OF TABLESPACE USERS RECOVERABLE;').trim()).toBe('');
  });

  it('OF ARCHIVELOG ALL RECOVERABLE equals the plain form', () => {
    const plain = run('LIST COPY OF ARCHIVELOG ALL;');
    expect(run('LIST COPY OF ARCHIVELOG ALL RECOVERABLE;')).toBe(plain.replace(/^using target database[^\n]*\n/, ''));
  });

  it('with datafile copies present RECOVERABLE lists them (measured since, probe-rman-list-copy-recoverable-with-copies-measured-on-rman-23)', () => {
    run('BACKUP AS COPY DATAFILE 1;');
    const out = run('LIST COPY RECOVERABLE;');
    expect(out).toContain('List of Datafile Copies');
    expect(out).not.toContain('unknown command');
  });
});

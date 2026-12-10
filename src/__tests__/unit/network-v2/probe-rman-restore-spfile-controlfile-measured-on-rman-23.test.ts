/**
 * RESTORE SPFILE and RESTORE CONTROLFILE measured on RMAN 23.26.4 (container ora, instance in NOMOUNT started with an SPFILE, pty transcripts): the command opens its channel and prints the usual preamble
 * and a blank line, then the clause checks answer in this order. SPFILE without TO: RMAN-06564 (with or without FROM AUTOBACKUP); with TO but no FROM: RMAN-06563; with TO and FROM AUTOBACKUP:
 * `looking for AUTOBACKUP on day: YYYYMMDD`, `AUTOBACKUP found: <handle>`, `restoring spfile from AUTOBACKUP <handle>`, `SPFILE restore from AUTOBACKUP complete`, and the file is written. CONTROLFILE
 * without FROM: RMAN-06563; with TO and FROM AUTOBACKUP the same lines with `control file` and no `output file name`, the file is written. ALTER DATABASE MOUNT prints `released channel` when a channel
 * is open, then `Statement processed`. The autobackup piece now carries the SPFILE text, so the restored file really has the parameters.
 * Discriminated with git stash on src/terminal and src/database: 7 of the 8 cases fall; the case of RESTORE CONTROLFILE FROM AUTOBACKUP without TO keeps its output file lines (witness, passes either way).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
});

function nomount() {
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  const lines = (line: string): string[] => created.subShell.processLine(line).output;
  const text = (line: string): string => lines(line).join('\n');
  text('CONFIGURE CONTROLFILE AUTOBACKUP ON;');
  text('SHUTDOWN IMMEDIATE;');
  text('STARTUP MOUNT;');
  text('BACKUP DATABASE;');
  text('SHUTDOWN IMMEDIATE;');
  text('STARTUP NOMOUNT;');
  return { lines, text };
}

const PREAMBLE = /^Starting restore at \S+\n(allocated channel: ORA_DISK_1\nchannel ORA_DISK_1: SID=\d+ device type=DISK|using channel ORA_DISK_1)\n\n/;

describe('RESTORE SPFILE and RESTORE CONTROLFILE', () => {
  it('SPFILE without TO is refused with RMAN-06564 after the preamble and a single blank line', () => {
    const text = nomount().text('RESTORE SPFILE;');
    expect(text).toMatch(PREAMBLE);
    expect(text).toMatch(/\n\nRMAN-00571: =+\nRMAN-00569: .*\nRMAN-00571: =+\nRMAN-03002: failure of restore command at \S+ \S+\nRMAN-06564: must use the TO clause when the instance is started with SPFILE$/);
    expect(text).not.toMatch(/\n\n\n/);
  });

  it('SPFILE TO without FROM is refused with RMAN-06563, SPFILE FROM AUTOBACKUP without TO with RMAN-06564', () => {
    const s = nomount();
    expect(s.text("RESTORE SPFILE TO '/tmp/sp1.ora';")).toContain('RMAN-06563: control file or SPFILE must be restored using FROM AUTOBACKUP');
    expect(s.text('RESTORE SPFILE FROM AUTOBACKUP;')).toContain('RMAN-06564');
  });

  it('SPFILE TO FROM AUTOBACKUP finds the autobackup and writes the parameters', () => {
    const s = nomount();
    const text = s.text("RESTORE SPFILE TO '/tmp/sp2.ora' FROM AUTOBACKUP;");
    expect(text).toMatch(/channel ORA_DISK_1: looking for AUTOBACKUP on day: \d{8}\nchannel ORA_DISK_1: AUTOBACKUP found: (\S+)\nchannel ORA_DISK_1: restoring spfile from AUTOBACKUP \1\nchannel ORA_DISK_1: SPFILE restore from AUTOBACKUP complete\nFinished restore at /);
    expect(lab.sh(lab.prod, 'cat /tmp/sp2.ora')).toContain("*.db_name='ORCL'");
  });

  it('CONTROLFILE without FROM is refused with RMAN-06563', () => {
    expect(nomount().text('RESTORE CONTROLFILE;')).toContain('RMAN-06563');
  });

  it('CONTROLFILE TO FROM AUTOBACKUP writes the file and prints no output file name', () => {
    const s = nomount();
    const text = s.text("RESTORE CONTROLFILE TO '/tmp/cf1.ctl' FROM AUTOBACKUP;");
    expect(text).toMatch(/restoring control file from AUTOBACKUP \S+\nchannel ORA_DISK_1: control file restore from AUTOBACKUP complete\nFinished restore at /);
    expect(text).not.toContain('output file name');
    expect(lab.sh(lab.prod, 'cat /tmp/cf1.ctl')).toContain('ORACLE CONTROL FILE');
  });

  it('ALTER DATABASE MOUNT releases the open channel and prints Statement processed', () => {
    const s = nomount();
    s.text("RESTORE SPFILE TO '/tmp/sp3.ora' FROM AUTOBACKUP;");
    s.text('RESTORE CONTROLFILE FROM AUTOBACKUP;');
    expect(s.lines('ALTER DATABASE MOUNT;')).toEqual(['released channel: ORA_DISK_1', 'Statement processed']);
  });

  it('ALTER DATABASE MOUNT with no channel open prints Statement processed only', () => {
    const s = nomount();
    expect(s.lines('ALTER DATABASE MOUNT;')).toEqual(['Statement processed']);
  });

  it('WITNESS: RESTORE CONTROLFILE FROM AUTOBACKUP without TO still prints the output file names', () => {
    const text = nomount().text('RESTORE CONTROLFILE FROM AUTOBACKUP;');
    expect(text).toMatch(/control file restore from AUTOBACKUP complete\noutput file name=\S+control01\.ctl/);
  });
});

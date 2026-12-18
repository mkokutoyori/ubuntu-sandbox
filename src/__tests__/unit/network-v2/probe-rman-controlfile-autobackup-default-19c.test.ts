/**
 * A first RMAN session as RMAN 19.3 prints it, measured on the 19.3.0.0.0 container o19c (`rman target /` driven through a pty, non-CDB, ARCHIVELOG, recovery area set).
 * Oracle Database Backup and Recovery User's Guide 19c says the same of the default: "By default, control file autobackups are turned on for CDBs and standalone databases that have the
 * COMPATIBLE initialization parameter set to 12.2 or higher"; the simulator's COMPATIBLE is 19.0.0, so the condition always holds.
 * Measured: the banner carries `Version 19.3.0.0.0` and `Copyright (c) 1982, 2019`; SHOW ALL prints `CONFIGURE CONTROLFILE AUTOBACKUP ON; # default` and quotes an excluded tablespace
 * (`CONFIGURE EXCLUDE FOR TABLESPACE 'USERS';`); BACKUP DATABASE writes one datafile set, then ONE blank line, then the autobackup, whose OMF piece is `o1_mf_s_<stamp>_<unique>_.bkp`;
 * LIST BACKUP prints the autobackup set's SPFILE lines BEFORE its control file line, while a set written with the autobackup OFF prints the control file line first; LIST BACKUP OF CONTROLFILE
 * keeps only the control file line and LIST BACKUP OF SPFILE only the SPFILE lines; the set row pads its Completion Time to the 15 columns of the rule; the pieces are -rw-r----- and the
 * directories RMAN creates in the recovery area drwxr-x---.
 * The simulator printed `AUTOBACKUP OFF; # default`, wrote the control file into a second set of BACKUP DATABASE, put two blank lines before the autobackup, named its piece after the tag,
 * printed no Version line and a 2024 copyright, listed the control file first everywhere, trimmed the set row, wrote 0644 pieces in 0755 directories and left the excluded tablespace unquoted.
 * Discriminated with git stash on src/terminal, src/database, src/adapters and src/network: 11 of the 12 cases fall; the one that passes either way is the witness: with the autobackup
 * OFF the control file and SPFILE go into the second set of the job (as measured on 19.3 and on 23.26.4), and that set lists its control file line before its SPFILE lines.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;
let banner: string[];
let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  banner = created.banner;
  run = line => created.subShell.processLine(line).output.join('\n');
});

const SET_ROW = /^\d+\s+Full\s+\S+\s+DISK\s+\d\d:\d\d:\d\d\s+(\d\d-[A-Z]{3}-\d\d *)$/m;

describe('a first RMAN session as 19.3 prints it', () => {
  it('the banner carries the 19.3 version line and the 2019 copyright', () => {
    expect(banner.join('\n')).toMatch(/^\nRecovery Manager: Release 19\.0\.0\.0\.0 - Production on .+\nVersion 19\.3\.0\.0\.0\n\nCopyright \(c\) 1982, 2019, Oracle and\/or its affiliates\. {2}All rights reserved\.\n/);
  });

  it('SHOW ALL prints the autobackup ON as the default', () => {
    expect(run('SHOW ALL;')).toContain('CONFIGURE CONTROLFILE AUTOBACKUP ON; # default\n');
  });

  it('SHOW ALL quotes an excluded tablespace', () => {
    run('CONFIGURE EXCLUDE FOR TABLESPACE users;');
    expect(run('SHOW ALL;')).toContain("CONFIGURE EXCLUDE FOR TABLESPACE 'USERS';\n");
  });

  it('BACKUP DATABASE ends with the control file and SPFILE autobackup after one blank line', () => {
    const text = run('BACKUP DATABASE;');
    expect(text.match(/starting full datafile backup set/g)).toHaveLength(1);
    expect(text).not.toContain('including current control file in backup set');
    expect(text).toMatch(/Finished backup at \S+\n\nStarting Control File and SPFILE Autobackup at \S+\npiece handle=\S+\/autobackup\/\d{4}_\d{2}_\d{2}\/o1_mf_s_\d{9,10}_[a-z0-9]{8}_\.bkp comment=NONE\nFinished Control File and SPFILE Autobackup at \S+/);
  });

  it('an explicit OFF is no longer the default', () => {
    run('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
    const all = run('SHOW ALL;');
    expect(all).toContain('CONFIGURE CONTROLFILE AUTOBACKUP OFF;\n');
    expect(all).not.toContain('CONFIGURE CONTROLFILE AUTOBACKUP OFF; # default');
  });

  it('CLEAR puts the autobackup back ON', () => {
    run('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
    run('CONFIGURE CONTROLFILE AUTOBACKUP CLEAR;');
    expect(run('SHOW CONTROLFILE AUTOBACKUP;')).toContain('CONFIGURE CONTROLFILE AUTOBACKUP ON; # default');
  });

  it('LIST BACKUP prints the SPFILE lines of the autobackup set before its control file line', () => {
    run('BACKUP DATABASE;');
    expect(run('LIST BACKUP;')).toMatch(/Piece Name: \S+\/autobackup\/\S+\n {2}SPFILE Included: Modification time: \S+\n {2}SPFILE db_unique_name: \w+\n {2}Control File Included: Ckp SCN: \d+ {6}Ckp time: \S+\n/);
  });

  it('LIST BACKUP OF CONTROLFILE keeps the control file line only', () => {
    run('BACKUP DATABASE;');
    const text = run('LIST BACKUP OF CONTROLFILE;');
    expect(text).toContain('Control File Included');
    expect(text).not.toContain('SPFILE Included');
  });

  it('LIST BACKUP OF SPFILE keeps the SPFILE lines only', () => {
    run('BACKUP DATABASE;');
    const text = run('LIST BACKUP OF SPFILE;');
    expect(text).toContain('SPFILE Included');
    expect(text).not.toContain('Control File Included');
  });

  it('the set row pads its completion time to the width of the rule', () => {
    run('BACKUP DATABASE;');
    expect(SET_ROW.exec(run('LIST BACKUP OF DATABASE;'))?.[1]).toHaveLength(15);
  });

  it('the pieces are -rw-r----- in drwxr-x--- directories', () => {
    run('BACKUP DATABASE;');
    const handles = [...run('LIST BACKUP;').matchAll(/Piece Name: (\S+)/g)].map(match => match[1]);
    expect(handles).toHaveLength(2);
    for (const handle of handles) {
      expect(lab.sh(lab.prod, `ls -l ${handle}`), handle).toMatch(/^-rw-r----- 1 oracle oinstall /m);
      expect(lab.sh(lab.prod, `ls -ld ${handle.slice(0, handle.lastIndexOf('/'))}`), handle).toMatch(/^drwxr-x--- \d+ oracle oinstall /m);
    }
  });

  it('WITNESS: with the autobackup OFF the control file and SPFILE go into the second set, listed control file first', () => {
    run('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
    const text = run('BACKUP DATABASE;');
    expect(text).toContain('including current control file in backup set\nincluding current SPFILE in backup set');
    expect(text).not.toContain('Autobackup');
    expect(run('LIST BACKUP;')).toMatch(/Control File Included: Ckp SCN: \d+ {6}Ckp time: \S+\n {2}SPFILE Included: Modification time: \S+\n/);
  });
});

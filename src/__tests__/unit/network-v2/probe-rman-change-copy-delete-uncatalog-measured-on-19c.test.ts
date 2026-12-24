/**
 * CHANGE COPY OF DATAFILE|TABLESPACE and CHANGE DATAFILECOPY ALL|TAG ... DELETE|UNCATALOG, measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora, `rman target /` fed through stdin; two datafile copies of USERS tagged PC1 and PC2).
 * UNCATALOG takes no confirmation and opens no channel: `uncataloged datafile copy` + `datafile copy file name=<copy> RECID= STAMP=` per copy, then `Uncataloged n objects`, and the files stay on disk. DELETE lists `List of Datafile
 * Copies` and asks `Do you really want to delete the above objects (enter YES or NO)?` like DELETE COPY. An unknown datafile or tablespace is RMAN-20201/06010 or RMAN-20202/06019 under `failure of uncatalog|delete command`
 * (a channel is allocated for DELETE only); a tag that matches no datafile copy is RMAN-20232; a spec with no copy says `specification does not match any datafile copy in the repository`. After the copies are gone LIST COPY
 * prints the three `specification does not match` lines and no table header (the simulator printed the empty header). The simulator answered `unknown command` to the CHANGE forms.
 * Not done: CHANGE ARCHIVELOG ... DELETE|UNCATALOG (the measured database is in NOARCHIVELOG), CHANGE COPY OF CONTROLFILE and the NOPROMPT clause (the real tool read it as the answer to the prompt).
 * Discriminated with git stash on src/terminal: 5 of the 7 cases fall; the two that pass either way are the witness that DELETE COPY still prompts and the control file one, which holds before the fix only because the command was unknown.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;
let run: (line: string) => string;
let ask: (line: string) => { output: string[]; prompt: string };
const QUESTION = 'Do you really want to delete the above objects (enter YES or NO)? ';

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  run = line => created.subShell.processLine(line).output.join('\n');
  ask = line => created.subShell.processLine(line);
  run('BACKUP AS COPY TABLESPACE users TAG pc1;');
  run('BACKUP AS COPY TABLESPACE users TAG pc2;');
});

describe('CHANGE COPY ... DELETE|UNCATALOG', () => {
  it('WITNESS: DELETE COPY still lists and prompts', () => {
    const asked = ask('DELETE COPY OF DATAFILE 4;');
    expect(asked.output.join('\n')).toContain('List of Datafile Copies');
    expect(asked.prompt).toBe(QUESTION);
  });

  it('UNCATALOG takes every copy of the file without a prompt or a channel', () => {
    const text = run('CHANGE COPY OF DATAFILE 4 UNCATALOG;');
    expect(text).not.toContain('allocated channel');
    expect(text).not.toContain('Do you really want');
    expect(text.match(/uncataloged datafile copy\ndatafile copy file name=\S+ RECID=\d+ STAMP=\d+/g)).toHaveLength(2);
    expect(text).toContain('Uncataloged 2 objects');
  });

  it('LIST COPY afterwards prints the three notices and no empty table', () => {
    run('CHANGE COPY OF DATAFILE 4 UNCATALOG;');
    const text = run('LIST COPY;');
    expect(text).toContain('specification does not match any datafile copy in the repository');
    expect(text).not.toContain('List of Datafile Copies');
  });

  it('DELETE by tag lists, asks, then deletes', () => {
    const asked = ask('CHANGE DATAFILECOPY TAG pc1 DELETE;');
    const listing = asked.output.join('\n');
    expect(listing).toMatch(/List of Datafile Copies\n=+\n[\s\S]*Tag: PC1/);
    expect(listing).not.toContain('Tag: PC2');
    expect(asked.prompt).toBe(QUESTION);
    expect(run('YES')).toMatch(/deleted datafile copy\ndatafile copy file name=\S+ RECID=\d+ STAMP=\d+\nDeleted 1 objects/);
  });

  it('an unknown tag is RMAN-20232 and an unknown target RMAN-20201', () => {
    expect(run('CHANGE DATAFILECOPY TAG zz UNCATALOG;')).toMatch(/RMAN-03002: failure of uncatalog command at \S+ \S+\nRMAN-20232: tag does not match any datafile copy in the recovery catalog$/);
    expect(run('CHANGE DATAFILECOPY TAG zz DELETE;')).toMatch(/^released channel: ORA_DISK_1\nallocated channel: ORA_DISK_1\nchannel ORA_DISK_1: SID=\d+ device type=DISK\n[\s\S]*RMAN-03002: failure of delete command at \S+ \S+\nRMAN-20232/);
    expect(run('CHANGE COPY OF DATAFILE 999 UNCATALOG;')).toMatch(/RMAN-03002: failure of uncatalog command at \S+ \S+\nRMAN-20201: datafile not found in the recovery catalog\nRMAN-06010: error while looking up datafile: 999$/);
    expect(run('CHANGE COPY OF TABLESPACE nope DELETE;')).toMatch(/RMAN-03002: failure of delete command at \S+ \S+\nRMAN-20202: Tablespace not found in the recovery catalog\nRMAN-06019: could not translate tablespace name "NOPE"$/);
  });

  it('nothing to uncatalog says so without a channel', () => {
    run('CHANGE DATAFILECOPY ALL UNCATALOG;');
    const text = run('CHANGE COPY OF DATAFILE 4 UNCATALOG;');
    expect(text).toContain('specification does not match any datafile copy in the repository');
    expect(text).not.toContain('channel');
  });

  it('DATAFILECOPY ALL leaves control file copies alone', () => {
    run('BACKUP AS COPY CURRENT CONTROLFILE;');
    run('CHANGE DATAFILECOPY ALL UNCATALOG;');
    expect(run('LIST COPY;')).toContain('List of Control File Copies');
  });
});

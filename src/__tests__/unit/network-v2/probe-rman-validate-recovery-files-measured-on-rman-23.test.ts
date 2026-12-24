/**
 * VALIDATE forms measured on RMAN 23.26.4 (container ora, 16 forms): with an empty repository `validate archivelog all` ends with `specification does not match any archived log in the repository`
 * + `validate cancelled because there are no files to validate`; `validate recovery area` adds the datafile copy and backup set notices; `validate recovery files` prints the archived log and datafile copy
 * notices and RMAN-06917 (a plain line, no stack); `validate copy of database` lists `no copy of datafile N found` for every datafile and stops with RMAN-06587; `validate controlfilecopy all` is
 * RMAN-20220 without a copy and, with one, a `List of Datafile Copies` row for file 0 (blocks of 16 KB, High SCN 0) under `input control file copy name=`; `validate database root` lists the root
 * datafiles like `validate database`; `validate controlfilecopy tag x` and `validate copy of controlfile` are syntax errors at columns 26 and 18. The simulator answered `unknown command` to all of them.
 * With archived logs, datafile copies or backup sets present the output of the recovery area forms was not measured: the simulator keeps answering `unknown command` there rather than guess.
 * Not built: `validate datafile n section size`, `validate controlfilecopy 'name'`, `validate pluggable database`.
 * Discriminated with git stash on src/terminal: 7 of the 8 cases fall; the witness (plain VALIDATE DATABASE) passes either way.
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

const NO_LOG = 'specification does not match any archived log in the repository';
const NO_COPY = 'specification does not match any datafile copy in the repository';

describe('VALIDATE of recovery files and copies', () => {
  it('ARCHIVELOG ALL with no log is cancelled', () => {
    expect(run('VALIDATE ARCHIVELOG ALL;')).toContain(`${NO_LOG}\nvalidate cancelled because there are no files to validate\nFinished validate`);
  });

  it('RECOVERY AREA adds the datafile copy and backup set notices', () => {
    expect(run('VALIDATE RECOVERY AREA;')).toContain(`${NO_LOG}\n${NO_COPY}\nspecification does not match any backup set in the repository\nvalidate cancelled because there are no files to validate`);
  });

  it('RECOVERY FILES ends with RMAN-06917 as a plain line', () => {
    const out = run('VALIDATE RECOVERY FILES;');
    expect(out).toContain(`${NO_LOG}\n${NO_COPY}\nRMAN-06917: skipping backup sets; RECOVERY FILES, RECOVERY AREA or DB_RECOVERY_FILE_DEST option cannot validate backup set\nFinished validate`);
    expect(out).not.toContain('ERROR MESSAGE STACK');
  });

  it('COPY OF DATABASE names every datafile without a copy and stops with RMAN-06587', () => {
    const out = run('VALIDATE COPY OF DATABASE;');
    expect(out).toContain('no copy of datafile 1 found\nno copy of datafile 2 found');
    expect(out).toContain('RMAN-06587: one or more datafile copies were not found');
  });

  it('CONTROLFILECOPY ALL is RMAN-20220 without a copy and a file 0 row with one', () => {
    expect(run('VALIDATE CONTROLFILECOPY ALL;')).toContain('RMAN-20220: control file copy not found in the repository');
    run('BACKUP AS COPY CURRENT CONTROLFILE TAG CFV1;');
    const out = run('VALIDATE CONTROLFILECOPY ALL;');
    expect(out).toMatch(/input control file copy name=\S+\nchannel ORA_DISK_1: validation complete/);
    expect(out).toMatch(/List of Datafile Copies\n=+\nFile Status Marked Corrupt Empty Blocks Blocks Examined High SCN\n-+[^\n]*\n0    OK     0              0            \d+ +0 /);
  });

  it('DATABASE ROOT validates the same files as DATABASE', () => {
    const files = (out: string): string[] => out.split('\n').filter(line => line.startsWith('input datafile'));
    expect(files(run('VALIDATE DATABASE ROOT;'))).toEqual(files(run('VALIDATE DATABASE;')));
    expect(files(run('VALIDATE DATABASE ROOT;')).length).toBeGreaterThan(1);
  });

  it('CONTROLFILECOPY TAG and COPY OF CONTROLFILE are syntax errors at the keyword', () => {
    const tag = run('VALIDATE CONTROLFILECOPY TAG CFV1;');
    expect(tag).toContain('found "tag": expecting one of: "all, like, double-quoted-string, single-quoted-string"');
    expect(tag).toContain('at line 1 column 26 file: standard input');
    const copy = run('VALIDATE COPY OF CONTROLFILE;');
    expect(copy).toContain('found "controlfile": expecting one of: "application, database, database root, datafile, pluggable, tablespace"');
    expect(copy).toContain('at line 1 column 18 file: standard input');
  });

  it('WITNESS: a plain VALIDATE DATABASE lists the datafiles', () => {
    expect(run('VALIDATE DATABASE;')).toContain('List of Datafiles');
  });
});

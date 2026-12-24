/**
 * VALIDATE DATAFILE n SECTION SIZE measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora_scratch, datafiles 7 (896 blocks) and 11, 12 forms): a datafile larger than the section is validated in
 * sections of size/8 KB blocks (floor: `100k` gives 12), each one a full `starting validation of datafile` / `specifying datafile(s) for validation` / `input datafile` /
 * `validating blocks a through b` / `validation complete` block, then ONE `List of Datafiles` whose Blocks Examined (and Other) lose one block per section after the first (7 sections: 890
 * for 896; 2 sections: 895); a section as large as the file, `section size 0` and several files give the ordinary output. Syntax: `section size;` expects "integer, " at the semicolon,
 * `section 1m` is `found "integer": expecting one of: "size"` at the number, `section size 1x` names the bad identifier x with the 14 words that may follow, and
 * `validate check logical datafile n section ...` is refused at `section` (block, include, plus, comma, ;). The simulator answered `unknown command`.
 * Not built: SECTION SIZE on VALIDATE DATABASE/TABLESPACE, with several datafiles (the real tool validates each whole), with SKIP, and what follows a valid size (`1m foo`).
 * Discriminated with git stash on src/terminal: all 6 cases fall (`unknown command` for the valid forms, a generic refusal for the syntax errors); no case passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  const lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT']) lab.sql(lab.prod, statement);
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

describe('VALIDATE DATAFILE ... SECTION SIZE', () => {
  it('validates the file in sections, each announced as its own block', () => {
    const out = run('VALIDATE DATAFILE 4 SECTION SIZE 40M;');
    expect(out.match(/channel ORA_DISK_1: starting validation of datafile/g)?.length).toBe(3);
    expect(out).toMatch(/validating blocks 1 through 5120\nchannel ORA_DISK_1: validation complete, elapsed time: 00:00:01\nchannel ORA_DISK_1: starting validation of datafile\nchannel ORA_DISK_1: specifying datafile\(s\) for validation\ninput datafile file number=00004 [^\n]+\nvalidating blocks 5121 through 10240/);
    expect(out).toContain('validating blocks 10241 through 12800');
    expect(out.match(/List of Datafiles/g)?.length).toBe(1);
  });

  it('loses one examined block per section after the first', () => {
    expect(run('VALIDATE DATAFILE 4 SECTION SIZE 40M;')).toMatch(/\n4 +OK +0 +\d+ +12798 /);
    expect(run('VALIDATE DATAFILE 4 SECTION SIZE 50M;')).toMatch(/\n4 +OK +0 +\d+ +12799 /);
  });

  it('cuts a size that is not a whole number of blocks down', () => {
    const out = run('VALIDATE DATAFILE 4 SECTION SIZE 100K;');
    expect(out).toContain('validating blocks 1 through 12\n');
    expect(out).toContain('validating blocks 13 through 24\n');
  });

  it('a section as large as the file, or 0, is the ordinary output', () => {
    for (const size of ['500M', '0']) {
      const out = run(`VALIDATE DATAFILE 4 SECTION SIZE ${size};`);
      expect(out, size).not.toContain('validating blocks');
      expect(out, size).toMatch(/\n4 +OK +0 +\d+ +12800 /);
    }
  });

  it('refuses the clause without a number, with the unit glued to a letter and glued to SECTION', () => {
    expect(run('VALIDATE DATAFILE 4 SECTION SIZE;')).toMatch(/RMAN-01009: syntax error: found ";": expecting one of: "integer, "\nRMAN-01007: at line 1 column 33 file: standard input/);
    expect(run('VALIDATE DATAFILE 4 SECTION 1M;')).toMatch(/RMAN-01009: syntax error: found "integer": expecting one of: "size"\nRMAN-01007: at line 1 column 29 /);
    expect(run('VALIDATE DATAFILE 4 SECTION SIZE 1X;')).toMatch(/found "identifier": expecting one of: "check, device, from, g, k, mirror, m, noexclude, nonlogged, section, skipoffline, skip readonly, skipinaccessible, ;"\nRMAN-01008: the bad identifier was: X\nRMAN-01007: at line 1 column 35 /);
  });

  it('CHECK LOGICAL does not take the clause', () => {
    expect(run('VALIDATE CHECK LOGICAL DATAFILE 4 SECTION SIZE 4M;')).toMatch(/found "section": expecting one of: "block, include, plus, comma, ;"\nRMAN-01007: at line 1 column 35 /);
  });
});

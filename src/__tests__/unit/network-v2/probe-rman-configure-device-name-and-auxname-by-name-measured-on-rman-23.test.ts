/**
 * CONFIGURE forms measured on RMAN 23.26.4 (container ora, error stacks only; the auxname of a file that exists was not typed there, the simulator applies it to the file found):
 * - `configure device type foo;` takes `foo` as a device name and stops at the `;` (RMAN-01009 found ";": expecting one of: "backup, clear, parallelism, sparse", column 26), where the simulator said
 *   `unrecognized CONFIGURE clause`, a wording the real tool never prints;
 * - `show default device type to disk;` stops at `to` (found "to": expecting one of: "for, ;", column 26) and the echoed statement keeps the token that follows, `disk;`;
 * - `configure auxname for datafile 'x' clear;` looks the file up by name, a relative name resolved under <home>/dbs: RMAN-03002 `failure of configure command at <time>` and RMAN-06010
 *   `error while looking up datafile: <home>/dbs/x` (no RMAN-20201 line, unlike the numeric form).
 * Discriminated with git stash on src/terminal: 3 of the 4 cases fall; the witness (the numeric unknown datafile keeps its RMAN-20201 stack) passes either way.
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
});

describe('CONFIGURE and SHOW syntax', () => {
  it('reads an unknown device type as a name', () => {
    const out = run('configure device type foo;');
    expect(out).toContain('RMAN-01009: syntax error: found ";": expecting one of: "backup, clear, parallelism, sparse"');
    expect(out).toContain('RMAN-01007: at line 1 column 26 file: standard input');
    expect(out).not.toContain('unrecognized CONFIGURE clause');
  });

  it('echoes the token after `to` for show default device type', () => {
    const out = lab.prod.executeShellCommandSync("printf 'set echo on;\\nshow default device type to disk;\\n' | rman target /");
    expect(out).toContain('RMAN> show default device type to disk;');
    expect(out).toContain('found "to": expecting one of: "for, ;"');
  });

  it('looks a datafile up by name for AUXNAME', () => {
    const out = run("configure auxname for datafile 'x' clear;");
    expect(out).toMatch(/RMAN-03002: failure of configure command at \d\d\/\d\d\/\d{4}/);
    expect(out).toMatch(/RMAN-06010: error while looking up datafile: \S+\/dbs\/x/);
    expect(out).not.toContain('RMAN-20201');
  });

  it('witness: the numeric form of an unknown datafile keeps its stack', () => {
    const out = run('configure auxname for datafile 99 clear;');
    expect(out).toContain('RMAN-20201');
    expect(out).toContain('RMAN-06010: error while looking up datafile: 99');
  });
});

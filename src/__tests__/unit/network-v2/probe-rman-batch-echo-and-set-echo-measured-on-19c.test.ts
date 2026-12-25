/**
 * Batch input echo and SET ECHO measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora; stdin, cmdfile=; 9 forms).
 * RMAN 19c, the release the simulator announces, starts with the echo OFF (probe-rman-piped-input-echo-measured-on-19c); the cases below turn it on first, as their capture had it.
 * With a non-terminal stdin RMAN echoes `RMAN> <command>` before each command (two blank lines after a normal output while the echo is on, one after an error stack or while it is off), a syntax error echoes the text read up to and including the
 * offending token and the whitespace after it (`RMAN> listt ` for `listt backup;`, `RMAN> catalog;` for `catalog;`), the end of the input prints a bare `RMAN> `, a blank line and `Recovery Manager complete.`.
 * `set echo off;` prints `echo set off` and from then on only the bare `RMAN> ` prompt is printed for each command; `set echo on;` typed while off prints a bare prompt and `echo set on`. With
 * `cmdfile=<file>` (or `@file`) the whole file is echoed once, up front, as `RMAN> <line 1>`, `2> <line 2>` ... and a final empty `n> `, and each command's output follows after a blank line, with no per-command prompt.
 * `@file` in piped input prints `RMAN> @file`, then each command of the file after the prompt with one blank line between them, ALWAYS echoed and spaced that way whatever SET ECHO says,
 * then `RMAN> **end-of-file**`, a blank, and the input resumes with the echo state the file left. The simulator echoed nothing in batch mode, ended the input without the closing lines and refused SET ECHO (`unknown command`).
 * Discriminated with git stash on src/terminal and src/network: 6 of the first 8 cases fall; the `@file` case, added with its change, falls alone before it; the two witnesses (the command output is still printed with the echo off, the banner is unchanged) pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const batch = (lines: string[]): string => lab.prod.executeShellCommandSync(`printf '${lines.join('\\n')}\\n' | rman target /`);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
});

describe('stdin batch', () => {
  it('echoes each command after the prompt and ends with the closing lines', () => {
    const out = batch(['set echo on;', 'show retention policy;']);
    expect(out).toMatch(/connected to target database: \w+ \(DBID=\d+\)\n\nRMAN> \necho set on\n\n\nRMAN> show retention policy;\n/);
    expect(out).toMatch(/CONFIGURE RETENTION POLICY TO REDUNDANCY 1;[^\n]*\n\n\nRMAN> \n\nRecovery Manager complete\.\s*$/);
  });

  it('an explicit exit is echoed and followed by the closing line', () => {
    expect(batch(['set echo on;', 'show retention policy;', 'exit;'])).toMatch(/\n\n\nRMAN> exit;\n\nRecovery Manager complete\.\s*$/);
  });

  it('a syntax error echoes the text up to the offending token', () => {
    const out = batch(['set echo on;', 'listt backup;', 'catalog;']);
    expect(out).toContain('\nRMAN> listt \nRMAN-00571');
    expect(out).toMatch(/RMAN-01007: at line 1 column 1 file: standard input\n\nRMAN> catalog;\nRMAN-00571/);
  });

  it('SET ECHO OFF stops the echo, SET ECHO ON brings it back', () => {
    const out = batch(['set echo on;', 'set echo off;', 'show retention policy;', 'set echo on;', 'show retention policy;']);
    expect(out).toMatch(/RMAN> set echo off;\necho set off\n\nRMAN> \n[\s\S]*REDUNDANCY 1;[^\n]*\n\nRMAN> \necho set on\n\n\nRMAN> show retention policy;\n/);
  });

  it('WITNESS: the command output is still printed with the echo off', () => {
    expect(batch(['set echo off;', 'show retention policy;'])).toContain('CONFIGURE RETENTION POLICY TO REDUNDANCY 1;');
  });
});

describe('@file in piped input', () => {
  it('echoes the file commands with the prompt, ends with **end-of-file** and gives the echo state back', () => {
    lab.prod.executeShellCommandSync("printf 'set echo on;\\nshow retention policy;\\nset echo off;\\nshow retention policy;\\n' > /tmp/inc.rman");
    const out = batch(['@/tmp/inc.rman', 'show retention policy;']);
    expect(out).toMatch(/RMAN> \nRMAN> set echo on;\necho set on\n\nRMAN> show retention policy;\n/);
    expect(out).toMatch(/RMAN> set echo off;\necho set off\n\nRMAN> show retention policy;\n[\s\S]*REDUNDANCY 1;[^\n]*\n\nRMAN> \*\*end-of-file\*\*\n\nRMAN> \n[\s\S]*REDUNDANCY 1;/);
  });
});

describe('cmdfile', () => {
  const script = ['set echo on;', 'show retention policy;', 'set echo off;', 'show retention policy;'];
  const run = (): string => {
    lab.prod.executeShellCommandSync(`printf '${script.join('\\n')}\\n' > /tmp/echo.rman`);
    return lab.prod.executeShellCommandSync('rman target / cmdfile=/tmp/echo.rman');
  };

  it('echoes the whole file once with numbered continuation prompts', () => {
    expect(run()).toMatch(/\n\nRMAN> set echo on;\n2> show retention policy;\n3> set echo off;\n4> show retention policy;\n5> \necho set on\n/);
  });

  it('prints no per-command prompt and closes with the blank line and the closing line', () => {
    const out = run();
    expect(out.split('\n').filter(line => line.startsWith('RMAN> ')).length).toBe(1);
    expect(out).toMatch(/echo set off\n\n[\s\S]*REDUNDANCY 1;[^\n]*\n\nRecovery Manager complete\.\s*$/);
  });

  it('WITNESS: the banner is unchanged', () => {
    expect(run()).toMatch(/^\nRecovery Manager: Release [\d.]+ - Production on /);
  });
});

describe('@file typed in the interactive sub-shell', () => {
  it('runs the file with the same echo layout and ends with **end-of-file**', () => {
    lab.prod.executeShellCommandSync("printf 'show retention policy;\\nset echo off;\\nshow retention policy;\\n' > /tmp/inter.rman");
    const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
    const out = shell.processLine('@/tmp/inter.rman').output.join('\n');
    expect(out).toMatch(/^RMAN> show retention policy;\n[\s\S]*REDUNDANCY 1;[^\n]*\n\nRMAN> set echo off;\necho set off\n\nRMAN> show retention policy;\n[\s\S]*REDUNDANCY 1;[^\n]*\n\nRMAN> \*\*end-of-file\*\*$/);
    expect(shell.echoesCommands).toBe(false);
  });
});

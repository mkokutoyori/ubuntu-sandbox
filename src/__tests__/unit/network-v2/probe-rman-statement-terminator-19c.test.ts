/**
 * How the RMAN 19.3 client cuts its input into statements, measured on the 19.3.0.0.0 container o19c (`rman target /` through stdin and through a pty, non-CDB).
 * A statement runs when its `;` is read: `show default device type` alone prints nothing and the next prompt is `2> ` (a pty shows `RMAN> show default device type`, `2> ;`),
 * and a blank line inside a pending statement counts (`show`, ``, `default device type`, `;` prompts `2> `, `3> `, `4> `), while a blank line with nothing pending prompts `RMAN> ` again.
 * STARTUP, SHUTDOWN, CONNECT, SPOOL, SET ECHO, SET DBID, DEBUG, EXIT, QUIT and `@file` run at the end of their line without `;`; HOST, SQL, LIST, ALTER DATABASE, PRINT SCRIPT,
 * RESYNC and RELEASE CHANNEL wait for it. Two statements on one line both run (`show retention policy; show default device type;`), and `show default device type; exit` runs
 * the SHOW then leaves. Text left after a `;` starts the next statement on "line 0": `show default device type; list` then `foo;` reports `RMAN-01007: at line 1 column 1`,
 * and the next prompt after such a line is `RMAN> `. Inside `run {` the lines are numbered `2> `, `3> `. Input that ends with a statement pending prints the prompts on one line
 * (`RMAN> 2> `), then the stack `found "exit": expecting one of: "<what may follow>"` and `RMAN-01007: at line 0 column 0 file: `, two blank lines and `Recovery Manager complete.`
 * The expected-token list printed there comes from the stray-word lists already measured for `<statement> foo bar baz;` (the parser expects the same tokens whichever word
 * comes next); a statement the battery never measured falls back to `;`.
 * The simulator ran every line as a whole statement with or without `;`, prompted `RMAN> ` on every line of a block and of a pending statement, refused two statements on one line,
 * and dropped the blank lines of piped input.
 * STARTUP on an open database answers `database is already started` (captures K11, K13, L5) where the simulator started the instance again and printed ORA-01081.
 * Discriminated with git stash on src/terminal and src/network: 11 of the 13 cases fall; the two that pass either way are the witness (a terminated statement on one line)
 * and EXIT without `;` (non-regression: it ran at the end of its line before).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;
let shell: ReactiveRmanSubShell;
const type = (line: string): { readonly text: string; readonly prompt: string; readonly exit: boolean } => {
  const result = shell.processLine(line);
  return { text: result.output.join('\n'), prompt: shell.getPrompt(), exit: result.exit };
};
const batch = (lines: string[]): string => lab.prod.executeShellCommandSync(`printf '${lines.join('\\n')}\\n' | rman target /`);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
});

describe('RMAN 19.3 reads a statement up to its semicolon', () => {
  it('witness: a statement ended by ; on its line runs at once', () => {
    const typed = type('show default device type;');
    expect(typed.text).toContain('CONFIGURE DEFAULT DEVICE TYPE TO DISK; # default');
    expect(typed.prompt).toBe('RMAN> ');
  });

  it('a statement without ; waits for it on a numbered continuation line', () => {
    const first = type('show default device type');
    expect(first.text).toBe('');
    expect(first.prompt).toBe('2> ');
    const second = type(';');
    expect(second.text).toContain('CONFIGURE DEFAULT DEVICE TYPE TO DISK; # default');
    expect(second.prompt).toBe('RMAN> ');
  });

  it('a blank line counts inside a pending statement, not outside one', () => {
    expect(type('').prompt).toBe('RMAN> ');
    expect(type('show').prompt).toBe('2> ');
    expect(type('').prompt).toBe('3> ');
    expect(type('default device type').prompt).toBe('4> ');
    expect(type(';').text).toContain('CONFIGURE DEFAULT DEVICE TYPE TO DISK; # default');
  });

  it('STARTUP runs at the end of its line without ;', () => {
    const typed = type('startup');
    expect(typed.text).toContain('database is already started');
    expect(typed.prompt).toBe('RMAN> ');
  });

  it('EXIT leaves without ;', () => {
    expect(type('exit').exit).toBe(true);
  });

  it('HOST waits for its ;', () => {
    expect(type('host').prompt).toBe('2> ');
  });

  it('two statements on one line both run', () => {
    const text = type('show retention policy; show default device type;').text;
    expect(text).toContain('CONFIGURE RETENTION POLICY TO REDUNDANCY 1; # default');
    expect(text).toContain('CONFIGURE DEFAULT DEVICE TYPE TO DISK; # default');
  });

  it('a line command after a ; runs at the end of the line', () => {
    const typed = type('show default device type; exit');
    expect(typed.text).toContain('CONFIGURE DEFAULT DEVICE TYPE TO DISK; # default');
    expect(typed.exit).toBe(true);
  });

  it('text left after a ; starts on line 0, so the next line is line 1', () => {
    const first = type('show default device type; list');
    expect(first.text).toContain('CONFIGURE DEFAULT DEVICE TYPE TO DISK; # default');
    expect(first.prompt).toBe('RMAN> ');
    const second = type('foo;').text;
    expect(second).toContain('RMAN-01008: the bad identifier was: foo');
    expect(second).toContain('RMAN-01007: at line 1 column 1 file: standard input');
  });

  it('numbers the lines of a RUN block', () => {
    expect(type('run {').prompt).toBe('2> ');
    expect(type('show default device type;').prompt).toBe('3> ');
    const closing = type('}');
    expect(closing.text).toContain('CONFIGURE DEFAULT DEVICE TYPE TO DISK; # default');
    expect(closing.prompt).toBe('RMAN> ');
  });

  it('piped input prints the continuation prompts on the prompt line', () => {
    const out = batch(['set echo off;', 'show', '', 'default device type', ';']);
    expect(out).toMatch(/\nRMAN> 2> 3> 4> \nusing target database control file instead of recovery catalog\n/);
  });

  it('with SET ECHO ON each continuation line is echoed after its prompt', () => {
    const out = batch(['set echo on;', 'show', 'default device type', ';']);
    expect(out).toMatch(/\nRMAN> show\n2> default device type\n3> ;\nusing target database control file instead of recovery catalog\n/);
  });

  it('piped input that ends inside a statement prints the end-of-input stack', () => {
    const out = batch(['set echo off;', 'show default device type']);
    expect(out).toMatch(/\nRMAN> 2> \nRMAN-00571: =+\nRMAN-00569: =+ ERROR MESSAGE STACK FOLLOWS =+\nRMAN-00571: =+\nRMAN-00558: error encountered while parsing input commands\nRMAN-01009: syntax error: found "exit": expecting one of: "[^"]*"\nRMAN-01007: at line 0 column 0 file: \n\n\nRecovery Manager complete\.$/);
  });
});

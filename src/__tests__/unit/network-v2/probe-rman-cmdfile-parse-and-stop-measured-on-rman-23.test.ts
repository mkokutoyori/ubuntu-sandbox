/**
 * RMAN cmdfile semantics measured on RMAN 23.26.4 (container ora; files run with `rman target / cmdfile=<file>` and with `rman target / < <file>`).
 * A cmdfile is parsed before it runs: a syntax error on ANY line prints the lines up to the failing one (`RMAN> a;` then `2> b;`, the failing line cut after the bad token and the whitespace or semicolon that
 * follows it), then the stack with `at line N column C file: <name as typed>`, and NOTHING of the file executes, the valid statements before the error included; blank lines are numbered and echoed (`2> `).
 * A valid file echoes every line then `N+1> ` and runs the statements in order; the first RUNTIME failure (RMAN-03002 ...) ends the run: the statements after it do not execute. Fed on stdin
 * (`< file`) each statement runs as it is read and the run goes on after an error; the echo of a statement refused at its last word ends with the semicolon (`RMAN> show all foo;`).
 * The simulator ran every statement of a cmdfile, reported `line 1 ... file: standard input`, dropped blank lines from the numbering and, on stdin, cut the echo before the semicolon.
 * Discriminated with git stash on src/terminal and src/network: 6 of the 8 cases fall; the witnesses (a valid file with blank lines still runs everything, stdin goes on after an error) pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;

const RETENTION = 'CONFIGURE RETENTION POLICY TO REDUNDANCY 1;';
const OPTIMIZATION = 'CONFIGURE BACKUP OPTIMIZATION OFF;';

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
});

const write = (name: string, content: string): void => { lab.sh(lab.prod, `printf '${content.replace(/\n/g, '\\n')}' > /tmp/${name}`); };
const cmdfile = (name: string): string => lab.sh(lab.prod, `rman target / cmdfile=/tmp/${name}`);

describe('rman cmdfile', () => {
  it('refuses a syntax error on line 2 before running anything', () => {
    write('t3.rman', 'show retention policy;\nshow all foo;\nshow backup optimization;\n');
    const out = cmdfile('t3.rman');
    expect(out).toMatch(/RMAN> show retention policy;\n2> show all foo;\nRMAN-00571/);
    expect(out).toContain('RMAN-01007: at line 2 column 10 file: /tmp/t3.rman');
    expect(out).not.toContain('3> ');
    expect(out).not.toContain(RETENTION);
    expect(out).not.toContain(OPTIMIZATION);
    expect(out.trimEnd().endsWith('Recovery Manager complete.')).toBe(true);
  });

  it('numbers the failing line when the error is on the last line', () => {
    write('t5.rman', 'show retention policy;\nshow backup optimization;\nshow all foo;\n');
    const out = cmdfile('t5.rman');
    expect(out).toMatch(/RMAN> show retention policy;\n2> show backup optimization;\n3> show all foo;\nRMAN-00571/);
    expect(out).toContain('at line 3 column 10 file: /tmp/t5.rman');
    expect(out).not.toContain(RETENTION);
  });

  it('counts the blank lines and cuts the failing line after the bad token', () => {
    write('t6.rman', 'show retention policy;\n\nshow backup optimization;\nshow foo bar;\nshow all;\n');
    const out = cmdfile('t6.rman');
    expect(out).toMatch(/RMAN> show retention policy;\n2> \n3> show backup optimization;\n4> show foo \nRMAN-00571/);
    expect(out).toContain('at line 4 column 6 file: /tmp/t6.rman');
    expect(out).not.toContain('5> ');
  });

  it('echoes the blank lines of a valid file and runs every statement', () => {
    write('t7.rman', 'show retention policy;\n\nshow backup optimization;\n');
    const out = cmdfile('t7.rman');
    expect(out).toMatch(/RMAN> show retention policy;\n2> \n3> show backup optimization;\n4> \n/);
    expect(out).toContain(RETENTION.replace(';', '; # default'));
    expect(out).toContain(OPTIMIZATION.replace(';', '; # default'));
  });

  it('stops at the first runtime failure', () => {
    write('t4.rman', 'show retention policy;\nlist backup of tablespace nosuch;\nshow backup optimization;\n');
    const out = cmdfile('t4.rman');
    expect(out).toContain('RMAN-06019: could not translate tablespace name "NOSUCH"');
    expect(out).toContain('CONFIGURE RETENTION POLICY TO REDUNDANCY 1;');
    expect(out).not.toContain('CONFIGURE BACKUP OPTIMIZATION');
    expect(out.trimEnd().endsWith('Recovery Manager complete.')).toBe(true);
  });

  it('ends the echo of a statement refused at its last word with the semicolon on stdin', () => {
    write('t5.rman', 'set echo on;\nshow retention policy;\nshow all foo;\nshow backup optimization;\n');
    const out = lab.sh(lab.prod, 'rman target / < /tmp/t5.rman');
    expect(out).toContain('RMAN> show all foo;\nRMAN-00571');
    expect(out).toContain('at line 1 column 10 file: standard input');
  });

  it('keeps running the following statements on stdin after an error (witness)', () => {
    write('t5.rman', 'show retention policy;\nshow all foo;\nshow backup optimization;\n');
    const out = lab.sh(lab.prod, 'rman target / < /tmp/t5.rman');
    expect(out).toContain('CONFIGURE RETENTION POLICY TO REDUNDANCY 1;');
    expect(out).toContain('CONFIGURE BACKUP OPTIMIZATION OFF;');
  });

  it('runs a cmdfile whose statements all parse, a CONNECT included', () => {
    write('t8.rman', 'CONNECT TARGET /;\nSPOOL LOG TO /tmp/t8.log;\nshow retention policy;\nSPOOL LOG OFF;\n');
    const out = lab.sh(lab.prod, 'rman cmdfile=/tmp/t8.rman');
    expect(out).not.toContain('RMAN-01009');
    expect(out).toContain('CONFIGURE RETENTION POLICY TO REDUNDANCY 1;');
  });
});

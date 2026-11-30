/**
 * Measured on RMAN 23.26.4 (docker exec ora, rman target / < script):
 * - EXECUTE SCRIPT outside a RUN block is refused by the parser: RMAN-00558, RMAN-01009 `syntax error: found "execute": expecting one of: "allocate, alter, ..."`
 *   (the list is the one of 23.26, the 19c list is not reachable) and RMAN-01007 (the simulator answered RMAN-06002 as if the command had been understood);
 * - `--` is not a comment: a line that starts with it stops with RMAN-00558, RMAN-01006 `error signaled during parse` and RMAN-02001 `unrecognized punctuation
 *   symbol "-"` (the simulator said `found: unknown command: -- comment`), and after a command the command runs first, then the same stack is printed;
 * - `#` is the comment, and a statement after the failed one still runs.
 * Discriminated with `git stash push -- src/terminal`: 5 of the 6 cases fall (the last one too, the stack text being new). WITNESS that passes either way:
 * the `#` comment.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
});

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));

describe('RMAN parse errors measured on 23.26', () => {
  it('EXECUTE SCRIPT outside RUN is a syntax error with the expecting-one-of list', () => {
    const out = rman('EXECUTE SCRIPT a;');
    expect(out).toContain('RMAN-01009: syntax error: found "execute": expecting one of: "allocate, alter, analyze,');
    expect(out).toContain('RMAN-01007: at line 1 column 1 file: standard input');
    expect(out).not.toContain('RMAN-06002');
  });

  it('a line that starts with -- stops with RMAN-01006 and RMAN-02001', () => {
    const out = rman('-- comment');
    expect(out).toContain('RMAN-00558: error encountered while parsing input commands');
    expect(out).toContain('RMAN-01006: error signaled during parse');
    expect(out).toContain('RMAN-02001: unrecognized punctuation symbol "-"');
    expect(out).not.toContain('unknown command');
  });

  it('a command followed by -- runs, then the punctuation stack follows', () => {
    const out = rman('SHOW MAXSETSIZE; -- x');
    expect(out).toContain('CONFIGURE MAXSETSIZE TO UNLIMITED; # default');
    expect(out.indexOf('CONFIGURE MAXSETSIZE')).toBeLessThan(out.indexOf('RMAN-02001'));
  });

  it('EXECUTE SCRIPT written GLOBAL is refused the same way', () => {
    expect(rman('EXECUTE GLOBAL SCRIPT a;')).toContain('found "execute": expecting one of');
  });

  it('witness: # is the comment', () => {
    const out = rman('# nothing', 'SHOW MAXSETSIZE; # trailing');
    expect(out).toContain('CONFIGURE MAXSETSIZE TO UNLIMITED; # default');
    expect(out).not.toContain('RMAN-02001');
  });

  it('witness: the command that follows a refused line still runs', () => {
    const out = rman('-- comment', 'SHOW MAXSETSIZE;');
    expect(out).toContain('RMAN-02001');
    expect(out).toContain('CONFIGURE MAXSETSIZE TO UNLIMITED; # default');
  });
});

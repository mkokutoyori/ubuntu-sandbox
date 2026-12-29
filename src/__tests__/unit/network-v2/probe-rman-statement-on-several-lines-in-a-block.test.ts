/**
 * An RMAN statement ends at its semicolon, not at its line, inside RUN { } and CREATE SCRIPT { } as at the prompt: the Backup and Recovery Reference (BACKUP, RUN) writes its blocks that way.
 * Measured on the simulator: each line of a block was read as one command, so `BACKUP ... <newline> PLUS ARCHIVELOG;` ended in RMAN-01009 on PLUS, in a session as in a cmdfile.
 * Discriminated with git stash on src/terminal: 8 of the 10 cases fall. Pass either way: the WITNESS, and the refused word of a one-line statement, whose position does not move.
 * Inferred, not captured: the list of expected words printed when `}` closes the block on an unfinished statement; the position and the code are the only things pinned.
 * The brace on its own line was then reported at the end of the statement of the line before (line 3 column 20 for a brace at line 3 column 1): the two cases on its position fall on that parent; the word refused before the brace
 * passes either way (non-regression).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;
let shell: ReactiveRmanSubShell;
const type = (...lines: string[]): string => lines.flatMap(line => shell.processLine(line).output).join('\n');

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell as ReactiveRmanSubShell;
});

describe('an RMAN statement runs to its semicolon inside a block', () => {
  it('WITNESS: one statement per line runs', () => {
    const out = type('RUN {', "  BACKUP DATAFILE 1 TAG 'witness';", '}');
    expect(out).toContain('tag=WITNESS');
    expect(out).not.toContain('RMAN-00571');
  });

  it('a clause on the next line belongs to the statement', () => {
    const out = type('RUN {', '  BACKUP INCREMENTAL LEVEL 0 DATAFILE 1', '    PLUS ARCHIVELOG;', '}');
    expect(out).not.toContain('RMAN-00571');
    expect(out).toContain('starting incremental level 0 datafile backup set');
    expect(out.match(/specification does not match any archived log/g)).toHaveLength(2);
  });

  it('a comment and an empty line between two clauses are skipped', () => {
    const out = type('RUN {', '  BACKUP DATAFILE 1 # the system file', '', "    TAG 'split'", '  ;', '}');
    expect(out).not.toContain('RMAN-00571');
    expect(out).toContain('tag=SPLIT');
  });

  it('two statements on one line both run', () => {
    const out = type('RUN {', "  BACKUP DATAFILE 1 TAG 'one'; BACKUP DATAFILE 2 TAG 'two';", '}');
    expect(out).toContain('tag=ONE');
    expect(out).toContain('tag=TWO');
  });

  it('a refused word on one line keeps its position', () => {
    expect(type('RUN {', '  FROBNICATE DATABASE;')).toMatch(/RMAN-01008: the bad identifier was: FROBNICATE\nRMAN-01007: at line 2 column 3 file: standard input/);
  });

  it('the line of a refused statement counts the comments and the empty lines', () => {
    expect(type('RUN {', '  # nightly', '  BACKUP DATAFILE 1', '', "    TAG 'a';", '  FROBNICATE', '    DATABASE;')).toMatch(/RMAN-01007: at line 6 column 3 file: standard input/);
  });

  it('a block closed on an unfinished statement is refused at the brace', () => {
    const out = type('RUN {', '  BACKUP DATAFILE 1', '}');
    expect(out).toMatch(/RMAN-01009: syntax error: found "}": expecting one of: /);
    expect(out).toMatch(/RMAN-01007: at line 3 column 1 file: standard input/);
    expect(shell.getPrompt()).toBe('RMAN> ');
  });

  it('the brace is placed where it stands, blank lines and indentation counted', () => {
    expect(type('RUN {', '  BACKUP DATAFILE 1', '', '   }')).toMatch(/RMAN-01007: at line 4 column 4 file: standard input/);
  });

  it('a word refused before the brace keeps its own line', () => {
    expect(type('RUN {', '  BACKUP DATAFILE 1', '    FROBNICATE', '}')).toMatch(/RMAN-01008: the bad identifier was: FROBNICATE\nRMAN-01007: at line 3 column 5 file: standard input/);
  });

  it('a brace may close the block after a statement or before a semicolon', () => {
    expect(type('RUN {', "  BACKUP DATAFILE 1 TAG 'same';}")).toContain('tag=SAME');
    expect(type('RUN {', "  BACKUP DATAFILE 1 TAG 'after';", '};')).toContain('tag=AFTER');
  });

  it('a statement may follow the opening brace', () => {
    expect(type("RUN { BACKUP DATAFILE 1", "  TAG 'opening';", '}')).toContain('tag=OPENING');
  });

  it('a command file run by the shell takes the same block', async () => {
    await lab.prod.executeCommand("printf 'RUN {\\n  BACKUP DATAFILE 1\\n    PLUS ARCHIVELOG;\\n}\\n' > /tmp/two.rman");
    const out = await lab.prod.executeCommand('rman target / cmdfile=/tmp/two.rman');
    expect(out).not.toContain('RMAN-00571');
    expect(out.match(/specification does not match any archived log/g)).toHaveLength(2);
  });
});

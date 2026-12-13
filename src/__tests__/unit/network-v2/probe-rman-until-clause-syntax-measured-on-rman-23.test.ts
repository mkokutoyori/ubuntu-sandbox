/**
 * UNTIL clause syntax errors measured on RMAN 23.26.4 (container ora; 13 forms, all refused at parse time, nothing changes).
 * After `recover|restore database until` the grammar expects `scn, sequence, time` (RECOVER adds `available`); another word is `found "<keyword>"` for a keyword (`cancel`, `available` on RESTORE)
 * or `found "identifier"` + `the bad identifier was: <word>`, at the column of the word. A bare `time` expects `double-quoted-string, single-quoted-string, `, a bare `scn`/`sequence` (and `sequence N thread`)
 * `integer, ` at the `;`, `available` alone `redo`, a bad value after scn/sequence/time is `found "identifier"` at the column of the value.
 * The simulator answered `unsupported RECOVER clause: ...` at column 1 (RECOVER), RMAN-06026 Invalid SCN (`until scn;`), or tried the restore (`restore database until cancel`).
 * Discriminated with git stash on src/terminal: 13 of the 14 cases fall; the witness (`recover database until scn 5` still parses) passes either way.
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

describe('UNTIL clause syntax', () => {
  it.each([
    ['recover database until foo;', 'identifier', 'available, scn, sequence, time', 'foo', 24],
    ['restore database until foo;', 'identifier', 'scn, sequence, time', 'foo', 24],
    ['recover database until cancel;', 'cancel', 'available, scn, sequence, time', undefined, 24],
    ['restore database until cancel;', 'cancel', 'scn, sequence, time', undefined, 24],
    ['restore database until available;', 'available', 'scn, sequence, time', undefined, 24],
    ['recover database until scn abc;', 'identifier', 'integer, ', 'abc', 28],
    ['recover database until time foo;', 'identifier', 'double-quoted-string, single-quoted-string, ', 'foo', 29],
  ])('%s', (line, found, list, bad, column) => {
    const out = run(line);
    expect(out).toContain(`RMAN-01009: syntax error: found "${found}": expecting one of: "${list}"`);
    if (bad !== undefined) expect(out).toContain(`RMAN-01008: the bad identifier was: ${bad}`);
    expect(out).toContain(`RMAN-01007: at line 1 column ${column} file: standard input`);
  });

  it.each([
    ['recover database until time;', 'double-quoted-string, single-quoted-string, ', 28],
    ['restore database until time;', 'double-quoted-string, single-quoted-string, ', 28],
    ['recover database until sequence;', 'integer, ', 32],
    ['restore database until scn;', 'integer, ', 27],
    ['recover database until available;', 'redo', 33],
    ['recover database until sequence 1 thread;', 'integer, ', 41],
  ])('%s', (line, list, column) => {
    const out = run(line);
    expect(out).toContain(`RMAN-01009: syntax error: found ";": expecting one of: "${list}"`);
    expect(out).toContain(`RMAN-01007: at line 1 column ${column} file: standard input`);
  });

  it('still parses a complete bound (witness)', () => {
    expect(run('recover database until scn 5;')).not.toContain('RMAN-01009');
  });
});

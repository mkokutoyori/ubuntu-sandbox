/**
 * LIST ARCHIVELOG <range> <stray word> measured on RMAN 23.26.4 (container ora; 7 ranges, all parse errors, columns included).
 * The words RMAN expects after the range depend on the range: a bare `from sequence N` also offers `high`, `thread` and `until`; `from|until sequence N`, `sequence N` offer `thread`, which disappears once a
 * THREAD clause is typed (`from sequence N until sequence M thread T` ends on the base list: all, backed, completed, device, for, guid, incarnation, like, recoverable, tag, ;); `all`, `like` and
 * `backed up N times to disk` leave only `backed, completed, device, for, guid, like, recoverable, tag, ;`. The simulator printed one list (with `thread`, without `high` and `until`) for every sequence range.
 * Discriminated with git stash on src/terminal: 4 of the 8 cases fall (a bare `from sequence N`, which gains high/until, and the three threaded forms, which lose `thread`); the four others, the
 * witness (ALL keeps its list) included, pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  const lab: RmanLab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

const BASE = ['all', 'backed', 'completed', 'device', 'for', 'guid', 'incarnation', 'like', 'recoverable', 'tag'];
const expecting = (words: string[]): string => `expecting one of: "${words.join(', ')}, ;"`;
const withWords = (extra: string[]): string[] => [...BASE, ...extra].sort();

describe('LIST ARCHIVELOG continuations', () => {
  it.each([
    ['list archivelog from sequence 1 summary;', withWords(['high', 'thread', 'until']), 33],
    ['list archivelog from sequence 1 thread 1 summary;', BASE, 42],
    ['list archivelog from sequence 1 until sequence 5 summary;', withWords(['thread']), 50],
    ['list archivelog from sequence 1 until sequence 5 thread 1 summary;', BASE, 59],
    ['list archivelog until sequence 5 summary;', withWords(['thread']), 34],
    ['list archivelog sequence 5 thread 1 summary;', BASE, 37],
    ['list archivelog sequence 5 summary;', withWords(['thread']), 28],
  ])('%s', (line, words, column) => {
    const out = run(line);
    expect(out).toContain(`found "summary": ${expecting(words)}`);
    expect(out).toContain(`at line 1 column ${column} file: standard input`);
  });

  it('keeps the filter list after ALL (witness)', () => {
    expect(run('list archivelog all summary;')).toContain('expecting one of: "backed, completed, device, for, guid, like, recoverable, tag, ;"');
  });
});

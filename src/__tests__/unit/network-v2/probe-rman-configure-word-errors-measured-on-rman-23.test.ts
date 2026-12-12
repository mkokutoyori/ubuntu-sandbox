/**
 * CONFIGURE syntax errors measured on RMAN 23.26.4 (container ora; 9 forms; every accepted form typed there during the sweep was cleared and `show all` compared identical).
 * A word the grammar does not expect is `found "identifier": expecting one of: "<list>"` + `the bad identifier was: <word>` + the column of the word, with the list of the clause:
 * `controlfile autobackup <w>` clear, format, off, on; `device type disk backup type to <w>` backupset, compressed, copy; `archivelog deletion policy to <w>` applied, backed, none, shipped;
 * `encryption for database <w>` clear, off, on; `maxsetsize to 5x` for, g, k, m, ; (the bad identifier is x); `retention policy to none <w>` for, ;; `configure channel 1 device type disk;` is
 * `found ";"` expecting auxiliary, clear, connect, format, input, maxopenfiles, maxpiecesize, parms, rate, send, to. The simulator answered `unrecognized CONFIGURE clause` (or stored the channel line).
 * Accepted by the real tool and not built (TODO.md): `configure default device type to foo` stores 'FOO', `configure db_unique_name 'x' connect identifier 'y'`, `configure channel ... maxpiecesize 0`
 * (kept as typed), and `configure snapshot controlfile name to ''` is RMAN-03002 + ORA-07202 sltln.
 * Discriminated with git stash on src/terminal: 7 of the 8 cases fall; the witness (`backup optimization maybe`, already measured) passes either way.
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

describe('CONFIGURE word errors', () => {
  it.each([
    ['configure controlfile autobackup maybe;', 'maybe', 'clear, format, off, on', 34],
    ['configure device type disk backup type to foo;', 'foo', 'backupset, compressed, copy', 43],
    ['configure archivelog deletion policy to foo;', 'foo', 'applied, backed, none, shipped', 41],
    ['configure encryption for database maybe;', 'maybe', 'clear, off, on', 35],
    ['configure maxsetsize to 5x;', 'x', 'for, g, k, m, ;', 26],
    ['configure retention policy to none foo;', 'foo', 'for, ;', 36],
  ])('%s', (line, word, list, column) => {
    const out = run(line);
    expect(out).toContain(`RMAN-01009: syntax error: found "identifier": expecting one of: "${list}"`);
    expect(out).toContain(`RMAN-01008: the bad identifier was: ${word}`);
    expect(out).toContain(`RMAN-01007: at line 1 column ${column} file: standard input`);
  });

  it('CONFIGURE CHANNEL 1 DEVICE TYPE DISK is found ";" at the end', () => {
    const out = run('configure channel 1 device type disk;');
    expect(out).toContain('found ";": expecting one of: "auxiliary, clear, connect, format, input, maxopenfiles, maxpiecesize, parms, rate, send, to"');
    expect(out).toContain('column 37');
  });

  it('WITNESS: BACKUP OPTIMIZATION MAYBE keeps its measured error', () => {
    expect(run('configure backup optimization maybe;')).toContain('found "identifier": expecting one of: "clear, off, on"');
  });
});

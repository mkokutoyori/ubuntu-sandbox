/**
 * LIST ARCHIVELOG with a word after the range, measured on RMAN 23.26.4 (container ora, five archived logs; 9 forms).
 * `list archivelog all summary|verbose` is a syntax error (`found "summary": expecting one of: "backed, completed, device, for, guid, like, recoverable, tag, ;"`, at the column of the word) and an unknown
 * word is `found "identifier"` + `the bad identifier was`; after `sequence n` or `from sequence ... until sequence ...` the list also offers `all`, `incarnation` and `thread`; `list expired archivelog all summary`
 * follows the same rule; `list archivelog all device type disk` is RMAN-03002 + RMAN-06142 `DEVICE TYPE cannot be specified with this command`; `list archivelog all like '<pattern>'` lists the logs whose name matches.
 * Not built and left as `unknown command` (output not measurable in this lab): `tag`, `completed after|before`, `recoverable`, `backed up n times to disk` with logs (TODO.md [rman-nocatalog]).
 * The simulator answered `unknown command` to all of these. Discriminated with git stash on src/terminal: 8 of the 9 cases fall; the witness (the plain list of all logs) passes either way.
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
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  for (let index = 0; index < 3; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

const ALL_LIST = 'backed, completed, device, for, guid, like, recoverable, tag, ;';
const RANGE_LIST = 'all, backed, completed, device, for, guid, incarnation, like, recoverable, tag, thread, ;';

describe('a word after the archived log range', () => {
  it.each([
    ['LIST ARCHIVELOG ALL SUMMARY;', 'found "summary"', ALL_LIST, 21],
    ['LIST ARCHIVELOG ALL VERBOSE;', 'found "verbose"', ALL_LIST, 21],
    ['LIST EXPIRED ARCHIVELOG ALL SUMMARY;', 'found "summary"', ALL_LIST, 29],
    ['LIST ARCHIVELOG SEQUENCE 2 SUMMARY;', 'found "summary"', RANGE_LIST, 28],
    ['LIST ARCHIVELOG FROM SEQUENCE 1 UNTIL SEQUENCE 2 SUMMARY;', 'found "summary"', RANGE_LIST, 50],
  ])('%s', (line, found, list, column) => {
    const out = run(line);
    expect(out).toContain(`RMAN-01009: syntax error: ${found}: expecting one of: "${list}"`);
    expect(out).toContain(`RMAN-01007: at line 1 column ${column} file: standard input`);
  });

  it('an unknown word is an identifier with its bad-identifier line', () => {
    const out = run('LIST ARCHIVELOG ALL FOO;');
    expect(out).toMatch(/found "identifier": expecting one of: "[^"]+"\nRMAN-01008: the bad identifier was: FOO\nRMAN-01007: at line 1 column 21/);
  });

  it('DEVICE TYPE is RMAN-06142 after RMAN-03002', () => {
    expect(run('LIST ARCHIVELOG ALL DEVICE TYPE DISK;')).toMatch(/RMAN-03002: failure of list command at [^\n]*\nRMAN-06142: DEVICE TYPE cannot be specified with this command\s*$/);
  });

  it('ALL LIKE keeps the logs whose name matches', () => {
    const out = run("LIST ARCHIVELOG ALL LIKE '%/1_2_1%';");
    expect(out).toMatch(/\n\d+ +1 +2 +A /);
    expect(out).not.toMatch(/\n\d+ +1 +1 +A /);
  });

  it('WITNESS: the plain list names every log', () => {
    expect(run('LIST ARCHIVELOG ALL;')).toMatch(/\n\d+ +1 +1 +A [\s\S]*\n\d+ +1 +3 +A /);
  });
});

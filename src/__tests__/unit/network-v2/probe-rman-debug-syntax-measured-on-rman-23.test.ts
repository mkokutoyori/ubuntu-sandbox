/**
 * DEBUG syntax errors measured on RMAN 23.26.4 (container ora; statements that change nothing).
 * `debug;` is `found ";": expecting one of: "all, duplicate, off, on, recover, restore, resync, sql"` at column 6, `debug zzz;` the same list with
 * `found "identifier"` and RMAN-01008 at column 7, `debug off zzz;` `found "identifier": expecting one of: "newline, ;"` at column 11. The simulator answered
 * `found "identifier"` on the word `debug` itself (RMAN-01008 `the bad identifier was: debug`, command list) for all three.
 * Not built: `debug on` (a fixed trace of about 790 DBGSQL/DBGRCVMAN/DBGMISC lines with clock times that keeps tracing later commands), `debug all`, `debug sql`.
 * Discriminated with git stash on src/terminal: 4 cases fall (the three forms and `debug offset;`, which before named `debug` as the bad identifier); the witness `debug off;` passes either way.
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

const LIST = 'all, duplicate, off, on, recover, restore, resync, sql';

describe('debug syntax', () => {
  it('debug; stops at the semicolon', () => {
    expect(run('debug;')).toMatch(new RegExp(`RMAN-01009: syntax error: found ";": expecting one of: "${LIST}"\\nRMAN-01007: at line 1 column 6 file: standard input`));
  });
  it('debug <word>; is an identifier', () => {
    expect(run('debug zzz;')).toMatch(new RegExp(`found "identifier": expecting one of: "${LIST}"\\nRMAN-01008: the bad identifier was: zzz\\nRMAN-01007: at line 1 column 7 file`));
  });
  it('debug off <word>; expects the end of the statement', () => {
    expect(run('debug off zzz;')).toMatch(/found "identifier": expecting one of: "newline, ;"\nRMAN-01008: the bad identifier was: zzz\nRMAN-01007: at line 1 column 11 file/);
  });
  it('witness: debug off; is accepted', () => {
    expect(run('debug off;')).toBe('Debugging set to level=0[HIGHEST], types=DUPLICATE, IDR, IO, MISC, PLSQL, RECOVERY, RESTORE, RESYNC, RPC, SQL, TSPITR, STBYSYNC');
  });
  it('debug offset; names offset, not debug', () => {
    expect(run('debug offset;')).not.toMatch(/the bad identifier was: debug\b(?!\w)\n/);
  });
});

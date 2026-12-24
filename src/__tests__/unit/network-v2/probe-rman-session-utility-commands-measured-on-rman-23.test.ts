/**
 * Session utility commands measured on RMAN 23.26.4 (container ora; 5 forms).
 * `@<file>` / `@@<file>` of a file that cannot be opened is RMAN-00558 + RMAN-01006 `error signaled during parse` + RMAN-00556 `could not open CMDFILE "<name as typed>"`;
 * `send '<cmd>'` with no channel allocated is RMAN-03002 `failure of send command` + RMAN-06422 `no channels found for SEND command`; `debug off` prints
 * `Debugging set to level=0[HIGHEST], types=DUPLICATE, IDR, IO, MISC, PLSQL, RECOVERY, RESTORE, RESYNC, RPC, SQL, TSPITR, STBYSYNC`; `spool log append` is `found "append": expecting one of: "off, to"` at
 * column 11. The simulator answered `unknown command` or an `identifier` syntax error. Not built: `debug on` (hundreds of trace lines), running an `@file` that exists, `send` with a channel, `spool log to` in
 * piped mode (its garbled output on 23.26.4 was not reproduced).
 * Discriminated with git stash on src/terminal: all 5 cases fall (the unknown word after `spool log` was `unknown command` before and is now the identifier syntax error: no case passes either way).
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

describe('session utility commands', () => {
  it('@ and @@ of a missing file', () => {
    expect(run('@/nonexistent/x.rman')).toMatch(/RMAN-00558: [^\n]*\nRMAN-01006: error signaled during parse\nRMAN-00556: could not open CMDFILE "\/nonexistent\/x\.rman"\s*$/);
    expect(run('@@x.rman')).toContain('RMAN-00556: could not open CMDFILE "x.rman"');
  });

  it('SEND with no channel', () => {
    expect(run("SEND 'x';")).toMatch(/RMAN-03002: failure of send command at [^\n]*\nRMAN-06422: no channels found for SEND command\s*$/);
  });

  it('DEBUG OFF', () => {
    expect(run('DEBUG OFF;')).toBe('Debugging set to level=0[HIGHEST], types=DUPLICATE, IDR, IO, MISC, PLSQL, RECOVERY, RESTORE, RESYNC, RPC, SQL, TSPITR, STBYSYNC');
  });

  it('SPOOL LOG APPEND is found "append"', () => {
    const out = run('SPOOL LOG APPEND;');
    expect(out).toContain('RMAN-01009: syntax error: found "append": expecting one of: "off, to"');
    expect(out).toContain('RMAN-01007: at line 1 column 11 file: standard input');
  });

  it('an unknown word after SPOOL LOG is an identifier error', () => {
    expect(run('SPOOL LOG FOO;')).toContain('found "identifier": expecting one of: "off, to"');
  });
});

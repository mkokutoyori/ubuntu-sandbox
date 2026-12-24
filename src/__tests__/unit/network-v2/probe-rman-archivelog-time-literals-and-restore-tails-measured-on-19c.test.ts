/**
 * Time literals of the archived-log selections and the tails of RESTORE ARCHIVELOG, measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora; LIST, CROSSCHECK of nothing, RESTORE ... PREVIEW and
 * incomplete statements only). A time is `'...'` or `"..."`: LIST, CROSSCHECK and RESTORE ARCHIVELOG take both; an empty literal is ORA-01858 like a text that is not a date,
 * an ISO date `'2026-12-14'` ORA-01861 (NLS_DATE_FORMAT is DD-MON-RR), all after the channel lines and under `failure of <command>`.
 * `restore archivelog from|until time` ends at `;` with `found ";"` at columns 29/30 and the list `double-quoted-string, single-quoted-string, `; a stray word after a complete
 * restore archivelog selection lists the restore options of the selection (434 characters after a sequence, 426 after scn / time / sequence + thread, 402 after all / like, the
 * PREVIEW list after `preview`). The simulator answered `unknown command` for the double-quoted forms and for every stray word after the sequence / scn / time selections, and
 * listed everything for an unreadable time.
 * Discriminated with git stash on src/terminal: 8 of the 10 cases fall; the witnesses `restore archivelog all zzz` (402, already built) and `list archivelog from time 'sysdate-1'`
 * (accepted) pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const run = (statement: string): string => lab.prod.executeShellCommandSync(`printf '${statement.replace(/'/g, "'\\''")}\n' | rman target /`);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  for (const sql of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;', 'ALTER SYSTEM SWITCH LOGFILE;', 'ALTER SYSTEM SWITCH LOGFILE;']) lab.sql(lab.prod, sql);
});

const listLength = (output: string): number => /expecting one of: "([^"]*)"/.exec(output)?.[1].length ?? -1;

describe('time literals', () => {
  it('a double-quoted time is accepted by LIST and RESTORE', () => {
    expect(run('list archivelog from time "sysdate-1000";')).toMatch(/List of Archived Log Copies/);
    expect(run('restore archivelog from time "sysdate-1000" preview;')).not.toMatch(/RMAN-0(?:1009|0558)/);
  });
  it('an empty literal is ORA-01858, like an unreadable one', () => {
    expect(run('list archivelog from time "";')).toMatch(/RMAN-03002: failure of list command at [^\n]*\nORA-01858: a non-numeric character was found where a numeric was expected/);
    expect(run('restore archivelog from time "" preview;')).toMatch(/RMAN-03002: failure of restore command at [^\n]*\nORA-01858: a non-numeric character was found where a numeric was expected/);
  });
  it('an unreadable text is ORA-01858, in either bound and in every command', () => {
    expect(run('list archivelog until time \'zzz\';')).toMatch(/failure of list command at [^\n]*\nORA-01858/);
    expect(run('list archivelog from time "sysdate-1" until time "zzz";')).toMatch(/failure of list command at [^\n]*\nORA-01858/);
    expect(run('restore archivelog until time "zzz" preview;')).toMatch(/failure of restore command at [^\n]*\nORA-01858/);
    expect(run('crosscheck archivelog from time "zzz";')).toMatch(/channel ORA_DISK_1: SID=\d+ device type=DISK\n(?:RMAN-005[67]\d[^\n]*\n)*RMAN-03002: failure of crosscheck command at [^\n]*\nORA-01858/);
  });
  it('an ISO date is ORA-01861', () => {
    expect(run("list archivelog from time '2026-12-14';")).toMatch(/failure of list command at [^\n]*\nORA-01861: literal does not match format string/);
  });
  it('witness: a relative time in single quotes is accepted', () => {
    expect(run("list archivelog from time 'sysdate-1';")).toMatch(/List of Archived Log Copies/);
  });
});

describe('restore archivelog tails', () => {
  it('from|until time with no literal stops at the semicolon', () => {
    expect(run('restore archivelog from time;')).toMatch(/found ";": expecting one of: "double-quoted-string, single-quoted-string, "\nRMAN-01007: at line 1 column 29 file/);
    expect(run('restore archivelog until time;')).toMatch(/found ";": expecting one of: "double-quoted-string, single-quoted-string, "\nRMAN-01007: at line 1 column 30 file/);
  });
  it('a stray word after a sequence selection lists 434 characters', () => {
    for (const [statement, column] of [['restore archivelog sequence 3 zzz;', 31], ['restore archivelog from sequence 3 until sequence 5 zzz;', 53], ['restore archivelog until sequence 3 zzz;', 37]] as const) {
      const output = run(statement);
      expect(listLength(output)).toBe(434);
      expect(output).toContain(`RMAN-01007: at line 1 column ${column} file`);
    }
  });
  it('a stray word after scn, time and sequence + thread lists 426 characters', () => {
    for (const [statement, column] of [['restore archivelog from scn 3 until scn 5 zzz;', 43], ['restore archivelog from time "x" zzz;', 34], ["restore archivelog from time 'x' until time 'x' zzz;", 49], ['restore archivelog sequence 3 thread 1 zzz;', 40]] as const) {
      const output = run(statement);
      expect(listLength(output)).toBe(426);
      expect(output).toContain(`RMAN-01007: at line 1 column ${column} file`);
    }
  });
  it('a stray word after preview lists the preview options', () => {
    const output = run('restore archivelog until sequence 3 thread 1 preview zzz;');
    expect(listLength(output)).toBe(251);
    expect(output).toContain('RMAN-01007: at line 1 column 54 file');
  });
  it('witness: restore archivelog all zzz lists 402 characters', () => {
    expect(listLength(run('restore archivelog all zzz;'))).toBe(402);
  });
});

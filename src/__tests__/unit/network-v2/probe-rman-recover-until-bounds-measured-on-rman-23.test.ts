/**
 * RESTORE/RECOVER UNTIL bounds measured on RMAN 23.26.4 (container ora, database OPEN, incarnation 3 reset at SCN 2143286; every statement fails before changing anything).
 * `restore|recover database|tablespace until scn N` with N <= the reset SCN (2143286 itself included) is RMAN-03002 + RMAN-20208 `UNTIL CHANGE is before RESETLOGS change`; N = 2143287 is not.
 * `recover database` on an open database with file 1 online: `until time` before the file checkpoint is RMAN-06555 `datafile 1 must be restored from backup created before <DD-MON-YY of the bound>` and
 * `until scn|sequence` at or before it is RMAN-06556 `... older than SCN N`, both WITHOUT `starting media recovery`; a bound after the checkpoint (`sysdate`, `sysdate+1`, scn 99999999999) and a plain
 * `recover database` reach `starting media recovery` / `media recovery failed` then ORA-00283 + RMAN-11003 (`alter database recover\n if needed start [until time 'YYYY/MM/DD HH:MI:SS' | until change N]`)
 * + ORA-01124 + ORA-01110. The simulator completed every one of them. Not built (TODO.md): `until sequence <absent>` is `until cancel` there, `recover database until cancel` is a syntax error
 * (`found "cancel": expecting one of: "available, scn, sequence, time"`), the checkpoint of a MOUNTED database after a restore.
 * Discriminated with git stash on src/terminal: 7 of the 9 cases fall; the witnesses (a mounted database still recovers; `until scn` above the reset SCN is not RMAN-20208) pass either way.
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
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

describe('UNTIL bounds', () => {
  it.each([
    'restore database until scn 1;',
    'recover database until scn 1;',
    'restore tablespace users until scn 1;',
  ])('%s is before the RESETLOGS change', line => {
    const out = run(line);
    expect(out).toContain('RMAN-20208: UNTIL CHANGE is before RESETLOGS change');
    expect(out).not.toContain('media recovery');
  });

  it('refuses an until time before the file checkpoint with the date of the bound and no media recovery line', () => {
    const out = run('recover database until time "sysdate-1";');
    expect(out).toMatch(/RMAN-06555: datafile 1 must be restored from backup created before \d\d-[A-Z]{3}-\d\d/);
    expect(out).not.toContain('starting media recovery');
  });

  it('refuses an until scn at or before the file checkpoint', () => {
    const out = run('recover database until scn 2;');
    expect(out).toContain('RMAN-06556: datafile 1 must be restored from backup older than SCN 2');
    expect(out).not.toContain('starting media recovery');
  });

  it('fails an until bound after the checkpoint on an open database with ORA-01124', () => {
    const out = run('recover database until scn 99999999999;');
    expect(out).toContain('starting media recovery\nmedia recovery failed');
    expect(out).toContain('RMAN-11003: failure during parse/execution of SQL statement: alter database recover\n if needed start until change 99999999999');
    expect(out).toContain('ORA-01124: cannot recover data file 1 - file is in use or recovery');
    expect(run('recover database until time "sysdate+1";')).toMatch(/if needed start until time '\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d'/);
  });

  it('fails a plain recover database on an open database', () => {
    const out = run('recover database;');
    expect(out).toContain('alter database recover\n if needed start\nORA-00283');
    expect(out).toContain('ORA-01124');
  });

  it('keeps recovering a mounted database (witness)', () => {
    lab.sql(lab.prod, 'SHUTDOWN IMMEDIATE');
    lab.sql(lab.prod, 'STARTUP MOUNT');
    const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
    const out = shell.processLine('recover database;').output.join('\n');
    expect(out).toContain('Finished recover at');
    expect(out).not.toContain('ORA-01124');
  });

  it('accepts an until scn above the reset SCN on restore (witness)', () => {
    expect(run('restore database until scn 99999999999;')).not.toContain('RMAN-20208');
  });
});

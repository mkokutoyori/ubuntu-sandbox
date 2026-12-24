/**
 * ALTER DATABASE and ALTER SYSTEM typed at the RMAN prompt, measured on RMAN 23.26.4 (container ora, pty transcripts): RMAN hands the statement to the database; success prints `Statement processed`
 * (`alter database archivelog` on a mounted database, `alter database force logging`, `alter system switch logfile`), a refusal prints the stack `RMAN-03002: failure of sql statement command at <time>`
 * then the ORA line and its `Help:` line (`alter database archivelog` on an open database is ORA-01126; the real server also answers ORA-02231 to `alter database foo` and a bare `alter database`, which the SQL engine here still accepts: recorded in TODO.md).
 * Discriminated with git stash on src/terminal: 4 of the 5 cases fall (the words were an unknown command); the case that passes either way is the witness that MOUNT and OPEN keep their own output.
 * The product announces itself as 19.3, whose RMAN prints no `Help:` line and no long ORA-12154 text (no such line in the 19.3 captures; texts of its oraus.msg): both were dropped from the expectations.
 * The first statement of a session that reaches the target prints `using target database control file instead of recovery catalog` (19.3, capture p71): added to the three cases that open with it.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

const FIRST_TARGET_ACCESS = 'using target database control file instead of recovery catalog';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
});

function session() {
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  return (line: string): string => created.subShell.processLine(line).output.join('\n');
}

describe('ALTER at the RMAN prompt', () => {
  it('ALTER DATABASE ARCHIVELOG on a mounted database is processed and V$DATABASE follows', () => {
    const text = session();
    text('SHUTDOWN IMMEDIATE;');
    text('STARTUP MOUNT;');
    expect(text('ALTER DATABASE ARCHIVELOG;')).toBe('Statement processed');
    expect(lab.sql(lab.prod, 'SELECT log_mode FROM v$database;')).toContain('ARCHIVELOG');
  });

  it('ALTER DATABASE ARCHIVELOG on an open database is ORA-01126 behind a sql statement stack', () => {
    const out = session()('ALTER DATABASE ARCHIVELOG;');
    expect(out).toMatch(/^using target database control file instead of recovery catalog\nRMAN-00571[^\n]*\nRMAN-00569[^\n]*\nRMAN-00571[^\n]*\nRMAN-03002: failure of sql statement command at \S+ \S+\nORA-01126: [^\n]+$/);
  });

  it('ALTER SYSTEM SWITCH LOGFILE is processed', () => {
    expect(session()('ALTER SYSTEM SWITCH LOGFILE;')).toBe(`${FIRST_TARGET_ACCESS}\nStatement processed`);
  });

  it('ALTER DATABASE FORCE LOGGING is processed', () => {
    expect(session()('ALTER DATABASE FORCE LOGGING;')).toBe(`${FIRST_TARGET_ACCESS}\nStatement processed`);
  });

  it('WITNESS: MOUNT and OPEN keep their own output', () => {
    const text = session();
    text('SHUTDOWN IMMEDIATE;');
    text('STARTUP MOUNT;');
    expect(text('ALTER DATABASE OPEN;')).toBe('Statement processed');
  });
});

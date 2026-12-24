/**
 * LIST ARCHIVELOG ALL filters measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora, 17 archived logs, read-only).
 * `completed after|before|between '<time>'` keeps the logs whose COMPLETION (the log switch that closed them, so the Low Time of the NEXT log, not their own Low Time) is in the window: on the container
 * `before sysdate-1` kept sequences 53 and 54 only, `after sysdate-1` the fifteen others, `between sysdate-10 and sysdate+1` all; `completed after 'sysdate+1'`, `like 'zzz'` and `tag foo` (no archived log
 * copy carries a tag) print NOTHING after the repository notice, where a sequence range with no match prints `specification does not match any archived log in the repository`.
 * The simulator answered `unknown command` for completed and tag, and the no-match message for like. `recoverable` stays in TODO.md (on the container it equals ALL, no discriminating case).
 * Also measured: an unreadable time is RMAN-03002 + ORA-01858 + Help line (the simulator said `RMAN-01009 ... invalid date` for LIST BACKUP and `unknown command` for LIST ARCHIVELOG), a bare `completed` expects `after, before, between` and a bare `tag` `double-quoted-string, identifier, single-quoted-string, ` at the semicolon.
 * Discriminated with git stash on src/terminal: 6 of the 7 cases fall; the witness (a sequence range with no match keeps its message) passes either way.
 * The product announces itself as 19.3, whose RMAN prints no `Help:` line and no long ORA-12154 text (no such line in the 19.3 captures; texts of its oraus.msg): both were dropped from the expectations.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  for (let index = 0; index < 3; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
});

const rman = (line: string): string => lab.rman(lab.prod, `CONNECT TARGET /;\n${line}`);
const sequences = (output: string): number[] => [...output.matchAll(/^\d+ +1 +(\d+) +A /gm)].map(match => Number(match[1]));
const NO_MATCH = 'specification does not match any archived log in the repository';

describe('LIST ARCHIVELOG ALL filters', () => {
  it('keeps the logs completed after a past time and none before it', () => {
    expect(sequences(rman("LIST ARCHIVELOG ALL COMPLETED AFTER 'sysdate-1';"))).toEqual([1, 2, 3]);
    const before = rman("LIST ARCHIVELOG ALL COMPLETED BEFORE 'sysdate-1';");
    expect(sequences(before)).toEqual([]);
    expect(before).not.toContain(NO_MATCH);
  });

  it('keeps every log inside a wide window and none after a future time', () => {
    expect(sequences(rman("LIST ARCHIVELOG ALL COMPLETED BETWEEN 'sysdate-10' AND 'sysdate+1';"))).toEqual([1, 2, 3]);
    const future = rman("LIST ARCHIVELOG ALL COMPLETED AFTER 'sysdate+1';");
    expect(sequences(future)).toEqual([]);
    expect(future).not.toContain('List of Archived Log Copies');
  });

  it('lists nothing for a tag no archived log copy carries', () => {
    const tagged = rman("LIST ARCHIVELOG ALL TAG foo;");
    expect(tagged).not.toContain('unknown command');
    expect(tagged).not.toContain(NO_MATCH);
    expect(sequences(tagged)).toEqual([]);
  });

  it('lists nothing and no message for a LIKE that matches no log', () => {
    expect(rman("LIST ARCHIVELOG ALL LIKE 'zzz';")).not.toContain(NO_MATCH);
  });

  it('fails a completed clause with an unreadable time with ORA-01858, for archivelog and backup alike', () => {
    for (const line of ["LIST ARCHIVELOG ALL COMPLETED AFTER 'not a time';", "LIST BACKUP COMPLETED AFTER 'not a time';"]) {
      const out = rman(line);
      expect(out).toContain('RMAN-03002: failure of list command at');
      expect(out).toContain('ORA-01858');
      expect(out).not.toContain('Help: ');
    }
  });

  it('answers a bare completed or tag with the expected words at the semicolon', () => {
    expect(rman('LIST ARCHIVELOG ALL COMPLETED;')).toContain('RMAN-01009: syntax error: found ";": expecting one of: "after, before, between"\nRMAN-01007: at line 1 column 30');
    expect(rman('LIST ARCHIVELOG ALL TAG;')).toContain('RMAN-01009: syntax error: found ";": expecting one of: "double-quoted-string, identifier, single-quoted-string, "\nRMAN-01007: at line 1 column 24');
  });

  it('keeps the no-match message of a sequence range (witness)', () => {
    expect(rman('LIST ARCHIVELOG SEQUENCE 99999;')).toContain(NO_MATCH);
  });
});

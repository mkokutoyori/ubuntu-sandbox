/**
 * LIST BACKUP with RECOVERABLE measured on RMAN 23.26.4 (container ora, 27 forms): `list backup [of scope] summary recoverable [tag t]`, `summary tag t recoverable`, `verbose [recoverable]`,
 * `by file recoverable [tag t]` and `list backup of spfile summary` are accepted (the simulator answered `unknown command` to every one of them); `list backup recoverable summary|verbose|of|by`
 * and `list backup of database recoverable summary` are syntax errors that expect "backed, completed, device, for, guid, high, like, recoverable, tag, to restore point, until restore point, until, ;"
 * at the offending word (the simulator accepted `recoverable of database`); `list recoverable backup tag x` expects "of, ;". One grammar function (core/listBackupGrammar) replaces five table patterns.
 * Not built: `list recoverable backup of database summary` (a long scope list on the real tool) and the UNTIL/TO RESTORE POINT/HIGH continuations after RECOVERABLE.
 * Discriminated with git stash on src/terminal: 6 of the 9 cases fall; the two witnesses (plain LIST BACKUP SUMMARY and the tag-then-summary refusal) and `LIST BACKUP RECOVERABLE` alone pass either way.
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
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT']) lab.sql(lab.prod, statement);
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
  run('BACKUP SPFILE TAG FIRST;');
  run('BACKUP SPFILE TAG SECOND;');
});

const rows = (out: string): string[] => out.split('\n').filter(line => /^\d+\s+B\s/.test(line));

describe('LIST BACKUP ... RECOVERABLE', () => {
  it('SUMMARY RECOVERABLE lists the available sets', () => {
    expect(rows(run('LIST BACKUP SUMMARY RECOVERABLE;')).length).toBe(rows(run('LIST BACKUP SUMMARY;')).length);
    expect(rows(run('LIST BACKUP SUMMARY RECOVERABLE;')).length).toBeGreaterThan(1);
  });

  it('SUMMARY RECOVERABLE TAG and SUMMARY TAG RECOVERABLE keep one set', () => {
    expect(rows(run('LIST BACKUP SUMMARY RECOVERABLE TAG FIRST;')).length).toBe(1);
    expect(rows(run('LIST BACKUP SUMMARY TAG SECOND RECOVERABLE;')).length).toBe(1);
  });

  it('OF SPFILE SUMMARY RECOVERABLE and VERBOSE RECOVERABLE are accepted', () => {
    expect(rows(run('LIST BACKUP OF SPFILE SUMMARY RECOVERABLE;')).length).toBeGreaterThan(1);
    expect(run('LIST BACKUP VERBOSE RECOVERABLE;')).toContain('List of Backup Sets');
  });

  it('BY FILE RECOVERABLE is accepted', () => {
    expect(run('LIST BACKUP BY FILE RECOVERABLE;')).toContain('List of SPFILE Backups');
  });

  it('RECOVERABLE then SUMMARY, VERBOSE, OF or BY is a syntax error at the word', () => {
    const list = 'backed, completed, device, for, guid, high, like, recoverable, tag, to restore point, until restore point, until, ;';
    for (const [line, column] of [['LIST BACKUP RECOVERABLE SUMMARY;', 25], ['LIST BACKUP RECOVERABLE VERBOSE;', 25], ['LIST BACKUP RECOVERABLE OF DATABASE;', 25], ['LIST BACKUP RECOVERABLE BY FILE;', 25], ['LIST BACKUP OF DATABASE RECOVERABLE SUMMARY;', 37]] as const) {
      const out = run(line);
      expect(out).toContain(`expecting one of: "${list}"`);
      expect(out).toContain(`at line 1 column ${column} file: standard input`);
    }
  });

  it('LIST RECOVERABLE BACKUP followed by a clause expects OF', () => {
    const out = run('LIST RECOVERABLE BACKUP TAG FIRST;');
    expect(out).toContain('RMAN-01009: syntax error: found "tag": expecting one of: "of, ;"');
    expect(out).toContain('at line 1 column 25 file: standard input');
  });

  it('WITNESS: the plain summary lists the sets the filters narrow', () => {
    expect(rows(run('LIST BACKUP SUMMARY;')).length).toBeGreaterThan(1);
  });

  it('WITNESS: a summary after a tag is refused with the shorter list', () => {
    expect(run('LIST BACKUP TAG FIRST SUMMARY;')).toContain('expecting one of: "backed, completed, device, for, guid, like, recoverable, tag, ;"');
  });

  it('RECOVERABLE alone still lists the detail view', () => {
    expect(run('LIST BACKUP RECOVERABLE;')).toContain('List of Backup Sets');
  });
});

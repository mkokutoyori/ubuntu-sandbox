/**
 * LIST BACKUP ... BY BACKUP measured on RMAN 23.26.4 (container ora, 30 backup sets; 5 forms).
 * `list backup [of <scope>] by backup` prints exactly the default `List of Backup Sets` view and `by backup summary` the summary view; `list backup by file summary` is a syntax error
 * (`found "summary": expecting one of: "backed, completed, device, for, guid, like, recoverable, tag, ;"`, column 21) and so is `list backup summary by backup` (`found "by"`).
 * The simulator answered `unknown command` to the first three and to `by file summary`.
 * Discriminated with git stash on src/terminal: 4 of the 5 cases fall; the witness (`summary by backup` was already the measured syntax error) passes either way.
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
  run('BACKUP DATABASE TAG B1;');
});

describe('LIST BACKUP BY BACKUP', () => {
  it('equals the default view', () => {
    const plain = run('LIST BACKUP;');
    expect(plain).toContain('List of Backup Sets');
    expect(run('LIST BACKUP BY BACKUP;')).toBe(plain);
  });

  it('keeps a scope', () => {
    expect(run('LIST BACKUP OF DATABASE BY BACKUP;')).toBe(run('LIST BACKUP OF DATABASE;'));
  });

  it('BY BACKUP SUMMARY equals the summary view', () => {
    const summary = run('LIST BACKUP SUMMARY;');
    expect(summary).toContain('List of Backups');
    expect(run('LIST BACKUP BY BACKUP SUMMARY;')).toBe(summary);
  });

  it('BY FILE SUMMARY is a syntax error at the word summary', () => {
    const out = run('LIST BACKUP BY FILE SUMMARY;');
    expect(out).toContain('RMAN-01009: syntax error: found "summary": expecting one of: "backed, completed, device, for, guid, like, recoverable, tag, ;"');
    expect(out).toContain('RMAN-01007: at line 1 column 21 file: standard input');
  });

  it('WITNESS: SUMMARY BY BACKUP stays the measured syntax error', () => {
    expect(run('LIST BACKUP SUMMARY BY BACKUP;')).toContain('RMAN-01009: syntax error: found "by"');
  });
});

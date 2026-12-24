/**
 * Syntax errors for an unknown word, measured on RMAN 23.26.4 (container ora, pty transcripts): an unknown first word is `found "identifier": expecting one of: "<the command list>"` followed by
 * `RMAN-01008: the bad identifier was: <word>` and `RMAN-01007: at line 1 column <c>`; an unknown word after BACKUP, RESTORE, RECOVER, DELETE, REPORT, SHOW, CROSSCHECK, VALIDATE, CONFIGURE, CHANGE,
 * CATALOG or LIST gets the list of that command and the column of the word (the lists are copied from the transcripts, 598 characters for BACKUP). A keyword of another command used first is
 * `found "execute"` (no RMAN-01008). The simulator printed `found: unknown command: <text>` (and `unrecognized CONFIGURE clause`).
 * Discriminated with git stash on src/terminal: 5 of the 7 cases fall; the two that pass either way are the keyword-of-another-command case (the old `found "execute"` stack already existed) and the witness that a valid statement is not touched.
 * The top-level keyword list is the one captured on 19.3: it starts with `advise` and ends with `release`, without `rename`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
});

const text = (line: string): string => ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell.processLine(line).output.join('\n');

describe('syntax errors for an unknown word', () => {
  it('an unknown first word is an identifier with the top-level list', () => {
    const out = text('foo;');
    expect(out).toMatch(/RMAN-00558: error encountered while parsing input commands\nRMAN-01009: syntax error: found "identifier": expecting one of: "advise, allocate, alter, analyze, associate statistics, audit, backup, begin, @, call, catalog, change, .*, release"\nRMAN-01008: the bad identifier was: foo\nRMAN-01007: at line 1 column 1 file: standard input$/);
  });

  it('BACKUP foo names the BACKUP list and column 8', () => {
    const out = text('BACKUP foo;');
    expect(out).toContain('found "identifier": expecting one of: "application, archivelog, as, auxiliary, backuppiece, backupset, backup, channel, check, consistent, ');
    expect(out).toContain(', unplug into, validate, xml backup, "');
    expect(out).toMatch(/RMAN-01008: the bad identifier was: foo\nRMAN-01007: at line 1 column 8 file: standard input$/);
  });

  it('RESTORE, DELETE, REPORT, SHOW, CROSSCHECK, RECOVER and VALIDATE each have their own list and column', () => {
    const cases: Array<[string, string, number]> = [
      ['RESTORE foo;', 'allforeign, application, archivelog, asdecrypted,', 9],
      ['DELETE foo;', 'archivelog, backuppiece, backupset, backup, controlfilecopy,', 8],
      ['REPORT foo;', 'device, need, obsolete, of, schema, tag, unrecoverable, using, with', 8],
      ['SHOW foo;', 'allchanged, all, archivelog, auxiliary, auxname, backup,', 6],
      ['CROSSCHECK foo;', 'archivelog, backuppiece, backupset, backup, controlfilecopy, copy,', 12],
      ['RECOVER foo;', 'allow, application, archivelog, auxiliary, check, clear,', 9],
      ['VALIDATE foo;', 'application, archivelog, backupset, backup, check,', 10],
    ];
    for (const [line, expectedStart, column] of cases) {
      const out = text(line);
      expect(out, line).toContain(`found "identifier": expecting one of: "${expectedStart}`);
      expect(out, line).toContain(`RMAN-01007: at line 1 column ${column} file: standard input`);
    }
  });

  it('LIST foo and CONFIGURE foo use the same shape', () => {
    expect(text('LIST foo;')).toMatch(/found "identifier": expecting one of: "all, archivelog, backed,[^\n]*\nRMAN-01008: the bad identifier was: foo\nRMAN-01007: at line 1 column 6/);
    expect(text('CONFIGURE foo;')).toMatch(/found "identifier": expecting one of: "archivelog, auxiliary, auxname, backup, channel, compression, controlfile,[^\n]*\nRMAN-01008: the bad identifier was: foo\nRMAN-01007: at line 1 column 11/);
  });

  it('CHANGE foo and CATALOG foo too', () => {
    expect(text('CHANGE foo;')).toContain('expecting one of: "archivelog, backuppiece, backupset, backup, controlfilecopy, copy, datafilecopy, db_unique_name, foreign, proxy, preplugin, raftlog"');
    expect(text('CATALOG foo;')).toContain('expecting one of: "archivelog, backuppiece, backup, controlfilecopy, datafilecopy, db_recovery_file_dest, device, foreign, preplugin, raftlog, recovery, start"');
  });

  it('the keyword of another command used first is reported as itself, without RMAN-01008', () => {
    const out = text('EXECUTE SCRIPT a;');
    expect(out).toContain('found "execute": expecting one of: "advise, allocate, alter,');
    expect(out).not.toContain('RMAN-01008');
  });

  it('WITNESS: a valid statement is untouched', () => {
    expect(text('SHOW RETENTION POLICY;')).toContain('CONFIGURE RETENTION POLICY TO REDUNDANCY 1');
  });
});

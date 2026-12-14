/**
 * LIST filter combinations measured on RMAN 23.26.4 (container ora, read-only statements):
 * - `list copy of archivelog all|from sequence n tag foo [recoverable]` prints nothing (no "specification does not match" line: a tag does not apply to archived log copies);
 * - RECOVERABLE after the filters is accepted (`list copy of datafile 1 tag foo recoverable`), and with RECOVERABLE a datafile section that has no copy prints nothing
 *   (`list copy tag foo recoverable` keeps only the control file notice, `list copy of database|tablespace users tag foo recoverable` prints nothing);
 * - `list backup of database not backed up` stops at "not" (column 25), `list backup of datafile 1 2` and `list copy of datafile 1 2` at the integer, `list backup of tablespace users 5` too,
 *   each with the keyword list of the real parser (the LIST COPY one has no "by, summary");
 * - `list db_unique_name all` is the same statement as `list db_unique_name of database`.
 * The simulator answered `unknown command` to all of them. Discriminated with git stash on src/terminal: 7 of the 8 cases fall; the witness (the plain `list copy tag foo` still prints
 * both notices) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  const lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT']) lab.sql(lab.prod, statement);
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n').replace(/^using target database control file instead of recovery catalog\n?/, '');
});

const NO_DATAFILE_COPY = 'specification does not match any datafile copy in the repository';
const NO_CONTROLFILE_COPY = 'specification does not match any control file copy in the repository';

describe('LIST COPY with TAG and RECOVERABLE', () => {
  it('prints nothing for archived log copies with a tag', () => {
    for (const statement of ['LIST COPY OF ARCHIVELOG ALL TAG foo;', 'LIST COPY OF ARCHIVELOG FROM SEQUENCE 1 TAG foo RECOVERABLE;']) {
      const out = run(statement);
      expect(out).not.toContain('unknown command');
      expect(out).not.toContain('specification does not match');
    }
  });

  it('accepts RECOVERABLE after the tag and prints no datafile notice for it', () => {
    expect(run('LIST COPY OF DATAFILE 1 TAG foo RECOVERABLE;')).toBe('');
    expect(run('LIST COPY OF DATABASE TAG foo RECOVERABLE;')).toBe('');
    expect(run('LIST COPY OF TABLESPACE users TAG foo RECOVERABLE;')).toBe('');
  });

  it('keeps only the control file notice when no scope is given', () => {
    const out = run('LIST COPY TAG foo RECOVERABLE;');
    expect(out).toContain(NO_CONTROLFILE_COPY);
    expect(out).not.toContain(NO_DATAFILE_COPY);
  });

  it('witness: without RECOVERABLE both notices are printed', () => {
    const out = run('LIST COPY TAG foo;');
    expect(out).toContain(NO_DATAFILE_COPY);
    expect(out).toContain(NO_CONTROLFILE_COPY);
  });
});

describe('LIST scope followed by a stray token', () => {
  it('stops at "not" of NOT BACKED UP', () => {
    const out = run('LIST BACKUP OF DATABASE NOT BACKED UP;');
    expect(out).toContain('RMAN-01009: syntax error: found "not": expecting one of: "application, archivelog, backed, by, completed, controlfile, database, database root, datafile, device, foreign, for, guid, like, plugin file, pluggable, raftlog, recoverable, root, skip, spfile, summary, tablespace, tag, double-quoted-string, identifier, single-quoted-string, ;"');
    expect(out).toContain('RMAN-01007: at line 1 column 25 file: standard input');
  });

  it('stops at the second file number of a datafile list', () => {
    const backup = run('LIST BACKUP OF DATAFILE 1 2;');
    expect(backup).toContain('found "integer": expecting one of: "application, archivelog, backed, by, completed, controlfile, database, database root, datafile, device, foreign, for, guid, like, plugin file, pluggable, raftlog, recoverable, spfile, summary, tablespace, tag, comma, ;"');
    expect(backup).toContain('column 27');
    const copy = run('LIST COPY OF DATAFILE 1 2;');
    expect(copy).toContain('found "integer": expecting one of: "application, archivelog, backed, completed, controlfile, database, database root, datafile, device, foreign, for, guid, like, plugin file, pluggable, raftlog, recoverable, spfile, tablespace, tag, comma, ;"');
    expect(copy).toContain('column 25');
  });

  it('stops at a number after a tablespace name', () => {
    const out = run('LIST BACKUP OF TABLESPACE users 5;');
    expect(out).toContain('tag, colon, comma, ;"');
    expect(out).toContain('column 33');
  });
});

describe('LIST DB_UNIQUE_NAME', () => {
  it('ALL is the same statement as OF DATABASE', () => {
    const all = run('LIST DB_UNIQUE_NAME ALL;');
    expect(all).not.toContain('unknown command');
    expect(all).toBe(run('LIST DB_UNIQUE_NAME OF DATABASE;'));
  });
});

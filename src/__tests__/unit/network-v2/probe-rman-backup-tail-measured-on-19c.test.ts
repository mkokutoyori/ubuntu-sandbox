/**
 * The tail of BACKUP DATABASE|TABLESPACE|DATAFILE measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora, pty transcripts). A word that follows a string, a number or the object list and is no clause is a parse error before anything runs:
 * `found "identifier": expecting one of: "application, archivelog, ..."` + RMAN-01008 `the bad identifier was` + the column; the list is the same after DATABASE and gains `colon, comma` after TABLESPACE
 * and `comma` after DATAFILE. `backup database tag;` is `found ";": expecting one of: "double-quoted-string, identifier, single-quoted-string, "`. A word right after DATABASE is a pluggable database name:
 * the backup starts, the channel is announced and the stack is RMAN-03002 + RMAN-07537; `CHANNEL name` of a channel that was never allocated is RMAN-06033 at the same point. No blank line precedes the stack of a failed BACKUP.
 * Discriminated with git stash on src/terminal: 6 of the 8 cases fall; the two that pass either way are the witnesses (a valid tail runs, an allocated channel is accepted).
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

const HEAD = 'application, archivelog, auxiliary, backuppiece, backupset, backup, channel, controlfilecopy, copy, current, database, database root, datafilecopy, datafile, datapump, db_recovery_file_dest, delete, diskratio, filesperset, force, format, from, include, keep, maxsetsize, noexclude, nokeep, not, passwordfile, plus, pluggable, pool, recovery, reuse, section, skipoffline, skip readonly, skipinaccessible, spfile, tablespace, tag, to';

function text(line: string): string {
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  return created.subShell.processLine(line).output.join('\n');
}

describe('BACKUP tail', () => {
  it('a stray word after TAG is a syntax error at its column with the DATABASE list', () => {
    expect(text("backup database tag 'x' zorglub;")).toMatch(new RegExp(`^RMAN-00571[^\\n]*\\nRMAN-00569[^\\n]*\\nRMAN-00571[^\\n]*\\nRMAN-00558: error encountered while parsing input commands\\nRMAN-01009: syntax error: found "identifier": expecting one of: "${HEAD}, \\(, ;"\\nRMAN-01008: the bad identifier was: zorglub\\nRMAN-01007: at line 1 column 25 file: standard input$`));
  });

  it('after TABLESPACE the list gains colon and comma', () => {
    const out = text('backup tablespace users zorglub;');
    expect(out).toContain(`"${HEAD}, colon, comma, (, ;"`);
    expect(out).toContain('RMAN-01007: at line 1 column 25 file: standard input');
  });

  it('after DATAFILE the list gains comma only', () => {
    const out = text('backup datafile 4 zorglub;');
    expect(out).toContain(`"${HEAD}, comma, (, ;"`);
    expect(out).toContain('RMAN-01007: at line 1 column 19 file: standard input');
  });

  it('TAG without a value asks for a string or an identifier at the semicolon', () => {
    const out = text('backup database tag;');
    expect(out).toContain('RMAN-01009: syntax error: found ";": expecting one of: "double-quoted-string, identifier, single-quoted-string, "');
    expect(out).toContain('RMAN-01007: at line 1 column 20 file: standard input');
    expect(out).not.toContain('RMAN-01008');
  });

  it('a name right after DATABASE is a pluggable database, which only a container database holds', () => {
    expect(text('backup database zorglub;')).toMatch(/^Starting backup at \S+\nusing target database control file instead of recovery catalog\nallocated channel: ORA_DISK_1\nchannel ORA_DISK_1: SID=\d+ device type=DISK\nRMAN-00571[^\n]*\nRMAN-00569[^\n]*\nRMAN-00571[^\n]*\nRMAN-03002: failure of backup command at \S+ \S+\nRMAN-07537: command only allowed in a container database$/);
  });

  it('a channel that was never allocated is RMAN-06033 with no blank line before the stack', () => {
    expect(text('backup database channel NOPE;')).toMatch(/^Starting backup at \S+\n[^\n]*\n[^\n]*\n[^\n]*\nRMAN-00571[^\n]*\nRMAN-00569[^\n]*\nRMAN-00571[^\n]*\nRMAN-03002: failure of backup command at \S+ \S+\nRMAN-06033: channel NOPE not allocated$/);
  });

  it('WITNESS: a valid tail still backs up', () => {
    const out = text("backup database tag 'x' format '/tmp/%U';");
    expect(out).toContain('Finished backup at');
    expect(out).not.toContain('RMAN-01009');
  });

  it('WITNESS: an allocated channel is accepted inside a RUN block', () => {
    const out = text("run { allocate channel c1 device type disk; backup database channel c1; }");
    expect(out).not.toContain('RMAN-06033');
    expect(out).toContain('Finished backup at');
  });
});

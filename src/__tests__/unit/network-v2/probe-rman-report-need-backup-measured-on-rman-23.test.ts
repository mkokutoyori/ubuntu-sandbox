/**
 * REPORT NEED BACKUP clause forms measured on RMAN 23.26.4 (container ora, pty transcripts): only the form without clause prints the two `RMAN retention policy` lines; REDUNDANCY n and
 * RECOVERY WINDOW OF n DAYS print their own header with no retention lines; DAYS n is a different report (`Report of files whose recovery needs more than n days of archived logs`, columns File Days Name)
 * and INCREMENTAL n another (`Report of files that need more than n incrementals during recovery`, columns File Incrementals Name); DAYS 0 and RECOVERY WINDOW OF 0 DAYS are
 * RMAN-06275; TABLESPACE t and DATAFILE n narrow the files; an unknown word after NEED BACKUP lists `application, database, database root, datafile, days, device, incremental, of, pluggable,
 * recovery, redundancy, tablespace, tag, using, with, ;` at the column of the word. The simulator read DAYS n as a recovery window and always printed the retention lines.
 * Discriminated with git stash on src/terminal: 6 of the 8 cases fall; the two passing either way are the witnesses (no clause, and the TABLESPACE scope that was already honoured).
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
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT']) lab.sql(lab.prod, statement);
});

function session() {
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  const text = (line: string): string => created.subShell.processLine(line).output.join('\n');
  text("BACKUP DATABASE TAG 'DB3';");
  return { text };
}

describe('REPORT NEED BACKUP', () => {
  it('without a clause the retention policy lines come first', () => {
    expect(session().text('REPORT NEED BACKUP;')).toMatch(/^RMAN retention policy will be applied to the command\nRMAN retention policy is set to redundancy 1\nReport of files with less than 1 redundant backups\nFile #bkps Name\n/);
  });

  it('REDUNDANCY n prints no retention line and lists the files with fewer backups', () => {
    const s = session();
    expect(s.text('REPORT NEED BACKUP REDUNDANCY 2;')).toMatch(/^Report of files with less than 2 redundant backups\nFile #bkps Name\n-+ -+ -+\n\d+ +1 +\S+/);
    expect(s.text('REPORT NEED BACKUP REDUNDANCY 5;')).toMatch(/^Report of files with less than 5 redundant backups\n/);
  });

  it('RECOVERY WINDOW OF n DAYS has its own header and no retention line', () => {
    expect(session().text('REPORT NEED BACKUP RECOVERY WINDOW OF 7 DAYS;')).toMatch(/^Report of files that must be backed up to satisfy 7 days recovery window\nFile Days  Name\n/);
  });

  it('DAYS n is the archived-log report, not a recovery window, and lists nothing right after a backup', () => {
    const out = session().text('REPORT NEED BACKUP DAYS 1;');
    expect(out).toMatch(/^Report of files whose recovery needs more than 1 days of archived logs\nFile Days  Name\n-+ -+ -+\n*$/);
  });

  it('INCREMENTAL n is its own report', () => {
    expect(session().text('REPORT NEED BACKUP INCREMENTAL 1;')).toMatch(/^Report of files that need more than 1 incrementals during recovery\nFile Incrementals Name\n---- ------------ -+\n*$/);
  });

  it('DAYS 0 and RECOVERY WINDOW OF 0 DAYS are RMAN-06275', () => {
    const s = session();
    expect(s.text('REPORT NEED BACKUP DAYS 0;')).toMatch(/RMAN-03002: failure of report command at \S+ \S+\nRMAN-06275: invalid number of days specified for report : 0 days$/);
    expect(s.text('REPORT NEED BACKUP RECOVERY WINDOW OF 0 DAYS;')).toContain('RMAN-06275');
  });

  it('TABLESPACE t narrows the files, keeps the retention lines, and a clause after the scope is refused', () => {
    const s = session();
    const out = s.text('REPORT NEED BACKUP TABLESPACE USERS;');
    expect(out).toMatch(/^RMAN retention policy will be applied to the command\n/);
    expect(out).not.toMatch(/system01/);
    const refused = s.text('REPORT NEED BACKUP DATAFILE 4 REDUNDANCY 3;');
    expect(refused).toContain('found "redundancy": expecting one of: "device, of, tag, using, with, comma, ;"');
    expect(refused).toContain('RMAN-01007: at line 1 column 31 file: standard input');
  });

  it('an unknown word after NEED BACKUP gets the measured list and its column', () => {
    const out = session().text('REPORT NEED BACKUP foo;');
    expect(out).toContain('found "identifier": expecting one of: "application, database, database root, datafile, days, device, incremental, of, pluggable, recovery, redundancy, tablespace, tag, using, with, ;"');
    expect(out).toMatch(/RMAN-01008: the bad identifier was: foo\nRMAN-01007: at line 1 column 20 file: standard input$/);
  });
});

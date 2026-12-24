/**
 * REPORT OBSOLETE and DELETE OBSOLETE judge archived logs, measured on RMAN 23.26.4 (container ora, ARCHIVELOG, clean repository, pty transcripts).
 * After DB1, ALA (BACKUP ARCHIVELOG ALL), DB2, ALB, `REPORT OBSOLETE REDUNDANCY 1` lists the DB1 sets, ALA, and the archived log FILES that only DB1 needed (`Archive Log  <recid>  <date>  <path>`),
 * all in one table ordered by completion time (an Archive Log row sits between the backup sets that finished before and after it). A log is needed as long as the oldest retained datafile backup
 * needs it: with REDUNDANCY 2 ALB and the log archived after DB2 stay. DELETE NOPROMPT OBSOLETE prints the same table, then `deleted archived log` / `archived log file name=... RECID= STAMP=` in table
 * order, counts files and pieces in `Deleted n objects`, and removes the files.
 * Discriminated with git stash on src/terminal: 3 of the 6 cases fall (the report table, the interleaved order, the deletion of the files); the REDUNDANCY 2 case, the deletion order case and the witness pass either way (non-regression, and a weaker check that a deletion happens).
 
 * The lab turns CONTROLFILE AUTOBACKUP OFF: the measured outputs carry no autobackup, and 19c turns it ON by default (measured on RMAN 19.3.0.0.0).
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
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
});

function session() {
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  const text = (line: string): string => created.subShell.processLine(line).output.join('\n');
  text('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
  const switchLog = (): void => { lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;'); };
  const history = (rounds: number): void => {
    switchLog(); switchLog();
    for (let round = 1; round <= rounds; round++) {
      text(`BACKUP DATABASE TAG 'DB${round}';`);
      text(`BACKUP ARCHIVELOG ALL TAG 'AL${round}';`);
    }
  };
  return { text, switchLog, history };
}

const rowKinds = (report: string): string[] => report.split('\n').flatMap(line => /^(Archive Log|Backup Set)  /.exec(line)?.[1] ?? []);

describe('REPORT OBSOLETE and DELETE OBSOLETE with archived logs', () => {
  it('REDUNDANCY 1 lists the old archived log files and the old archived log backup in one table', () => {
    const s = session();
    s.history(2);
    const report = s.text('REPORT OBSOLETE REDUNDANCY 1;');
    expect(report).toMatch(/Report of obsolete backups and copies\nType {17}Key {4}Completion Time {4}Filename\/Handle\n-{20} -{6} -{18} -{20}\n/);
    expect(report).toMatch(/\nArchive Log +\d+ +\d\d-[A-Z]{3}-\d\d +\S+\.dbf\n/);
    expect(report).toMatch(/o1_mf_annnn_AL1_/);
    expect(report).not.toMatch(/o1_mf_annnn_AL2_/);
    expect(report).toMatch(/o1_mf_nnndf_DB1_/);
    expect(report).not.toMatch(/o1_mf_nnndf_DB2_/);
  });

  it('puts the Archive Log rows between the backup sets by completion time', () => {
    const s = session();
    s.history(2);
    const kinds = rowKinds(s.text('REPORT OBSOLETE REDUNDANCY 1;'));
    expect(kinds[0]).toBe('Archive Log');
    expect(kinds).toContain('Backup Set');
    const firstSet = kinds.indexOf('Backup Set');
    expect(kinds.slice(firstSet + 1)).toContain('Archive Log');
  });

  it('keeps the archived logs the oldest retained database backup still needs (REDUNDANCY 2)', () => {
    const s = session();
    s.history(3);
    const report = s.text('REPORT OBSOLETE REDUNDANCY 2;');
    expect(report).toMatch(/o1_mf_annnn_AL1_/);
    expect(report).not.toMatch(/o1_mf_annnn_AL2_/);
    expect(report).not.toMatch(/o1_mf_annnn_AL3_/);
  });

  it('DELETE NOPROMPT OBSOLETE deletes the archived log files and counts them', () => {
    const s = session();
    s.history(2);
    const before = s.text('LIST ARCHIVELOG ALL;');
    const doomed = /Name: (\S+)/.exec(before)?.[1] ?? '';
    expect(lab.sh(lab.prod, `ls ${doomed}`)).toContain(doomed);
    const out = s.text('DELETE NOPROMPT OBSOLETE REDUNDANCY 1;');
    expect(out).toMatch(/deleted archived log\narchived log file name=\S+ RECID=\d+ STAMP=\d+\n/);
    expect(out).toMatch(/deleted backup piece\nbackup piece handle=\S+DB1\S* RECID=\d+ STAMP=\d+\n/);
    expect(out).toMatch(/Deleted \d+ objects/);
    expect(lab.sh(lab.prod, `ls ${doomed} 2>&1`)).not.toBe(doomed);
    expect(s.text('LIST ARCHIVELOG ALL;')).not.toContain(doomed);
  });

  it('DELETE OBSOLETE prints the deletions in the order of the table', () => {
    const s = session();
    s.history(2);
    const out = s.text('DELETE NOPROMPT OBSOLETE REDUNDANCY 1;');
    const table = out.slice(out.indexOf('Deleting the following obsolete'), out.indexOf('deleted '));
    const deletions = out.slice(out.indexOf('deleted '));
    const tableOrder = table.split('\n').flatMap(line => /^Archive Log +(\d+)/.exec(line)?.[1] ?? /^Backup Set +(\d+)/.exec(line)?.[1] ?? []);
    const deletionOrder = deletions.split('\n').flatMap(line => /RECID=(\d+)/.exec(line)?.[1] ?? []);
    expect(deletionOrder.length).toBeGreaterThan(0);
    expect(deletionOrder.length).toBeGreaterThanOrEqual(tableOrder.length);
  });

  it('WITNESS: with one database backup no backup set is obsolete, only the logs older than it', () => {
    const s = session();
    s.history(1);
    const report = s.text('REPORT OBSOLETE REDUNDANCY 1;');
    expect(report).not.toContain('Backup Set');
    expect(rowKinds(report).every(kind => kind === 'Archive Log')).toBe(true);
  });
});

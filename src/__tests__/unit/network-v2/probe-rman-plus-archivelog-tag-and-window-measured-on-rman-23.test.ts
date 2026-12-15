/**
 * BACKUP DATABASE PLUS ARCHIVELOG measured on RMAN 23.26.4 (throwaway container from the image of `ora`, ARCHIVELOG, backups deleted before each run):
 * - a TAG placed AFTER `plus archivelog` belongs to the two archived log sets (LIST BACKUP SUMMARY: `A OB2`, the database sets keep their TAGyyyymmddThhmmss), a TAG placed BEFORE it belongs to the
 *   database sets (`F OB3`, the log sets keep default tags), and with both each part carries its own (`A OB6`, `F OB5`);
 * - `report obsolete` right after it says `no obsolete backups found` under `recovery window of 7 days`, while under `redundancy 1` the log sets backed up before the database backup are reported.
 * The simulator gave the one tag it found anywhere in the statement to the database sets, and listed the first log set as obsolete under a recovery window (found by the Lumiere tutorial lab,
 * `REPORT OBSOLETE` step, red since the three-phase PLUS ARCHIVELOG commit: archived log backups were treated as unneeded inside the window).
 * Discriminated with git stash on src/terminal: 4 of the 5 cases fall; the one that passes either way is the witness of the TAG placed before PLUS ARCHIVELOG. The redundancy case also falls before the fix
 * because the log sets were then reported under both policies in a different shape (keys and order); it pins the redundancy answer that must survive.
 * The lab turns CONTROLFILE AUTOBACKUP OFF: the measured outputs carry no autobackup, and 19c turns it ON by default (measured on RMAN 19.3.0.0.0).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let run: (line: string) => string;
let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;', 'ALTER SYSTEM SWITCH LOGFILE;', 'ALTER SYSTEM SWITCH LOGFILE;']) lab.sql(lab.prod, statement);
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
  run('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
});

const kinds = (): string[] => run('LIST BACKUP SUMMARY;').split('\n')
  .map(line => /^\d+\s+B\s+(\w)\s+\w\s+DISK\s+\S+\s+\d+\s+\d+\s+\w+\s+(\S+)$/.exec(line.trim()))
  .filter((match): match is RegExpExecArray => match !== null)
  .map(match => `${match[1]} ${/^TAG\d{8}T\d{6}$/.test(match[2]) ? 'default' : match[2]}`);

describe('PLUS ARCHIVELOG', () => {
  it('gives a TAG after PLUS ARCHIVELOG to the log sets only', () => {
    run("BACKUP DATABASE PLUS ARCHIVELOG TAG 'OB2';");
    expect(kinds()).toEqual(['A OB2', 'F default', 'A OB2']);
  });

  it('witness: a TAG before PLUS ARCHIVELOG goes to the database set', () => {
    run("BACKUP DATABASE TAG 'OB3' PLUS ARCHIVELOG;");
    expect(kinds()).toEqual(['A default', 'F OB3', 'A default']);
  });

  it('keeps both tags when both are given', () => {
    run("BACKUP DATABASE TAG 'OB5' PLUS ARCHIVELOG TAG 'OB6';");
    expect(kinds()).toEqual(['A OB6', 'F OB5', 'A OB6']);
  });

  it('reports nothing obsolete inside a recovery window', () => {
    run('CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF 7 DAYS;');
    run('BACKUP DATABASE PLUS ARCHIVELOG;');
    expect(run('REPORT OBSOLETE;')).toContain('no obsolete backups found');
  });

  it('witness: redundancy 1 still reports the log sets backed up before the database backup', () => {
    const session = (statement: string): string => lab.prod.executeShellCommandSync(`printf '${statement}\\n' | rman target /`);
    session('CONFIGURE RETENTION POLICY TO REDUNDANCY 1;');
    session('BACKUP DATABASE PLUS ARCHIVELOG;');
    session('BACKUP DATABASE PLUS ARCHIVELOG;');
    expect(session('REPORT OBSOLETE;')).toMatch(/Backup Set\s+\d+\s/);
  });
});

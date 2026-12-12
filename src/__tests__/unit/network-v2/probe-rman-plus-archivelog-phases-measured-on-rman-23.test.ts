/**
 * BACKUP ... PLUS ARCHIVELOG measured on RMAN 23.26.4 (container ora, ARCHIVELOG, seven logs; measured through `backup validate database plus archivelog`, which runs the same three phases).
 * The compound form is THREE commands, each with its own `Starting backup` / `Finished backup`: (1) `current log archived` and the backup of the archived logs, (2) the datafile backup sets, (3) a new
 * `current log archived` and a backup of only the logs that appeared since (one log, sequence 60 there). The simulator ran the database first and the logs last, in one pass, and a NOT BACKED UP clause on an
 * archived log job leaked the datafile set announcement (`starting full datafile backup set`) into the log backup.
 * The same three phases wrap `backup validate tablespace|datafile ... plus archivelog` (measured), and `backup [validate] archivelog ... plus archivelog` is RMAN-03002 `failure of backup plus archivelog command` + RMAN-06042: those cases were added with that change and fall before it.
 * The plain `backup validate current controlfile|spfile|archivelog all` print the backup-set wording (`including current control file in backup set`, `backup set complete`, a one-row `List of Control File and SPFILE`; `current log archived` and the log table), and `plus archivelog` wraps them: those cases were added with that change and fall before it.
 * `backup validate database plus archivelog` runs the same three phases with validation tables (`starting archived log backup set`, `backup set complete`, the `List of Archived Logs` table, the existing datafile and `List of Control File and SPFILE` reports): its case was added with that change and falls alone before it.
 * Discriminated with git stash on src/terminal: all 4 cases fall (before the change the logs were backed up only after the database, so even the first-phase witness fell).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;
let out: string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  for (let index = 0; index < 3; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  out = shell.processLine('BACKUP DATABASE PLUS ARCHIVELOG;').output.join('\n');
});

describe('BACKUP DATABASE PLUS ARCHIVELOG', () => {
  it('is three commands with their own banners', () => {
    expect(out.match(/^Starting backup at /gm)?.length).toBe(3);
    expect(out.match(/^Finished backup at /gm)?.length).toBe(3);
  });

  it('backs up the logs, then the database, then the logs again', () => {
    const logs = [...out.matchAll(/starting archived log backup set/g)].map(match => match.index ?? 0);
    const datafiles = [...out.matchAll(/starting full datafile backup set/g)].map(match => match.index ?? 0);
    expect(logs.length).toBe(2);
    expect(datafiles.length).toBe(1);
    expect(logs[0]).toBeLessThan(datafiles[0]);
    expect(datafiles[0]).toBeLessThan(logs[1]);
  });

  it('the last phase only backs up the log that appeared since, without a datafile announcement', () => {
    const last = out.slice(out.lastIndexOf('Starting backup at '));
    expect(last).toContain('current log archived');
    expect(last.match(/input archived log thread=/g)?.length).toBe(1);
    expect(last).not.toContain('datafile backup set');
  });

  it('the first phase backs up every log', () => {
    const first = out.slice(0, out.indexOf('Finished backup at '));
    expect(first.match(/input archived log thread=/g)?.length).toBeGreaterThanOrEqual(3);
  });
});

describe('BACKUP VALIDATE DATABASE PLUS ARCHIVELOG', () => {
  it('validates the logs, the files and the control file, then the logs that appeared meanwhile', () => {
    const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
    const validated = shell.processLine('BACKUP VALIDATE DATABASE PLUS ARCHIVELOG;').output.join('\n');
    expect(validated.match(/^Starting backup at /gm)?.length).toBe(3);
    expect(validated.match(/^Finished backup at /gm)?.length).toBe(3);
    expect(validated.match(/current log archived/g)?.length).toBe(2);
    const tables = [...validated.matchAll(/List of Archived Logs\n=+\nThrd Seq +Status Blocks Failing Blocks Examined Name\n-[- ]*\n((?:\d+ +\d+ +OK[^\n]*\n)+)/g)].map(match => match[1].trim().split('\n').length);
    expect(tables.length).toBe(2);
    expect(tables[0]).toBeGreaterThanOrEqual(3);
    expect(tables[1]).toBe(1);
    expect(validated).toMatch(/List of Datafiles[\s\S]*List of Control File and SPFILE\n=+\n[\s\S]*Finished backup at/);
    expect(validated).not.toContain('Starting validate');
  });
});

describe('BACKUP VALIDATE TABLESPACE|DATAFILE ... PLUS ARCHIVELOG and the non-datafile refusal', () => {
  it.each(['BACKUP VALIDATE TABLESPACE USERS PLUS ARCHIVELOG;', 'BACKUP VALIDATE DATAFILE 1 PLUS ARCHIVELOG;'])('%s runs the three phases', line => {
    const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
    const validated = shell.processLine(line).output.join('\n');
    expect(validated.match(/^Starting backup at /gm)?.length).toBe(3);
    expect(validated.match(/List of Archived Logs/g)?.length).toBe(2);
    expect(validated).toContain('List of Datafiles');
  });

  it('PLUS ARCHIVELOG on an archived log backup is RMAN-06042', () => {
    const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
    expect(shell.processLine('BACKUP ARCHIVELOG ALL PLUS ARCHIVELOG;').output.join('\n')).toMatch(/RMAN-03002: failure of backup plus archivelog command at [^\n]*\nRMAN-06042: PLUS ARCHIVELOG option is not supported with non-datafile backups\s*$/);
  });
});

describe('BACKUP VALIDATE of the system files and of the logs', () => {
  const run = (line: string): string => ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell.processLine(line).output.join('\n');

  it('CURRENT CONTROLFILE and SPFILE print the backup-set wording and a one-row table', () => {
    expect(run('BACKUP VALIDATE CURRENT CONTROLFILE;')).toMatch(/Starting backup at \S+\n[\s\S]*channel ORA_DISK_1: starting full datafile backup set\nchannel ORA_DISK_1: specifying datafile\(s\) in backup set\nincluding current control file in backup set\nchannel ORA_DISK_1: backup set complete, elapsed time: \d\d:\d\d:\d\d\nList of Control File and SPFILE\n=+\nFile Type +Status Blocks Failing Blocks Examined\n-+[ -]*\nControl File +OK +0 +\d+ *\nFinished backup at/);
    const spfile = run('BACKUP VALIDATE SPFILE;');
    expect(spfile).toContain('including current SPFILE in backup set');
    expect(spfile).not.toMatch(/^Control File +OK/m);
  });

  it('ARCHIVELOG ALL archives the current log and validates every log as a backup set', () => {
    const out = run('BACKUP VALIDATE ARCHIVELOG ALL;');
    expect(out).toMatch(/Starting backup at \S+\n[\s\S]*current log archived\n[\s\S]*starting archived log backup set\n[\s\S]*input archived log thread=1 sequence=1 [\s\S]*List of Archived Logs\n=+\n[\s\S]*Finished backup at/);
  });

  it('PLUS ARCHIVELOG wraps the control file and SPFILE forms too', () => {
    expect(run('BACKUP VALIDATE SPFILE PLUS ARCHIVELOG;').match(/^Starting backup at /gm)?.length).toBe(3);
    expect(run('BACKUP VALIDATE CURRENT CONTROLFILE PLUS ARCHIVELOG;').match(/List of Control File and SPFILE/g)?.length).toBe(1);
  });
});

describe('BACKUP TABLESPACE|DATAFILE ... PLUS ARCHIVELOG (the same three commands, by symmetry with the measured validate forms)', () => {
  it.each(['BACKUP TABLESPACE USERS PLUS ARCHIVELOG;', 'BACKUP DATAFILE 1 PLUS ARCHIVELOG TAG PA1;'])('%s', line => {
    const out = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell.processLine(line).output.join('\n');
    expect(out.match(/^Starting backup at /gm)?.length).toBe(3);
    const logs = [...out.matchAll(/starting archived log backup set/g)].map(match => match.index ?? 0);
    const datafiles = [...out.matchAll(/starting full datafile backup set/g)].map(match => match.index ?? 0);
    expect(logs.length).toBe(2);
    expect(datafiles.length).toBe(1);
    expect(logs[0]).toBeLessThan(datafiles[0]);
    expect(datafiles[0]).toBeLessThan(logs[1]);
  });
});

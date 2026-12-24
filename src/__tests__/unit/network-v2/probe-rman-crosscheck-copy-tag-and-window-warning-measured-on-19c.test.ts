/**
 * CROSSCHECK COPY TAG and the RECOVERY WINDOW warning measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora; the one configure typed there was restored to its original explicit value; 5 forms).
 * `crosscheck copy tag <t>` with no tagged copy prints the datafile copy and control file copy notices only (a tag selects no archived log, and the archived log notice appears only when the repository holds no log); `report obsolete recovery window of 1000 days` and `report obsolete`
 * under `configure retention policy to recovery window of 1000 days` print `RMAN-07553: warning: RECOVERY WINDOW is more than CONTROL_FILE_RECORD_KEEP_TIME` (7 days by default) before the verdict.
 * Discriminated with git stash on src/terminal: 3 of the 5 cases fall; the two witnesses (the notice with no log, a window within the keep time) pass either way.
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
});

describe('CROSSCHECK COPY TAG', () => {
  it('with archived logs in the repository prints no archived log line at all', () => {
    for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
    for (let index = 0; index < 3; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
    const reopened = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
    const out = reopened.processLine('CROSSCHECK COPY TAG NOSUCH;').output.join('\n');
    expect(out).toContain('specification does not match any datafile copy in the repository');
    expect(out).toContain('specification does not match any control file copy in the repository');
    expect(out).not.toContain('archived log');
  });

  it('WITNESS: with no archived log the notice is still printed', () => {
    expect(run('CROSSCHECK COPY TAG NOSUCH;')).toMatch(/specification does not match any datafile copy in the repository\nspecification does not match any control file copy in the repository\nspecification does not match any archived log in the repository\n$/);
  });
});

describe('RECOVERY WINDOW warning', () => {
  it('REPORT OBSOLETE RECOVERY WINDOW OF 1000 DAYS warns before the verdict', () => {
    expect(run('REPORT OBSOLETE RECOVERY WINDOW OF 1000 DAYS;')).toMatch(/RMAN-07553: warning: RECOVERY WINDOW is more than CONTROL_FILE_RECORD_KEEP_TIME\nno obsolete backups found/);
  });

  it('the configured window warns too, after the policy lines', () => {
    run('CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF 1000 DAYS;');
    expect(run('REPORT OBSOLETE;')).toMatch(/RMAN retention policy is set to recovery window of 1000 days\nRMAN-07553: warning: [^\n]*\nno obsolete backups found/);
  });

  it('WITNESS: a window within the keep time prints no warning', () => {
    expect(run('REPORT OBSOLETE RECOVERY WINDOW OF 3 DAYS;')).not.toContain('RMAN-07553');
  });
});

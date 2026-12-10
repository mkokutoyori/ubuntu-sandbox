/**
 * RESTORE ARCHIVELOG and small commands measured on RMAN 23.26.4 (container ora, `rman target /` fed through stdin). RESTORE ARCHIVELOG [FROM SEQUENCE n [UNTIL SEQUENCE m]|UNTIL SEQUENCE n|SEQUENCE n] prints
 * `archived log for thread 1 with sequence N is already on disk as file <path>` for each selected log still on disk, then `restore not done; all files read only, offline, excluded, or already restored` when
 * nothing had to be restored (no `starting archived log restore` line); a selection that matches no log is RMAN-03002 + RMAN-20242 (`specification does not match any archived log in the repository`);
 * a log missing from disk and from every backup is RMAN-06026 + RMAN-06025 per log, newest first. SHOW AUXNAME and SHOW DB_UNIQUE_NAME print the header and `RMAN configuration has no stored or default parameters`;
 * SET COMMAND ID TO 'x' prints `executing command: SET COMMAND ID`; BACKUP DEVICE TYPE DISK DATABASE is BACKUP DATABASE and BACKUP DB_RECOVERY_FILE_DEST is BACKUP RECOVERY AREA.
 * Discriminated with git stash on src/terminal: all 7 cases fall (silent restore, unknown commands); the removed-log case is the witness built in the same lab that proves the restore path itself still works.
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
  for (let index = 0; index < 3; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
});

function session() {
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  return (line: string): string => created.subShell.processLine(line).output.join('\n');
}

describe('RESTORE ARCHIVELOG', () => {
  it('names the logs already on disk and says nothing was restored', () => {
    const out = session()('RESTORE ARCHIVELOG FROM SEQUENCE 2;');
    expect(out).toMatch(/archived log for thread 1 with sequence 2 is already on disk as file \S+\narchived log for thread 1 with sequence 3 is already on disk as file \S+\nrestore not done; all files read only, offline, excluded, or already restored\nFinished restore at /);
    expect(out).not.toContain('starting archived log restore');
  });

  it('SEQUENCE n and UNTIL SEQUENCE n select by number', () => {
    const text = session();
    expect(text('RESTORE ARCHIVELOG SEQUENCE 2;').match(/is already on disk/g)?.length).toBe(1);
    expect(text('RESTORE ARCHIVELOG UNTIL SEQUENCE 2;').match(/is already on disk/g)?.length).toBe(2);
  });

  it('a selection that matches no log is RMAN-20242', () => {
    expect(session()('RESTORE ARCHIVELOG FROM SEQUENCE 99;')).toMatch(/RMAN-03002: failure of restore command at \S+ \S+\nRMAN-20242: specification does not match any archived log in the repository$/);
  });

  it('WITNESS: a log removed from disk is restored from its backup', () => {
    const text = session();
    text("BACKUP ARCHIVELOG ALL TAG 'A1';");
    const names = lab.sql(lab.prod, 'SELECT name FROM v$archived_log ORDER BY sequence#;').split('\n').filter(line => line.startsWith('/')).map(line => line.trim());
    lab.prod.executeCommand(`rm -f ${names[0]}`);
    const out = text('RESTORE ARCHIVELOG SEQUENCE 1;');
    expect(out).toContain('starting archived log restore to default destination');
    expect(out).toContain('archived log thread=1 sequence=1');
  });
});

describe('small commands', () => {
  it('SHOW AUXNAME and SHOW DB_UNIQUE_NAME', () => {
    const text = session();
    expect(text('SHOW AUXNAME;')).toMatch(/RMAN configuration parameters for database with db_unique_name \S+ are:\nRMAN configuration has no stored or default parameters/);
    expect(text('SHOW DB_UNIQUE_NAME;')).toContain('RMAN configuration has no stored or default parameters');
  });

  it('SET COMMAND ID TO', () => {
    expect(session()("SET COMMAND ID TO 'x';")).toContain('executing command: SET COMMAND ID');
  });

  it('BACKUP DEVICE TYPE DISK DATABASE backs the database up', () => {
    const out = session()("BACKUP DEVICE TYPE DISK DATABASE TAG 'D1';");
    expect(out).toContain('starting full datafile backup set');
    expect(out).toContain('Finished backup at');
  });
});

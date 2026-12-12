/**
 * VALIDATE ARCHIVELOG ALL / RECOVERY FILES / RECOVERY AREA / DB_RECOVERY_FILE_DEST with archived logs, measured on RMAN 23.26.4 (container ora, ARCHIVELOG, five archived logs outside the recovery area; 3 cases).
 * `validate archivelog all` prints `starting validation of archived log`, `specifying archived log(s) for validation`, one `input archived log thread=T sequence=S RECID=R STAMP=N` line per log, the
 * `validation complete` line and a `List of Archived Logs` table (`Thrd Seq Status Blocks Failing Blocks Examined Name`, one row per log); `validate recovery files` is the same preceded by the datafile copy notice
 * and RMAN-06917 (it validates logs wherever they are); `validate recovery area` and `validate db_recovery_file_dest` only see files inside the recovery area, so with the logs elsewhere they print the
 * four `does not match` / `cancelled` lines. The simulator answered `unknown command` to all of them once archived logs existed.
 * Not measured and left as `unknown command`: a log inside the recovery area, a log missing from disk, datafile copies present. Block counts come from the size of the file (512-byte blocks, minimum 1), not measured.
 * Discriminated with git stash on src/terminal: all 3 cases fall (the recovery area forms with archived logs present were `unknown command` before, so the empty answer needed the fix too); there is no case that passes either way.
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
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  for (let index = 0; index < 3; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

const TABLE = /channel ORA_DISK_1: validation complete, elapsed time: \d\d:\d\d:\d\d\nList of Archived Logs\n=+\nThrd Seq     Status Blocks Failing Blocks Examined Name\n-+ -+ -+ -+ -+ -+\n1    1       OK     0              \d+ +\/\S+\n1    2       OK     0 +\d+ +\/\S+\n1    3       OK/;

describe('VALIDATE of archived logs', () => {
  it('ARCHIVELOG ALL lists the inputs and the table', () => {
    const out = run('VALIDATE ARCHIVELOG ALL;');
    expect(out).toMatch(/channel ORA_DISK_1: starting validation of archived log\nchannel ORA_DISK_1: specifying archived log\(s\) for validation\ninput archived log thread=1 sequence=1 RECID=\d+ STAMP=\d+\ninput archived log thread=1 sequence=2 /);
    expect(out).toMatch(TABLE);
    expect(out).toMatch(/Finished validate at \S+\s*$/);
  });

  it('RECOVERY FILES adds the datafile copy notice and RMAN-06917 before the same validation', () => {
    const out = run('VALIDATE RECOVERY FILES;');
    expect(out).toMatch(/specification does not match any datafile copy in the repository\nRMAN-06917: skipping backup sets; [^\n]*\nchannel ORA_DISK_1: starting validation of archived log/);
    expect(out).toMatch(TABLE);
  });

  it('RECOVERY AREA and DB_RECOVERY_FILE_DEST only see the recovery area', () => {
    for (const line of ['VALIDATE RECOVERY AREA;', 'VALIDATE DB_RECOVERY_FILE_DEST;']) {
      const out = run(line);
      expect(out).toMatch(/specification does not match any archived log in the repository\nspecification does not match any datafile copy in the repository\nspecification does not match any backup set in the repository\nvalidate cancelled because there are no files to validate/);
    }
  });

});

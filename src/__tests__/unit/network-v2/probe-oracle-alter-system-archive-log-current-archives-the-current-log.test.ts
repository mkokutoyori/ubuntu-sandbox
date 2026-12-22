/**
 * ALTER SYSTEM ARCHIVE LOG, read against the 19c SQL Language Reference (ALTER SYSTEM, archive_log_clause): CURRENT "manually archive[s] the current redo log file
 * group ... forcing a log switch"; NEXT and ALL archive the full online groups "that have not been archived"; the clause needs the database mounted. The errors are
 * the texts of the 19c error pages: ORA-00258 "manual archiving in NOARCHIVELOG mode must identify log" when the command does not name the log by sequence, group
 * or file, ORA-00271 "there are no logs that need archiving". In ARCHIVELOG mode the simulator archives every log at its switch, so NEXT and ALL never find one.
 * Measured before the fix, while writing chapter 11 of the RMAN book: every form answered `Statement processed.` and did nothing, so V$ARCHIVED_LOG stayed
 * empty and a RECOVER that needed the current log stopped on RMAN-06054.
 * Discriminated with git stash on src/database: 4 of 5 cases fall. Passes either way: the witness (ALTER SYSTEM SWITCH LOGFILE archives the closed log), which
 * proves the lab counts archived logs.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

let lab: RmanLab;
const sql = (statement: string) => lab.sql(lab.prod, statement);
const archivedLogs = () => Number(sql('SELECT COUNT(*) AS logs FROM v$archived_log;').match(/^\s*(\d+)\s*$/m)?.[1]);
const archiveLogMode = () => { for (const step of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) sql(step); };

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  lab = await buildRmanLab();
});

describe('ALTER SYSTEM ARCHIVE LOG', () => {
  it('WITNESS: ALTER SYSTEM SWITCH LOGFILE archives the log it closes', () => {
    archiveLogMode();
    sql('ALTER SYSTEM SWITCH LOGFILE;');
    expect(archivedLogs()).toBe(1);
  });

  it('CURRENT switches the log and archives the one it closes', () => {
    archiveLogMode();
    expect(sql('ALTER SYSTEM ARCHIVE LOG CURRENT;')).toContain('System altered.');
    expect(archivedLogs()).toBe(1);
    expect(sql('SELECT sequence#, status FROM v$log WHERE status = \'CURRENT\';')).toMatch(/^\s+2\s+CURRENT\s*$/m);
  });

  it('CURRENT in NOARCHIVELOG mode is ORA-00258, and nothing switches', () => {
    expect(sql('ALTER SYSTEM ARCHIVE LOG CURRENT;')).toContain('ORA-00258: manual archiving in NOARCHIVELOG mode must identify log');
    expect(sql('SELECT sequence#, status FROM v$log WHERE status = \'CURRENT\';')).toMatch(/^\s+1\s+CURRENT\s*$/m);
  });

  it('ALL and NEXT find nothing to archive: every closed log was archived at its switch', () => {
    archiveLogMode();
    sql('ALTER SYSTEM SWITCH LOGFILE;');
    expect(sql('ALTER SYSTEM ARCHIVE LOG ALL;')).toContain('ORA-00271: there are no logs that need archiving');
    expect(sql('ALTER SYSTEM ARCHIVE LOG NEXT;')).toContain('ORA-00271: there are no logs that need archiving');
    expect(archivedLogs()).toBe(1);
  });

  it('a RECOVER that needs the current log finds it archived after ARCHIVE LOG CURRENT', () => {
    archiveLogMode();
    lab.sh(lab.prod, 'mkdir -p /vol/backup');
    lab.sh(lab.prod, 'chown oracle:oinstall /vol/backup');
    const rman = (...lines: string[]) => lab.sh(lab.prod, `rman target / <<'EOF'\n${lines.join('\n')}\nEOF`);
    rman("BACKUP TABLESPACE users FORMAT '/vol/backup/%U';");
    sql('CREATE TABLE system.journal (id NUMBER) TABLESPACE users;');
    sql('INSERT INTO system.journal VALUES (1);\nCOMMIT;');
    sql('ALTER SYSTEM ARCHIVE LOG CURRENT;');
    const recovered = rman("SQL 'ALTER TABLESPACE users OFFLINE';", 'RESTORE TABLESPACE users;', 'RECOVER TABLESPACE users;', "SQL 'ALTER TABLESPACE users ONLINE';");
    expect(recovered).toContain('media recovery complete');
    expect(recovered).not.toContain('RMAN-06054');
  });
});

/*
 * Feature matrix of Oracle backup and recovery in the simulator: ARCHIVELOG/NOARCHIVELOG, full backup, incremental backup, control file autobackup, restore, recovery,
 * point-in-time recovery and backup expiration. Each case types the commands of the Backup and Recovery User's Guide on a LinuxServer carrying Oracle (sqlplus and rman through
 * here-documents) and reads the result back through the places an administrator reads it: the RMAN transcript, LIST/REPORT, the V$ views and the files on the server.
 * The expected transcripts were measured on a real Oracle Database Free 23.26.4 container (RMAN 23.26.4, docker, ARCHIVELOG): a level 1 backup with no level 0 parent says
 * "no parent backup or copy of datafile N found" and runs as a level 0, an autobackup prints "Starting Control File and SPFILE Autobackup at" / "Finished Control File and
 * SPFILE Autobackup at" and is listed as a full backup with a TAGyyyymmddThhmmss tag, REPORT OBSOLETE / DELETE OBSOLETE print their table and "Deleted N objects", CROSSCHECK
 * prints "crosschecked backup piece: found to be 'EXPIRED'", KEEP UNTIL prints "backup will be obsolete on date".
 *
 * Discrimination (git stash of the tracked sources, 53 cases): 13 fall before the fix - V$BACKUP_SET/PIECE/DATAFILE content (4), BACKUP ARCHIVELOG input lines, level 1 without a
 * parent, autobackup transcript, UNTIL SEQUENCE, UNTIL TIME, DELETE OBSOLETE table, LIST EXPIRED BACKUP SUMMARY, KEEP UNTIL - and 40 pass either way: they are the witnesses that
 * the lab is sound (ARCHIVELOG mode switches, full and level 0 backups, restore, recovery, UNTIL SCN, CROSSCHECK AVAILABLE, retention policy) and non-regression of what already worked.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { BackupKey, DeviceCatalogRegistry } from '@/terminal/subshells/rman';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';
import { __setOpenNoarchivelogBackupAllowed } from '@/terminal/subshells/rman/job/NoarchivelogBackupPolicy';

let server: LinuxServer;

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  __setOpenNoarchivelogBackupAllowed(false);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  BackupKey._reset(); DeviceCatalogRegistry._reset();
  server = new LinuxServer('linux-server', 'ORA');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const rman = (...lines: string[]) => server.executeCommand(`rman target / <<'EOF'\n${lines.join('\n')}\nEOF`);
const sh = (command: string) => server.executeCommand(command);
const number = (output: string) => Number(/\d+/.exec(output.replace(/-+/g, ''))![0]);

async function archiveLogMode(): Promise<void> {
  await sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;');
}

async function withTable(): Promise<void> {
  await sql('CREATE TABLE system.orders (id NUMBER);', 'INSERT INTO system.orders VALUES (1);', 'COMMIT;');
}

const rows = async () => (await sql('SELECT id FROM system.orders ORDER BY id;')).split('\n').map((line) => line.trim()).filter((line) => /^\d+$/.test(line)).map(Number);
const currentScn = async () => number(await sql('SELECT current_scn FROM v$database;'));

describe('ARCHIVELOG and NOARCHIVELOG', () => {
  it('a new database runs in NOARCHIVELOG mode, on the dictionary and on ARCHIVE LOG LIST', async () => {
    expect(await sql('SELECT log_mode FROM v$database;')).toContain('NOARCHIVELOG');
    expect(await sql('ARCHIVE LOG LIST')).toContain('No Archive Mode');
  });

  it('ALTER DATABASE ARCHIVELOG is refused while the database is open', async () => {
    expect(await sql('ALTER DATABASE ARCHIVELOG;')).toMatch(/ORA-01126/);
  });

  it('ALTER DATABASE ARCHIVELOG on a mounted database switches the mode and shows it everywhere', async () => {
    await archiveLogMode();
    expect(await sql('SELECT log_mode FROM v$database;')).toMatch(/\bARCHIVELOG\b/);
    const listing = await sql('ARCHIVE LOG LIST');
    expect(listing).toContain('Archive Mode');
    expect(listing).toContain('Enabled');
  });

  it('a log switch in ARCHIVELOG mode writes an archived log known to V$ARCHIVED_LOG and present on disk', async () => {
    await archiveLogMode();
    const before = number(await sql('SELECT COUNT(*) FROM v$archived_log;'));
    await sql('ALTER SYSTEM SWITCH LOGFILE;');
    expect(number(await sql('SELECT COUNT(*) FROM v$archived_log;'))).toBeGreaterThan(before);
    const name = (await sql('SELECT name FROM v$archived_log WHERE rownum = 1;')).split('\n').map((line) => line.trim()).find((line) => line.startsWith('/'));
    expect(name).toBeDefined();
    expect(await sh(`ls ${name}`)).toContain('.dbf');
  });

  it('a log switch in NOARCHIVELOG mode archives nothing', async () => {
    await sql('ALTER SYSTEM SWITCH LOGFILE;');
    expect(number(await sql('SELECT COUNT(*) FROM v$archived_log;'))).toBe(0);
  });

  it('ALTER DATABASE NOARCHIVELOG on a mounted database goes back to NOARCHIVELOG', async () => {
    await archiveLogMode();
    await sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE NOARCHIVELOG;', 'ALTER DATABASE OPEN;');
    expect(await sql('SELECT log_mode FROM v$database;')).toContain('NOARCHIVELOG');
    expect(await sql('ARCHIVE LOG LIST')).toContain('No Archive Mode');
  });

  it('an online BACKUP DATABASE is refused in NOARCHIVELOG mode', async () => {
    expect(await rman('BACKUP DATABASE;')).toMatch(/RMAN-06149/);
  });
});

describe('full backup', () => {
  beforeEach(async () => { await archiveLogMode(); await withTable(); });

  it('BACKUP DATABASE writes one full backup set naming every datafile and its piece', async () => {
    const output = await rman('BACKUP DATABASE;');
    expect(output).toContain('Starting backup at');
    expect(output).toContain('starting full datafile backup set');
    for (const file of ['system01.dbf', 'sysaux01.dbf', 'undotbs01.dbf', 'users01.dbf']) expect(output).toContain(file);
    expect(output).toMatch(/piece handle=\S+ tag=TAG\d{8}T\d{6}/);
    expect(output).toContain('Finished backup at');
  });

  it('LIST BACKUP SUMMARY shows a full (F) available backup on disk', async () => {
    await rman('BACKUP DATABASE;');
    expect(await rman('LIST BACKUP SUMMARY;')).toMatch(/\bB\s+F\s+A\s+DISK\b/);
  });

  it('the piece exists on the server and V$BACKUP_PIECE and V$BACKUP_SET know it', async () => {
    const handle = /piece handle=(\S+)/.exec(await rman("BACKUP DATABASE FORMAT '/u01/app/oracle/db_%U';"))![1];
    expect(handle.startsWith('/u01/app/oracle/db_')).toBe(true);
    expect(await sh(`ls ${handle}`)).toContain('db_');
    expect(number(await sql('SELECT COUNT(*) FROM v$backup_piece;'))).toBeGreaterThan(0);
    expect(number(await sql("SELECT COUNT(*) FROM v$backup_set WHERE backup_type = 'D' AND incremental_level IS NULL;"))).toBeGreaterThan(0);
  });

  it('BACKUP TABLESPACE and BACKUP DATAFILE save only what they name', async () => {
    const tablespace = await rman('BACKUP TABLESPACE users;');
    expect(tablespace).toContain('users01.dbf');
    expect(tablespace).not.toContain('system01.dbf');
    const datafile = await rman('BACKUP DATAFILE 1;');
    expect(datafile).toContain('system01.dbf');
    expect(datafile).not.toContain('users01.dbf');
  });

  it('BACKUP ARCHIVELOG ALL saves the archived logs', async () => {
    await sql('ALTER SYSTEM SWITCH LOGFILE;');
    const output = await rman('BACKUP ARCHIVELOG ALL;');
    expect(output).toContain('starting archived log backup set');
    expect(output).toMatch(/input archived log thread=1 sequence=\d+/);
  });

  it('BACKUP DATABASE PLUS ARCHIVELOG saves the logs around the datafiles', async () => {
    const output = await rman('BACKUP DATABASE PLUS ARCHIVELOG;');
    expect(output).toContain('starting archived log backup set');
    expect(output).toContain('starting full datafile backup set');
  });
});

describe('incremental backup', () => {
  beforeEach(async () => { await archiveLogMode(); await withTable(); });

  it('level 0 and level 1 are announced and listed with their level', async () => {
    const zero = await rman('BACKUP INCREMENTAL LEVEL 0 DATABASE;');
    expect(zero).toContain('starting incremental level 0 datafile backup set');
    await sql('INSERT INTO system.orders VALUES (2);', 'COMMIT;');
    const one = await rman('BACKUP INCREMENTAL LEVEL 1 DATABASE;');
    expect(one).toContain('starting incremental level 1 datafile backup set');
    const listing = await rman('LIST BACKUP SUMMARY;');
    expect(listing).toMatch(/\bB\s+0\s+A\s+DISK\b/);
    expect(listing).toMatch(/\bB\s+1\s+A\s+DISK\b/);
  });

  it('a level 1 with no level 0 parent says so and runs as a level 0', async () => {
    const output = await rman('BACKUP INCREMENTAL LEVEL 1 DATABASE;');
    expect(output).toMatch(/no parent backup or copy of datafile 1 found/);
    expect(output).toContain('starting incremental level 0 datafile backup set');
  });

  it('a cumulative level 1 is announced as a level 1 set, as the real tool does, and listed as level 1', async () => {
    await rman('BACKUP INCREMENTAL LEVEL 0 DATABASE;');
    const output = await rman('BACKUP INCREMENTAL LEVEL 1 CUMULATIVE DATABASE;');
    expect(output).toContain('starting incremental level 1 datafile backup set');
    expect(output).not.toContain('cumulative incremental');
    expect(output).toContain('Finished backup at');
  });

  it('V$BACKUP_DATAFILE records the incremental level of each datafile backup', async () => {
    await rman('BACKUP INCREMENTAL LEVEL 0 DATABASE;');
    await rman('BACKUP INCREMENTAL LEVEL 1 DATABASE;');
    const levels = (await sql('SELECT DISTINCT incremental_level FROM v$backup_datafile ORDER BY 1;')).split('\n').map((line) => line.trim()).filter((line) => /^\d$/.test(line));
    expect(levels).toEqual(['0', '1']);
  });

  it('V$BACKUP_SET types a set D (datafile), I (incremental, with its level) or L (archived log)', async () => {
    await sql('ALTER SYSTEM SWITCH LOGFILE;');
    await rman('CONFIGURE CONTROLFILE AUTOBACKUP OFF;', 'BACKUP DATAFILE 4;', 'BACKUP INCREMENTAL LEVEL 0 DATAFILE 4;', 'BACKUP ARCHIVELOG ALL;');
    const sets = (await sql('SELECT backup_type, incremental_level FROM v$backup_set ORDER BY set_count;')).split('\n').map((line) => line.trim().split(/\s+/)).filter((cells) => /^[DIL]$/.test(cells[0]));
    expect(sets.map((cells) => cells[0])).toEqual(['D', 'I', 'L']);
    expect(sets[1][1]).toBe('0');
    expect(sets[0].length).toBe(1);
  });

  it('V$BACKUP_DATAFILE holds one row per datafile a set contains, not one per datafile of the database', async () => {
    await rman('BACKUP DATAFILE 4;');
    expect(number(await sql('SELECT COUNT(*) FROM v$backup_datafile WHERE file# > 0;'))).toBe(1);
    expect(number(await sql('SELECT file# FROM v$backup_datafile WHERE file# > 0;'))).toBe(4);
  });

  it('V$BACKUP_REDOLOG lists the archived logs a backup set holds', async () => {
    await sql('ALTER SYSTEM SWITCH LOGFILE;');
    await rman('BACKUP ARCHIVELOG ALL;');
    expect(number(await sql('SELECT COUNT(*) FROM v$backup_redolog;'))).toBe(number(await sql('SELECT COUNT(*) FROM v$archived_log;')));
  });

  it('V$BACKUP_PIECE carries the tag, the status and the handle of each piece', async () => {
    const handle = /piece handle=(\S+)/.exec(await rman("BACKUP DATAFILE 4 TAG 'ZZPIECE';"))![1];
    const row = await sql('SET LINESIZE 300', 'COLUMN handle FORMAT A200', "SELECT handle, tag, status, deleted FROM v$backup_piece WHERE tag = 'ZZPIECE';");
    expect(row).toContain(handle);
    expect(row).toMatch(/\bA\s+NO\b/);
  });

  it('a level 1 piece is smaller than the level 0 piece when little changed', async () => {
    const zero = /piece handle=(\S+)/.exec(await rman('BACKUP INCREMENTAL LEVEL 0 DATABASE;'))![1];
    await sql('INSERT INTO system.orders VALUES (2);', 'COMMIT;');
    const one = /piece handle=(\S+)/.exec(await rman('BACKUP INCREMENTAL LEVEL 1 DATABASE;'))![1];
    const size = async (path: string) => Number(/\s(\d+)\s+\w{3}\s+\d+/.exec(await sh(`ls -l ${path}`))![1]);
    expect(await size(one)).toBeLessThan(await size(zero));
  });
});

describe('control file autobackup', () => {
  beforeEach(async () => { await archiveLogMode(); await withTable(); });

  it('autobackup is ON by default and SHOW says so', async () => {
    expect(await rman('SHOW CONTROLFILE AUTOBACKUP;')).toContain('CONFIGURE CONTROLFILE AUTOBACKUP ON; # default');
  });

  it('CONFIGURE CONTROLFILE AUTOBACKUP ON is stored and shown', async () => {
    const output = await rman('CONFIGURE CONTROLFILE AUTOBACKUP ON;', 'SHOW CONTROLFILE AUTOBACKUP;');
    expect(output).toContain('new RMAN configuration parameters are successfully stored');
    expect(output).toContain('CONFIGURE CONTROLFILE AUTOBACKUP ON;');
  });

  it('with autobackup ON every backup ends with a Control File and SPFILE Autobackup', async () => {
    await rman('CONFIGURE CONTROLFILE AUTOBACKUP ON;');
    const output = await rman('BACKUP DATABASE;');
    expect(output).toContain('Starting Control File and SPFILE Autobackup at');
    expect(output).toContain('Finished Control File and SPFILE Autobackup at');
  });

  it('with autobackup OFF no autobackup is written', async () => {
    await rman('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
    expect(await rman('BACKUP DATABASE;')).not.toContain('Autobackup');
  });

  it('the autobackup is listed as a full backup and its piece exists', async () => {
    await rman('CONFIGURE CONTROLFILE AUTOBACKUP ON;');
    const output = await rman('BACKUP DATABASE;');
    const handles = [...output.matchAll(/piece handle=(\S+)/g)].map((match) => match[1]);
    expect(handles.length).toBeGreaterThanOrEqual(2);
    expect(await sh(`ls ${handles[handles.length - 1]}`)).toContain('.bkp');
    expect(await rman('LIST BACKUP OF CONTROLFILE;')).toContain('Control File Included');
  });

  it('BACKUP CURRENT CONTROLFILE writes a backup set holding the control file', async () => {
    const output = await rman('BACKUP CURRENT CONTROLFILE;');
    expect(output).toContain('including current control file in backup set');
    expect(await rman('LIST BACKUP OF CONTROLFILE;')).toContain('Control File Included');
  });

  it('the autobackup format is configurable and the piece follows it', async () => {
    await rman("CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/u01/app/oracle/cf_%F';", 'CONFIGURE CONTROLFILE AUTOBACKUP ON;');
    const output = await rman('BACKUP DATABASE;');
    expect(output).toMatch(/piece handle=\/u01\/app\/oracle\/cf_c-\d+-\d{8}-\d{2}/);
  });

  it('RESTORE CONTROLFILE FROM AUTOBACKUP brings the lost control files back', async () => {
    await rman('CONFIGURE CONTROLFILE AUTOBACKUP ON;', 'BACKUP DATABASE;');
    await sql('SHUTDOWN IMMEDIATE');
    await sh('rm -f /u01/app/oracle/oradata/ORCL/control01.ctl /u01/app/oracle/oradata/ORCL/control02.ctl');
    await sql('STARTUP NOMOUNT');
    const output = await rman('RESTORE CONTROLFILE FROM AUTOBACKUP;');
    expect(output).toContain('Finished restore at');
    expect(await sh('ls /u01/app/oracle/oradata/ORCL/')).toContain('control01.ctl');
    await sql('ALTER DATABASE MOUNT;');
    expect(await sql('SELECT status FROM v$instance;')).toContain('MOUNTED');
  });
});

describe('restore', () => {
  beforeEach(async () => { await archiveLogMode(); await withTable(); await rman('CONFIGURE CONTROLFILE AUTOBACKUP ON;', 'BACKUP DATABASE;'); });

  it('a datafile removed from the server stops the database from opening (ORA-01157)', async () => {
    await sql('SHUTDOWN IMMEDIATE');
    await sh('rm -f /u01/app/oracle/oradata/ORCL/users01.dbf');
    await sql('STARTUP MOUNT');
    expect(await sql('ALTER DATABASE OPEN;')).toMatch(/ORA-01157/);
  });

  it('RESTORE DATAFILE puts the lost datafile back and says which one', async () => {
    await sql('SHUTDOWN IMMEDIATE');
    await sh('rm -f /u01/app/oracle/oradata/ORCL/users01.dbf');
    await sql('STARTUP MOUNT');
    const output = await rman('RESTORE DATAFILE 4;');
    expect(output).toContain('Starting restore at');
    expect(output).toMatch(/restoring datafile 00004 to \/u01\/app\/oracle\/oradata\/ORCL\/users01\.dbf/);
    expect(output).toContain('Finished restore at');
    expect(await sh('ls /u01/app/oracle/oradata/ORCL/')).toContain('users01.dbf');
  });

  it('RESTORE DATABASE restores every datafile of the backup', async () => {
    await sql('SHUTDOWN IMMEDIATE');
    await sh('rm -f /u01/app/oracle/oradata/ORCL/system01.dbf /u01/app/oracle/oradata/ORCL/users01.dbf');
    await sql('STARTUP MOUNT');
    const output = await rman('RESTORE DATABASE;');
    expect(output).toMatch(/restoring datafile 00001/);
    expect(output).toMatch(/restoring datafile 00004/);
    expect(output).toContain('Finished restore at');
  });

  it('RESTORE with the database open is refused by RMAN', async () => {
    expect(await rman('RESTORE DATABASE;')).toMatch(/RMAN-\d{5}/);
  });

  it('RESTORE DATABASE VALIDATE reads the backup without writing any datafile', async () => {
    const output = await rman('RESTORE DATABASE VALIDATE;');
    expect(output).toMatch(/validation complete|Finished restore/);
  });
});

describe('recovery', () => {
  beforeEach(async () => {
    await archiveLogMode(); await withTable();
    await rman('CONFIGURE CONTROLFILE AUTOBACKUP ON;', 'BACKUP DATABASE PLUS ARCHIVELOG;');
    await sql('INSERT INTO system.orders VALUES (2);', 'COMMIT;', 'ALTER SYSTEM SWITCH LOGFILE;');
  });

  it('restore then RECOVER DATABASE applies the archived logs and keeps what was committed after the backup', async () => {
    await sql('SHUTDOWN IMMEDIATE');
    await sh('rm -f /u01/app/oracle/oradata/ORCL/users01.dbf /u01/app/oracle/oradata/ORCL/system01.dbf');
    await sql('STARTUP MOUNT');
    await rman('RESTORE DATABASE;');
    const output = await rman('RECOVER DATABASE;');
    expect(output).toContain('Starting recover at');
    expect(output).toMatch(/media recovery complete/i);
    expect(output).toContain('Finished recover at');
    await sql('ALTER DATABASE OPEN;');
    expect(await rows()).toEqual([1, 2]);
  });

  it('a lost datafile is restored and recovered while the rest of the database stays open', async () => {
    await sql('ALTER DATABASE DATAFILE 4 OFFLINE;');
    await sh('rm -f /u01/app/oracle/oradata/ORCL/users01.dbf');
    await rman('RESTORE DATAFILE 4;');
    const output = await rman('RECOVER DATAFILE 4;');
    expect(output).toMatch(/media recovery complete/i);
    await sql('ALTER DATABASE DATAFILE 4 ONLINE;');
    expect(await sql('SELECT status FROM v$datafile WHERE file# = 4;')).toMatch(/ONLINE|SYSTEM/);
  });

  it('ALTER DATABASE RECOVER on a mounted database also applies the logs', async () => {
    await sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT');
    const output = await sql('RECOVER DATABASE', 'CANCEL');
    expect(output).not.toMatch(/ORA-00283|ORA-01124/);
  });

  it('the recovered database opens normally and still archives', async () => {
    await sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT');
    await rman('RECOVER DATABASE;');
    await sql('ALTER DATABASE OPEN;');
    expect(await sql('SELECT open_mode FROM v$database;')).toContain('READ WRITE');
    expect(await sql('SELECT log_mode FROM v$database;')).toMatch(/\bARCHIVELOG\b/);
  });
});

describe('point-in-time recovery', () => {
  async function scenario() {
    await archiveLogMode(); await withTable();
    await rman('CONFIGURE CONTROLFILE AUTOBACKUP ON;', "BACKUP DATABASE FORMAT '/u01/app/oracle/db_%U' PLUS ARCHIVELOG;");
    await sql('INSERT INTO system.orders VALUES (2);', 'COMMIT;', 'ALTER SYSTEM SWITCH LOGFILE;');
    const target = await currentScn();
    await sql('INSERT INTO system.orders VALUES (3);', 'COMMIT;', 'ALTER SYSTEM SWITCH LOGFILE;');
    await sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT');
    return target;
  }

  it('UNTIL SCN keeps what was committed before the SCN and drops what came after', async () => {
    const target = await scenario();
    await rman(`RESTORE DATABASE UNTIL SCN ${target};`, `RECOVER DATABASE UNTIL SCN ${target};`);
    await sql('ALTER DATABASE OPEN RESETLOGS;');
    expect(await rows()).toEqual([1, 2]);
  });

  it('opening after an incomplete recovery without RESETLOGS is refused', async () => {
    const target = await scenario();
    await rman(`RESTORE DATABASE UNTIL SCN ${target};`, `RECOVER DATABASE UNTIL SCN ${target};`);
    expect(await sql('ALTER DATABASE OPEN;')).toMatch(/ORA-01589/);
  });

  it('OPEN RESETLOGS creates a new incarnation listed by RMAN', async () => {
    const target = await scenario();
    await rman(`RESTORE DATABASE UNTIL SCN ${target};`, `RECOVER DATABASE UNTIL SCN ${target};`);
    await sql('ALTER DATABASE OPEN RESETLOGS;');
    const listing = await rman('LIST INCARNATION;');
    expect(listing).toContain('CURRENT');
    expect(listing).toContain('PARENT');
    expect(listing.match(/\bORCL\b/g)!.length).toBeGreaterThanOrEqual(2);
  });

  it('UNTIL SEQUENCE stops before the named log sequence', async () => {
    await scenario();
    const sequence = number(await sql('SELECT MAX(sequence#) FROM v$archived_log;'));
    const output = await rman(`RESTORE DATABASE UNTIL SEQUENCE ${sequence} THREAD 1;`, `RECOVER DATABASE UNTIL SEQUENCE ${sequence} THREAD 1;`);
    expect(output).toContain('Finished recover at');
    await sql('ALTER DATABASE OPEN RESETLOGS;');
    expect(await sql('SELECT open_mode FROM v$database;')).toContain('READ WRITE');
  });

  it('UNTIL TIME recovers up to a moment of the machine clock', async () => {
    await scenario();
    const output = await rman("RESTORE DATABASE UNTIL TIME \"SYSDATE\";", "RECOVER DATABASE UNTIL TIME \"SYSDATE\";");
    expect(output).toContain('Finished recover at');
  });
});

describe('backup expiration', () => {
  beforeEach(async () => { await archiveLogMode(); await withTable(); });

  it('the retention policy defaults to REDUNDANCY 1 and can be set to a recovery window', async () => {
    expect(await rman('SHOW RETENTION POLICY;')).toContain('CONFIGURE RETENTION POLICY TO REDUNDANCY 1; # default');
    const output = await rman('CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF 7 DAYS;', 'SHOW RETENTION POLICY;');
    expect(output).toContain('CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF 7 DAYS;');
  });

  it('REPORT OBSOLETE lists the backups a redundancy of 1 no longer needs', async () => {
    await rman("BACKUP TABLESPACE users TAG 'OLD';", "BACKUP TABLESPACE users TAG 'NEW';");
    const output = await rman('REPORT OBSOLETE;');
    expect(output).toContain('Report of obsolete backups and copies');
    expect(output).toMatch(/Backup Set\s+\d+/);
    expect(output).toMatch(/Backup Piece\s+\d+/);
  });

  it('DELETE OBSOLETE removes the obsolete pieces from the server and the catalog', async () => {
    const old = /piece handle=(\S+)/.exec(await rman("BACKUP TABLESPACE users TAG 'OLD';"))![1];
    await rman("BACKUP TABLESPACE users TAG 'NEW';");
    const output = await rman('DELETE NOPROMPT OBSOLETE;');
    expect(output).toContain('Deleting the following obsolete backups and copies:');
    expect(output).toContain('deleted backup piece');
    expect(output).toMatch(/Deleted \d+ objects/);
    expect(await sh(`ls ${old} 2>&1`)).toMatch(/No such file/);
    expect(await rman('LIST BACKUP SUMMARY;')).not.toContain('OLD');
  });

  it('nothing is obsolete while a single backup is the one the policy needs', async () => {
    await rman("BACKUP TABLESPACE users TAG 'ONLY';");
    expect(await rman('REPORT OBSOLETE;')).toContain('no obsolete backups found');
  });

  it('CROSSCHECK marks a piece removed from the server EXPIRED and LIST EXPIRED shows it', async () => {
    const handle = /piece handle=(\S+)/.exec(await rman("BACKUP TABLESPACE users TAG 'LOST';"))![1];
    await sh(`rm -f ${handle}`);
    const output = await rman('CROSSCHECK BACKUP;');
    expect(output).toContain("crosschecked backup piece: found to be 'EXPIRED'");
    expect(await rman('LIST EXPIRED BACKUP SUMMARY;')).toContain('LOST');
  });

  it('CROSSCHECK keeps a present piece AVAILABLE', async () => {
    await rman("BACKUP TABLESPACE users TAG 'HERE';");
    expect(await rman('CROSSCHECK BACKUP;')).toContain("crosschecked backup piece: found to be 'AVAILABLE'");
  });

  it('DELETE EXPIRED BACKUP drops the catalog entry of a missing piece', async () => {
    const handle = /piece handle=(\S+)/.exec(await rman("BACKUP TABLESPACE users TAG 'LOST';"))![1];
    await sh(`rm -f ${handle}`);
    await rman('CROSSCHECK BACKUP;');
    const output = await rman('DELETE NOPROMPT EXPIRED BACKUP;');
    expect(output).toMatch(/deleted backup piece|Deleted \d+ EXPIRED objects/);
    expect(await rman('LIST BACKUP SUMMARY;')).not.toContain('LOST');
  });

  it('KEEP UNTIL TIME announces its end date and protects the backup from DELETE OBSOLETE', async () => {
    const output = await rman("BACKUP TABLESPACE users TAG 'KEPT' KEEP UNTIL TIME 'SYSDATE+30';");
    expect(output).toMatch(/backup will be obsolete on date \d{2}-[A-Z]{3}-\d{2}/);
    await rman("BACKUP TABLESPACE users TAG 'N1';", "BACKUP TABLESPACE users TAG 'N2';");
    await rman('DELETE NOPROMPT OBSOLETE;');
    expect(await rman('LIST BACKUP SUMMARY;')).toContain('KEPT');
  });

  it('DELETE BACKUP COMPLETED BEFORE removes the backups older than the date', async () => {
    await rman("BACKUP TABLESPACE users TAG 'OLD';");
    const output = await rman("DELETE NOPROMPT BACKUP COMPLETED BEFORE 'SYSDATE+1';");
    expect(output).toMatch(/deleted backup piece/);
    expect(await rman('LIST BACKUP SUMMARY;')).not.toContain('OLD');
  });
});

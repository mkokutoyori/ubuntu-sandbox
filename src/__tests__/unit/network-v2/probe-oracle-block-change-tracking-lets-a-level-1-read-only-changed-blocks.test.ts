/**
 * Block change tracking, read against the 19c Backup and Recovery User's Guide ("Using Block Change Tracking to Improve Incremental Backup Performance") and the
 * 19c Reference (V$BLOCK_CHANGE_TRACKING): ALTER DATABASE ENABLE BLOCK CHANGE TRACKING [USING FILE 'name' [REUSE]] creates one tracking file for the database, an
 * Oracle managed file under DB_CREATE_FILE_DEST when no name is given; the file starts at 10 MB, grows by 10 MB and keeps at least 320 KB per data file; DISABLE
 * removes it; V$BLOCK_CHANGE_TRACKING shows STATUS, FILENAME and BYTES. The file keeps eight bitmaps, switched before each backup, and a level 1 is optimized only
 * when its parent was taken after the start of the oldest bitmap, so a cumulative level 1 after a level 0 and seven differential ones scans the whole file again.
 * The errors are the texts of the 19c error pages: ORA-19773 without a name nor DB_CREATE_FILE_DEST, ORA-19752 when tracking is already on, ORA-19759 when it is
 * off, ORA-19751 when the file cannot be created. The stack under ORA-19751 (ORA-19750 naming the file, then ORA-27038) follows the layering of the other file
 * creation errors; it is inferred, not captured. The background process is CTWR, the "Change Tracking Writer Process" of the 19c Reference.
 * A restore restarts the tracking ("the database resets the block change tracking file and starts tracking changes again"), and the tracking file, a fact of the
 * control file, survives an export and an import of the topology.
 * Measured before the fix: ALTER DATABASE ENABLE BLOCK CHANGE TRACKING answered `Database altered.` and changed nothing, V$BLOCK_CHANGE_TRACKING did not exist,
 * and V$BACKUP_DATAFILE said USED_CHANGE_TRACKING NO for every backup.
 * Discriminated with git stash on src/database, src/terminal and src/adapters: 10 of 12 cases fall. Pass either way: the witness (a level 1 without tracking reads
 * every occupied block), which proves the lab reads V$BACKUP_DATAFILE, and the level 1 whose level 0 predates the tracking (non-regression: it must still scan).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { BackupKey, DeviceCatalogRegistry } from '@/terminal/subshells/rman';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import type { LinuxServer } from '@/network/devices/LinuxServer';

let lab: RmanLab;
const TRACKING = '/u01/app/oracle/oradata/ORCL/tracking.chg';
const PHOTOS = '/u01/app/oracle/oradata/ORCL/photos01.dbf';
const rman = (...lines: string[]) => lab.sh(lab.prod, `rman target / <<'EOF'\n${lines.join('\n')}\nEOF`);
const sql = (statement: string) => lab.sql(lab.prod, statement);
const backupPhotos = (level: string) => rman(`BACKUP INCREMENTAL LEVEL ${level} TABLESPACE photos FORMAT '/vol/backup/%U';`);
const lastPhotosBackup = () => {
  const rows = [...sql("SELECT incremental_level, used_change_tracking, blocks, blocks_read FROM v$backup_datafile WHERE file# = (SELECT file_id FROM dba_data_files WHERE tablespace_name = 'PHOTOS') ORDER BY recid;")
    .matchAll(/^\s*(\d)\s+(YES|NO)\s+(\d+)\s+(\d+)\s*$/gm)];
  const [, level, used, blocks, read] = rows[rows.length - 1];
  return { level: Number(level), used, blocks: Number(blocks), read: Number(read) };
};
const touchOneRow = () => sql("UPDATE portraits SET image = 'retouchee' WHERE id = 1000;\nCOMMIT;");
const elapsedOf = (output: string) => output.match(/backup set complete, elapsed time: (\S+)/)?.[1];

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset(); BackupKey._reset(); DeviceCatalogRegistry._reset();
  lab = await buildRmanLab();
  lab.sh(lab.prod, 'mkdir -p /vol/backup');
  lab.sh(lab.prod, 'chown oracle:oinstall /vol/backup');
  sql(`CREATE TABLESPACE photos DATAFILE '${PHOTOS}' SIZE 30M;`);
  sql('CREATE TABLE portraits (id NUMBER, image VARCHAR2(200)) TABLESPACE photos;');
  sql("INSERT INTO portraits SELECT level, RPAD('photo', 200, 'x') FROM dual CONNECT BY level <= 2000;\nCOMMIT;");
});

describe('block change tracking', () => {
  it('WITNESS: without tracking, a level 1 reads every occupied block', () => {
    backupPhotos('0');
    touchOneRow();
    backupPhotos('1');
    const level1 = lastPhotosBackup();
    expect(level1).toMatchObject({ level: 1, used: 'NO', blocks: 2 });
    expect(level1.read).toBeGreaterThan(20);
  });

  it('ENABLE ... USING FILE creates the 10 MB tracking file and V$BLOCK_CHANGE_TRACKING shows it', () => {
    expect(sql('SELECT status, filename, bytes FROM v$block_change_tracking;')).toMatch(/^DISABLED\s*$/m);
    expect(sql(`ALTER DATABASE ENABLE BLOCK CHANGE TRACKING USING FILE '${TRACKING}';`)).toContain('Database altered.');
    expect(sql('SELECT status, filename, bytes FROM v$block_change_tracking;')).toMatch(new RegExp(`^ENABLED\\s+${TRACKING}\\s+10485760\\s*$`, 'm'));
    expect(lab.sh(lab.prod, `ls -l ${TRACKING}`)).toMatch(/^-rw-r----- 1 oracle oinstall 10485760 /);
  });

  it('without a name, the file is an Oracle managed file under DB_CREATE_FILE_DEST, and ORA-19773 without it', () => {
    expect(sql('ALTER DATABASE ENABLE BLOCK CHANGE TRACKING;')).toContain('ORA-19773: must specify change tracking file name');
    sql("ALTER SYSTEM SET db_create_file_dest = '/u01/app/oracle/oradata' SCOPE=BOTH;");
    expect(sql('ALTER DATABASE ENABLE BLOCK CHANGE TRACKING;')).toContain('Database altered.');
    const name = sql('SELECT filename FROM v$block_change_tracking;').match(/^(\/\S+)\s*$/m)?.[1] ?? '';
    expect(name).toMatch(/^\/u01\/app\/oracle\/oradata\/ORCL\/changetracking\/o1_mf_[a-z0-9]{8}_\.chg$/);
    expect(lab.sh(lab.prod, `ls -l ${name}`)).toContain('10485760');
  });

  it('enabling twice is ORA-19752, disabling twice is ORA-19759, and DISABLE removes the file', () => {
    sql(`ALTER DATABASE ENABLE BLOCK CHANGE TRACKING USING FILE '${TRACKING}';`);
    expect(sql(`ALTER DATABASE ENABLE BLOCK CHANGE TRACKING USING FILE '${TRACKING}';`)).toContain('ORA-19752: block change tracking is already enabled');
    expect(sql('ALTER DATABASE DISABLE BLOCK CHANGE TRACKING;')).toContain('Database altered.');
    expect(lab.sh(lab.prod, `ls ${TRACKING}`)).toContain('No such file or directory');
    expect(sql('ALTER DATABASE DISABLE BLOCK CHANGE TRACKING;')).toContain('ORA-19759: block change tracking is not enabled');
  });

  it('an existing file is refused without REUSE and overwritten with it', () => {
    lab.sh(lab.prod, `su - oracle -c "touch ${TRACKING}"`);
    const refused = sql(`ALTER DATABASE ENABLE BLOCK CHANGE TRACKING USING FILE '${TRACKING}';`);
    expect(refused).toMatch(new RegExp(`ORA-19751: could not create the change tracking file\\nORA-19750: change tracking file: '${TRACKING}'\\nORA-27038: created file already exists`));
    expect(sql('SELECT status FROM v$block_change_tracking;')).toMatch(/^DISABLED\s*$/m);
    expect(sql(`ALTER DATABASE ENABLE BLOCK CHANGE TRACKING USING FILE '${TRACKING}' REUSE;`)).toContain('Database altered.');
    expect(lab.sh(lab.prod, `ls -l ${TRACKING}`)).toContain('10485760');
  });

  it('the Change Tracking Writer runs while tracking is on', () => {
    sql(`ALTER DATABASE ENABLE BLOCK CHANGE TRACKING USING FILE '${TRACKING}';`);
    expect(lab.sh(lab.prod, 'ps -ef | grep ora_ctwr | grep -v grep')).toContain('ora_ctwr_ORCL');
    expect(sql("SELECT name, description FROM v$bgprocess WHERE name = 'CTWR' AND paddr <> '00';")).toMatch(/CTWR\s+Change Tracking Writer/);
    sql('ALTER DATABASE DISABLE BLOCK CHANGE TRACKING;');
    expect(lab.sh(lab.prod, 'ps -ef | grep ora_ctwr | grep -v grep')).not.toContain('ora_ctwr_ORCL');
  });

  it('a level 1 whose level 0 was taken after tracking started reads only the changed blocks', () => {
    sql(`ALTER DATABASE ENABLE BLOCK CHANGE TRACKING USING FILE '${TRACKING}';`);
    backupPhotos('0');
    touchOneRow();
    backupPhotos('1');
    expect(lastPhotosBackup()).toEqual({ level: 1, used: 'YES', blocks: 2, read: 2 });
  });

  it('a level 1 whose level 0 predates tracking still scans the whole file', () => {
    backupPhotos('0');
    sql(`ALTER DATABASE ENABLE BLOCK CHANGE TRACKING USING FILE '${TRACKING}';`);
    touchOneRow();
    backupPhotos('1');
    const level1 = lastPhotosBackup();
    expect(level1.used).toBe('NO');
    expect(level1.read).toBeGreaterThan(20);
  });

  it('eight bitmaps: after a level 0 and seven differential level 1, a cumulative level 1 scans again, a differential one does not', () => {
    sql(`ALTER DATABASE ENABLE BLOCK CHANGE TRACKING USING FILE '${TRACKING}';`);
    backupPhotos('0');
    for (let day = 1; day <= 7; day++) { touchOneRow(); backupPhotos('1'); }
    expect(lastPhotosBackup().used).toBe('YES');
    backupPhotos('1 CUMULATIVE');
    expect(lastPhotosBackup().used).toBe('NO');
    backupPhotos('1');
    expect(lastPhotosBackup().used).toBe('YES');
  });

  it('a restore restarts tracking: the next level 1 scans again, and the one after a new level 0 does not', () => {
    for (const step of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) sql(step);
    sql(`ALTER DATABASE ENABLE BLOCK CHANGE TRACKING USING FILE '${TRACKING}';`);
    backupPhotos('0');
    touchOneRow();
    sql('ALTER SYSTEM ARCHIVE LOG CURRENT;');
    expect(rman("SQL 'ALTER TABLESPACE photos OFFLINE';", 'RESTORE TABLESPACE photos;', 'RECOVER TABLESPACE photos;', "SQL 'ALTER TABLESPACE photos ONLINE';")).toContain('Finished recover at');
    touchOneRow();
    backupPhotos('1');
    expect(lastPhotosBackup().used).toBe('NO');
    backupPhotos('0');
    touchOneRow();
    backupPhotos('1');
    expect(lastPhotosBackup().used).toBe('YES');
  });

  it('with tracking, a level 1 of the database no longer takes as long as its level 0', () => {
    sql(`ALTER DATABASE ENABLE BLOCK CHANGE TRACKING USING FILE '${TRACKING}';`);
    const level0 = rman("BACKUP INCREMENTAL LEVEL 0 DATABASE FORMAT '/vol/backup/%U';");
    touchOneRow();
    const level1 = rman("BACKUP INCREMENTAL LEVEL 1 DATABASE FORMAT '/vol/backup/%U';");
    expect(elapsedOf(level0)).not.toBe('00:00:01');
    expect(elapsedOf(level1)).toBe('00:00:01');
  });
});

describe('block change tracking and the topology file', () => {
  it('tracking survives an export and an import: the view, the file and the Change Tracking Writer are still there', async () => {
    sql(`ALTER DATABASE ENABLE BLOCK CHANGE TRACKING USING FILE '${TRACKING}';`);
    const json = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[lab.prod.getId(), lab.prod]]), []))) as TopologyExport;
    resetAllOracleInstances();
    const result = await importTopology(json);
    const reopened = [...result.deviceInstances.values()].find((device) => device.getName() === lab.prod.getName()) as LinuxServer;
    expect(lab.sql(reopened, 'SELECT status, filename, bytes FROM v$block_change_tracking;')).toMatch(new RegExp(`^ENABLED\\s+${TRACKING}\\s+10485760\\s*$`, 'm'));
    expect(lab.sh(reopened, `ls -l ${TRACKING}`)).toContain('10485760');
    expect(lab.sh(reopened, 'ps -ef | grep ora_ctwr | grep -v grep')).toContain('ora_ctwr_ORCL');
  });
});

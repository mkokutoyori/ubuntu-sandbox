/**
 * A level 1 incremental backup holds the blocks changed since its parent, and nothing else. The 19c Backup and Recovery User's Guide ("About the Incremental
 * Backup Algorithm") says every block records the SCN of its last change and a level 1 backs up the blocks whose SCN is greater than or equal to the incremental
 * start SCN: the checkpoint SCN of the most recent level 0 or level 1 for a differential backup, of the most recent level 0 for a cumulative one; "a full backup
 * cannot be the parent for a subsequent incremental backup" ("About RMAN Incremental Backups"), and the BACKUP reference says RMAN makes a level 0 when no level 0
 * exists. RMAN "reads the file, examines the SCN of every block": without block change tracking a level 1 scans every occupied block, so it is small but not quick.
 * Measured before the fix: every level 1 weighed 5 % of the occupied bytes (15 % when cumulative) whatever had changed, a level 1 taken right after a level 0 with no
 * change weighed the same as one taken after a thousand inserts, a FULL backup was accepted as a parent, and V$BACKUP_DATAFILE carried INCREMENTAL_CHANGE# 0 and the
 * set's size as BLOCKS and BLOCKS_READ for every file.
 * Discriminated with git stash on src/database and src/terminal: 7 of 9 cases fall. Pass either way: the witness (a level 0 weighs the occupied bytes, as a full
 * backup does), which proves the lab measures pieces, and the growth case (a level 1 grows with the changes and stays below its level 0), which the old fixed
 * fraction of the occupied bytes also satisfied because the occupied bytes grow with the inserts.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { BackupKey, DeviceCatalogRegistry } from '@/terminal/subshells/rman';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

let lab: RmanLab;
const BLOCK = 8192;
const PHOTOS = '/u01/app/oracle/oradata/ORCL/photos01.dbf';
const rman = (...lines: string[]) => lab.sh(lab.prod, `rman target / <<'EOF'\n${lines.join('\n')}\nEOF`);
const handles = (output: string) => [...output.matchAll(/piece handle=(\S+)/g)].map((match) => match[1]).filter((handle) => !handle.includes('/autobackup/'));
const sizeOf = (path: string) => Number(lab.sh(lab.prod, `ls -l ${path}`).trim().split(/\s+/)[4]);
const backupPhotos = (level: string) => {
  const output = rman(`BACKUP INCREMENTAL LEVEL ${level} TABLESPACE photos FORMAT '/vol/backup/%U';`);
  return { output, bytes: sizeOf(handles(output)[0]) };
};
const occupiedPhotos = () => Number(lab.sql(lab.prod,
  "SELECT d.bytes - NVL((SELECT SUM(f.bytes) FROM dba_free_space f WHERE f.file_id = d.file_id), 0) AS occ FROM dba_data_files d WHERE d.tablespace_name = 'PHOTOS';").match(/^\s*(\d+)\s*$/m)?.[1]);
const insertPhotos = (from: number, to: number) => lab.sql(lab.prod,
  `INSERT INTO portraits SELECT level + ${from - 1}, RPAD('photo', 200, 'x') FROM dual CONNECT BY level <= ${to - from + 1};\nCOMMIT;`);
const elapsedOf = (output: string) => output.match(/backup set complete, elapsed time: (\S+)/)?.[1];

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset(); BackupKey._reset(); DeviceCatalogRegistry._reset();
  lab = await buildRmanLab();
  lab.sh(lab.prod, 'mkdir -p /vol/backup');
  lab.sh(lab.prod, 'chown oracle:oinstall /vol/backup');
  lab.sql(lab.prod, `CREATE TABLESPACE photos DATAFILE '${PHOTOS}' SIZE 30M;`);
  lab.sql(lab.prod, 'CREATE TABLE portraits (id NUMBER, image VARCHAR2(200)) TABLESPACE photos;');
  insertPhotos(1, 2000);
});

describe('a level 1 incremental holds the blocks changed since its parent', () => {
  it('WITNESS: a level 0 weighs the occupied bytes, as a full backup does', () => {
    expect(backupPhotos('0').bytes).toBe(occupiedPhotos());
  });

  it('a level 1 taken right after its level 0 holds the file header block only', () => {
    backupPhotos('0');
    expect(backupPhotos('1').bytes).toBe(BLOCK);
  });

  it('one updated row, one inserted row, one deleted row: one changed block each', () => {
    backupPhotos('0');
    lab.sql(lab.prod, "UPDATE portraits SET image = 'retouchee' WHERE id = 1000;\nCOMMIT;");
    expect(backupPhotos('1').bytes).toBe(2 * BLOCK);
    insertPhotos(2001, 2001);
    expect(backupPhotos('1').bytes).toBe(2 * BLOCK);
    lab.sql(lab.prod, 'DELETE FROM portraits WHERE id = 10;\nCOMMIT;');
    expect(backupPhotos('1').bytes).toBe(2 * BLOCK);
  });

  it('a level 1 grows with what changed, and stays below its level 0', () => {
    const level0 = backupPhotos('0').bytes;
    insertPhotos(2001, 2100);
    const small = backupPhotos('1').bytes;
    backupPhotos('0');
    insertPhotos(2101, 3100);
    const large = backupPhotos('1').bytes;
    expect(small).toBeGreaterThan(BLOCK);
    expect(large).toBeGreaterThan(small);
    expect(large).toBeLessThan(level0);
  });

  it('a differential level 1 starts at the last level 1, a cumulative one at the last level 0 (the block where both batches meet counts once)', () => {
    backupPhotos('0');
    insertPhotos(2001, 2400);
    const monday = backupPhotos('1').bytes;
    insertPhotos(2401, 2800);
    const tuesday = backupPhotos('1').bytes;
    const cumulative = backupPhotos('1 CUMULATIVE').bytes;
    expect(tuesday).toBeLessThan(cumulative);
    expect(cumulative).toBe(monday + tuesday - 2 * BLOCK);
  });

  it('a FULL backup is not a parent: the level 1 becomes a level 0', () => {
    rman("BACKUP TABLESPACE photos FORMAT '/vol/backup/%U';");
    const { output, bytes } = backupPhotos('1');
    expect(output).toMatch(/no parent backup or copy of datafile \d+ found/);
    expect(output).toContain('channel ORA_DISK_1: starting incremental level 0 datafile backup set');
    expect(bytes).toBe(occupiedPhotos());
  });

  it('V$BACKUP_DATAFILE: the level 1 starts at the level 0 checkpoint and reads every occupied block', () => {
    backupPhotos('0');
    lab.sql(lab.prod, "UPDATE portraits SET image = 'retouchee' WHERE id = 1000;\nCOMMIT;");
    backupPhotos('1');
    const rows = [...lab.sql(lab.prod,
      "SELECT incremental_level, incremental_change#, checkpoint_change#, blocks, blocks_read, datafile_blocks FROM v$backup_datafile WHERE file# = (SELECT file_id FROM dba_data_files WHERE tablespace_name = 'PHOTOS') ORDER BY checkpoint_change#;")
      .matchAll(/^\s*(\d)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*$/gm)].map((match) => match.slice(1).map(Number));
    expect(rows).toHaveLength(2);
    const [[level0, start0, checkpoint0, blocks0, read0, size0], [level1, start1, , blocks1, read1, size1]] = rows;
    expect([level0, start0, level1, start1]).toEqual([0, 0, 1, checkpoint0]);
    expect(blocks0).toBe(occupiedPhotos() / BLOCK);
    expect(blocks1).toBe(2);
    expect([read0, read1]).toEqual([blocks0, blocks0]);
    expect([size0, size1]).toEqual([30 * 1024 * 1024 / BLOCK, 30 * 1024 * 1024 / BLOCK]);
  });

  it('without block change tracking, a level 1 of the database scans as long as its level 0', () => {
    const level0 = rman("BACKUP INCREMENTAL LEVEL 0 DATABASE FORMAT '/vol/backup/%U';");
    const level1 = rman("BACKUP INCREMENTAL LEVEL 1 DATABASE FORMAT '/vol/backup/%U';");
    expect(elapsedOf(level0)).not.toBe('00:00:01');
    expect(elapsedOf(level1)).toBe(elapsedOf(level0));
    expect(sizeOf(handles(level1)[0])).toBeLessThan(sizeOf(handles(level0)[0]) / 100);
  });

  it('a level 1 still holds only the changed blocks when it is run after a level 0 of the whole database', () => {
    rman("BACKUP INCREMENTAL LEVEL 0 DATABASE FORMAT '/vol/backup/%U';");
    lab.sql(lab.prod, "UPDATE portraits SET image = 'retouchee' WHERE id = 1000;\nCOMMIT;");
    expect(backupPhotos('1').bytes).toBe(2 * BLOCK);
  });
});

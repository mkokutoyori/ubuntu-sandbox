/**
 * A backup set weighs the blocks the database occupies, and a compressed one weighs less. The 19c Backup and Recovery User's Guide ("About RMAN Block Compression
 * for Backup Sets") says a full or level 0 backup set on disk skips every block not currently allocated to an object (unused block compression), that an image
 * copy includes every block, and that binary compression (AS COMPRESSED BACKUPSET, or CONFIGURE DEVICE TYPE DISK BACKUP TYPE TO COMPRESSED BACKUPSET) shrinks the
 * set, BASIC offering "a compression ratio comparable to MEDIUM"; the CONFIGURE page says the ratio "generally increases from LOW to HIGH" and depends on the data.
 * Measured in the RMAN book lab (chapter 10): the copy of a 50 MB tablespace holding 0.6 MB of segments, its backup set and its compressed backup set all weighed
 * 52428800 bytes, and DBA_FREE_SPACE reported the seeded SYSTEM and SYSAUX as 99.9 % free while RMAN backed them up whole.
 * Discriminated with git stash on src/database and src/terminal: 7 of 8 cases fall. Passes either way: the witness (an image copy weighs its whole file), which
 * proves the lab writes and measures pieces; the compressed case also checks the LIST flag, which was already recorded, but falls on the size.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { BackupKey, DeviceCatalogRegistry } from '@/terminal/subshells/rman';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import type { LinuxServer } from '@/network/devices/LinuxServer';

let lab: RmanLab;
const MB = 1024 * 1024;
const PHOTOS = '/u01/app/oracle/oradata/ORCL/photos01.dbf';
const rmanOn = (device: LinuxServer, target: string, ...lines: string[]) => lab.sh(device, `rman target ${target} <<'EOF'\n${lines.join('\n')}\nEOF`);
const rman = (...lines: string[]) => rmanOn(lab.prod, '/', ...lines);
const handles = (output: string) => [...output.matchAll(/(?:piece handle|output file name)=(\S+)/g)].map((match) => match[1]).filter((handle) => !handle.includes('/autobackup/'));
const sizeOn = (device: LinuxServer, path: string) => Number(lab.sh(device, `ls -l ${path}`).trim().split(/\s+/)[4]);
const sizeOf = (path: string) => sizeOn(lab.prod, path);
const numbersOf = (output: string) => [...output.matchAll(/^\s*(\d+)\s+(\d+)\s*$/gm)].map((match) => ({ fileNo: Number(match[1]), bytes: Number(match[2]) }));
const occupiedOn = (device: LinuxServer, where = '1 = 1') => numbersOf(lab.sql(device,
  `SELECT d.file_id, d.bytes - NVL((SELECT SUM(f.bytes) FROM dba_free_space f WHERE f.file_id = d.file_id), 0) FROM dba_data_files d WHERE ${where} ORDER BY 1;`));
const occupied = (where?: string) => occupiedOn(lab.prod, where);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset(); BackupKey._reset(); DeviceCatalogRegistry._reset();
  lab = await buildRmanLab();
  lab.sh(lab.prod, 'mkdir -p /vol/backup');
  lab.sh(lab.prod, 'chown oracle:oinstall /vol/backup');
  lab.sql(lab.prod, `CREATE TABLESPACE photos DATAFILE '${PHOTOS}' SIZE 30M;`);
});

describe('a backup set holds only the occupied blocks', () => {
  it('WITNESS: an image copy weighs its whole file', () => {
    const [copy] = handles(rman("BACKUP AS COPY TABLESPACE photos FORMAT '/vol/backup/%U';"));
    expect(sizeOf(copy)).toBe(30 * MB);
  });

  it('the backup set of an empty tablespace weighs what DBA_FREE_SPACE does not count as free', () => {
    const [{ bytes }] = occupied("tablespace_name = 'PHOTOS'");
    expect(bytes).toBeLessThan(2 * MB);
    const [piece] = handles(rman("BACKUP TABLESPACE photos FORMAT '/vol/backup/%U';"));
    expect(sizeOf(piece)).toBe(bytes);
  });

  it('the seeded SYSTEM and SYSAUX are occupied by the dictionary', () => {
    const free = lab.sql(lab.prod, "SELECT tablespace_name, SUM(bytes) FROM dba_free_space WHERE tablespace_name IN ('SYSTEM', 'SYSAUX') GROUP BY tablespace_name;");
    expect(free).toContain('no rows selected');
    expect(occupied("tablespace_name = 'SYSTEM'")[0].bytes).toBe(800 * MB);
  });

  it('a whole-database backup set weighs the occupied bytes of every data file', () => {
    const total = occupied().reduce((sum, file) => sum + file.bytes, 0);
    const pieces = handles(rman("BACKUP DATABASE FORMAT '/vol/backup/%U';"));
    expect(pieces.length).toBe(1);
    expect(sizeOf(pieces[0])).toBe(total);
  });
});

describe('binary compression', () => {
  it('a compressed backup set is smaller than the plain one, and LIST says so', () => {
    lab.sql(lab.prod, 'CREATE TABLE animaux (id NUMBER, nom VARCHAR2(40), espece VARCHAR2(40)) TABLESPACE photos;');
    for (let i = 1; i <= 40; i++) lab.sql(lab.prod, `INSERT INTO animaux VALUES (${i}, 'Pensionnaire ${i}', 'Chat europeen');`);
    lab.sql(lab.prod, 'COMMIT;');
    const [plain] = handles(rman("BACKUP TABLESPACE photos FORMAT '/vol/backup/%U';"));
    const output = rman("BACKUP AS COMPRESSED BACKUPSET TABLESPACE photos FORMAT '/vol/backup/%U';", 'LIST BACKUP OF TABLESPACE photos SUMMARY;');
    expect(output).toContain('starting compressed full datafile backup set');
    expect(output).toMatch(/\bYES\s+TAG\d/);
    const [compressed] = handles(output);
    expect(sizeOf(compressed)).toBeLessThan(sizeOf(plain) / 2);
  });

  it('the LOW algorithm compresses less than HIGH', () => {
    const [low] = handles(rman("CONFIGURE COMPRESSION ALGORITHM 'LOW';", "BACKUP AS COMPRESSED BACKUPSET DATAFILE 4 FORMAT '/vol/backup/%U';"));
    const [high] = handles(rman("CONFIGURE COMPRESSION ALGORITHM 'HIGH';", "BACKUP AS COMPRESSED BACKUPSET DATAFILE 4 FORMAT '/vol/backup/%U';"));
    expect(sizeOf(low)).toBeGreaterThan(sizeOf(high));
  });
});

describe('the other writers of a backup set', () => {
  it('a section past the occupied blocks holds a single block', () => {
    const output = rman("BACKUP TABLESPACE photos SECTION SIZE 10M FORMAT '/vol/backup/%U';");
    expect(output).toContain('backing up blocks 1 through 1280');
    const sizes = handles(output).map(sizeOf);
    expect(sizes.length).toBe(3);
    expect(sizes.slice(1)).toEqual([8192, 8192]);
    expect(sizes[0]).toBe(occupied("tablespace_name = 'PHOTOS'")[0].bytes);
  });

  it('a remote target is sized from its own DBA_FREE_SPACE, asked over Oracle Net', () => {
    lab.sh(lab.dr, 'mkdir -p /vol/backup');
    lab.sh(lab.dr, 'chown oracle:oinstall /vol/backup');
    lab.sql(lab.dr, "CREATE TABLESPACE archives DATAFILE '/u01/app/oracle/oradata/ORCL/archives01.dbf' SIZE 40M;");
    const [{ bytes }] = occupiedOn(lab.dr, "tablespace_name = 'ARCHIVES'");
    const [piece] = handles(rmanOn(lab.prod, `sys/oracle@${lab.drIp}:1521/ORCL`, "BACKUP TABLESPACE archives FORMAT '/vol/backup/%U';"));
    expect(sizeOn(lab.dr, piece)).toBe(bytes);
    expect(bytes).toBeLessThan(2 * MB);
  });
});

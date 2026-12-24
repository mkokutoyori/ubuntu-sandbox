/**
 * Measured on RMAN 19.3.0.0.0 (container ora19, statements fed through stdin), CONFIGURE EXCLUDE FOR TABLESPACE users in force:
 * - BACKUP [VALIDATE] DATABASE, BACKUP INCREMENTAL LEVEL 0 DATABASE, VALIDATE DATABASE and RESTORE DATABASE VALIDATE print `file 7 is excluded from whole database backup` right after the channel
 *   lines and leave the file out; NOEXCLUDE takes it back in without the line; BACKUP TABLESPACE users ignores the exclusion;
 * - REPORT NEED BACKUP prints the same line in the place of the row of the file.
 * SET COMPRESSION ALGORITHM (outside a block: RMAN-03032 inside) is `executing command: SET compression`, reads the repository there, and refuses an algorithm its release does not have
 * (RMAN-06806, the release written on five numbers) or a release that is not a number (RMAN-06966); V$RMAN_COMPRESSION_ALGORITHM of the container gives the releases.
 * A SET of a block that reads the repository (MAXCORRUPT, BACKUP COPIES, ARCHIVELOG DESTINATION) is followed by the repository notice; after the others (NEWNAME, UNTIL) the notice comes with
 * the first statement that reads it.
 * Discriminated against the parent commit on src: 23 of the 26 cases fall. Pass either way: the witness (BACKUP TABLESPACE of an excluded tablespace), INCREMENTAL ... NOEXCLUDE (the exclusion was never applied to an
 * incremental backup) and SET MAXCORRUPT followed by REPORT (already right).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const rman = (...lines: string[]): string => lab.prod.executeShellCommandSync(`rman target / <<'Q'\n${lines.join('\n')}\nQ`);
const NOTICE = 'using target database control file instead of recovery catalog';

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
});

describe('CONFIGURE EXCLUDE FOR TABLESPACE users', () => {
  const EXCLUDED = /channel ORA_DISK_1: SID=\d+ device type=DISK\n+file 4 is excluded from whole database backup\n/;
  beforeEach(() => { rman('BACKUP DATABASE;', 'CONFIGURE EXCLUDE FOR TABLESPACE users;'); });

  it.each(['BACKUP DATABASE;', 'BACKUP VALIDATE DATABASE;', 'BACKUP INCREMENTAL LEVEL 0 DATABASE;', 'VALIDATE DATABASE;', 'RESTORE DATABASE VALIDATE;', 'BACKUP VALIDATE DATABASE SKIP READONLY;'])('%s names the file and leaves it out', (statement) => {
    const text = rman(statement);
    expect(text).toMatch(EXCLUDED);
    expect(text).not.toContain('users01.dbf');
  });

  it.each(['BACKUP DATABASE NOEXCLUDE;', 'BACKUP NOEXCLUDE DATABASE;', 'BACKUP VALIDATE DATABASE NOEXCLUDE;', 'VALIDATE DATABASE NOEXCLUDE;', 'BACKUP INCREMENTAL LEVEL 0 DATABASE NOEXCLUDE;'])('%s takes it back in', (statement) => {
    const text = rman(statement);
    expect(text).toContain('users01.dbf');
    expect(text).not.toContain('is excluded from');
    expect(text).not.toContain('RMAN-');
  });

  it('REPORT NEED BACKUP prints the line in the place of the row', () => {
    const text = rman('DELETE NOPROMPT BACKUP;', 'REPORT NEED BACKUP;');
    expect(text).toMatch(/\n3 {4}0 {5}\S+\nfile 4 is excluded from whole database backup\n/);
    expect(text).not.toContain('users01.dbf');
  });

  it('WITNESS: BACKUP TABLESPACE users backs it up', () => {
    const text = rman('BACKUP TABLESPACE users;');
    expect(text).toContain('users01.dbf');
    expect(text).not.toContain('is excluded from');
  });
});

describe('SET COMPRESSION ALGORITHM', () => {
  it('is announced, reads the repository, and changes the size of the compressed sets of the session', () => {
    expect(rman("SET COMPRESSION ALGORITHM 'LOW' OPTIMIZE FOR LOAD FALSE;")).toContain(`executing command: SET compression\n${NOTICE}\n\nRMAN> `);
    rman("SET COMPRESSION ALGORITHM 'HIGH';", 'BACKUP AS COMPRESSED BACKUPSET DATAFILE 1 TAG dense;');
    rman("SET COMPRESSION ALGORITHM 'LOW';", 'BACKUP AS COMPRESSED BACKUPSET DATAFILE 1 TAG light;');
    const sizes = lab.prod.executeShellCommandSync("sqlplus -s / as sysdba <<'Q'\nset pages 0 feed off\nselect tag||'='||bytes from v$backup_piece;\nQ");
    const sizeOf = (tag: string): number => Number(new RegExp(`^${tag}=(\\d+)`, 'm').exec(sizes)?.[1]);
    expect(sizeOf('LIGHT')).toBeGreaterThan(sizeOf('DENSE'));
  });

  it.each([
    ["'FOO'", "RMAN-06806: compression algorithm 'FOO' of release DEFAULT not found"],
    ["'BZIP2'", "RMAN-06806: compression algorithm 'BZIP2' of release DEFAULT not found"],
    ["'LOW' AS OF RELEASE '11.1'", "RMAN-06806: compression algorithm 'LOW' of release 11.1.0.0.0 not found"],
    ["'ZSTD' AS OF RELEASE '11.2'", "RMAN-06806: compression algorithm 'ZSTD' of release 11.2.0.0.0 not found"],
    ["'BASIC' AS OF RELEASE 'x'", 'RMAN-06966: Invalid release number x'],
  ])('refuses %s', (clause, refusal) => {
    const text = rman(`SET COMPRESSION ALGORITHM ${clause};`);
    expect(text).toContain(`executing command: SET compression\n${NOTICE}\nRMAN-00571`);
    expect(text).toMatch(/RMAN-03002: failure of set command at/);
    expect(text).toContain(refusal);
    expect(rman(`CONFIGURE COMPRESSION ALGORITHM ${clause};`)).toContain(refusal);
  });

  it('is refused in a block', () => {
    expect(rman("RUN { SET COMPRESSION ALGORITHM 'LOW'; }")).toContain('RMAN-03032: this option of set command needs to be used outside of a run block');
  });
});

describe('the repository notice after a SET of a block', () => {
  it.each([
    ['SET MAXCORRUPT FOR DATAFILE 4 TO 1;', 'SET MAX CORRUPT'],
    ['SET BACKUP COPIES 1;', 'SET BACKUP COPIES'],
    ["SET ARCHIVELOG DESTINATION TO '/tmp';", 'SET ARCHIVELOG DESTINATION'],
  ])('%s is followed by it', (statement, announced) => {
    expect(rman(`RUN { ${statement} REPORT OBSOLETE REDUNDANCY 99; }`)).toContain(`executing command: ${announced}\n${NOTICE}\n\nno obsolete backups found`);
  });

  it.each([
    ["SET NEWNAME FOR DATAFILE 4 TO '/tmp/x4.dbf';", 'SET NEWNAME'],
    ['SET UNTIL SCN 5000000;', 'SET until clause'],
  ])('%s leaves it to the next statement', (statement, announced) => {
    expect(rman(`RUN { ${statement} REPORT OBSOLETE REDUNDANCY 99; }`)).toContain(`executing command: ${announced}\n\n${NOTICE}\nno obsolete backups found`);
  });

  it('MAXCORRUPT before a BACKUP prints it before the banner of the BACKUP', () => {
    expect(rman('RUN { SET MAXCORRUPT FOR DATAFILE 4 TO 1; BACKUP VALIDATE DATAFILE 4; }')).toMatch(/SET MAX CORRUPT\nusing target database control file instead of recovery catalog\n\nStarting backup at \S+\nallocated channel: ORA_DISK_1/);
  });
});

/**
 * Media recovery and crash recovery, measured on RMAN 19.3 EE (container ora19, ARCHIVELOG, one table in its own tablespace): the redo of a committed row that no archived log holds yet is read from the online logs, so
 * SHUTDOWN ABORT + STARTUP and RESTORE + RECOVER both give it back; RECOVER names every archived log from the restored checkpoint on as `already on disk` and then only the ones that left the online groups as `archived log
 * file name=`; a missing file is RMAN-06094 before `starting media recovery`; a log that nothing holds any more prints `unable to find archived log` and RMAN-06054; a level 0 is restored and the level 1 is applied by RECOVER
 * (`starting incremental datafile backup set restore`); each section of a sectioned backup is its own `starting datafile backup set restore`; V$RECOVER_FILE, V$DATAFILE_HEADER and V$RECOVERY_LOG follow the files (FILE NOT FOUND,
 * OFFLINE NORMAL with a zero checkpoint, RECOVER = YES); ALTER DATABASE DATAFILE n OFFLINE leaves the file in RECOVER, and ONLINE is ORA-01113 until it is recovered; extra blanks between the words of a command are ignored.
 * Before: the committed row was lost by a crash, RECOVER asked for an archived log that did not exist (RMAN-06054), the level 1 piece itself was restored, and the two views were always empty.
 * Added later: an archived log removed by DELETE INPUT read as an empty file, which hid the online group holding the same redo and lost the committed row; that case falls without the `readFile` correction of LinuxRmanContext.
 * Discriminated with git stash on src/terminal, src/database and src/adapters: 12 of the 14 first cases fall. The two that pass either way are the witness (a complete cycle with one archived log) and the non-regression `RECOVER DATAFILE n leaves the other files as they are`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

const DATA = '/u01/app/oracle/oradata/ORCL';
let lab: RmanLab;

const sql = (...statements: string[]): string => statements.map(statement => lab.sql(lab.prod, statement)).join('\n');
const sh = (command: string): string => lab.sh(lab.prod, command);
const rman = (...lines: string[]): string => {
  const { subShell } = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  const out = lines.map(line => subShell.processLine(line).output.join('\n')).join('\n');
  subShell.dispose?.();
  return out;
};
const add = (name: string): void => { sql(`INSERT INTO chats VALUES ('${name}');`, 'COMMIT;'); };
const cats = (): string[] => [...sql('SELECT name FROM chats ORDER BY name;').matchAll(/^(Felix|Mina|Tigre|Zoe)$/gm)].map(match => match[1]);
const scn = (): string => /\b(\d{5,})\b/.exec(sql('SELECT current_scn FROM v$database;'))?.[1] ?? '';
const switches = (count: number): void => { for (let index = 0; index < count; index++) sql('ALTER SYSTEM SWITCH LOGFILE;'); };
const loseRefuge = (): void => { sql('SHUTDOWN ABORT'); sh(`rm ${DATA}/refuge01.dbf`); };

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;', `CREATE TABLESPACE refuge DATAFILE '${DATA}/refuge01.dbf' SIZE 50M;`, 'CREATE TABLE chats (name VARCHAR2(20)) TABLESPACE refuge;');
  add('Felix');
});

describe('crash recovery', () => {
  it('SHUTDOWN ABORT keeps the committed rows and loses the others', () => {
    sql('ALTER SYSTEM CHECKPOINT;');
    add('Mina');
    const other = SqlPlusSubShell.create(lab.prod, ['/', 'as', 'sysdba']).subShell;
    other.processLine("INSERT INTO chats VALUES ('Tigre');");
    sql('SHUTDOWN ABORT', 'STARTUP');
    expect(cats()).toEqual(['Felix', 'Mina']);
  });
});

describe('RECOVER reads the online logs', () => {
  it('a lost datafile comes back with the row committed last', () => {
    rman('BACKUP DATABASE;');
    add('Mina');
    loseRefuge();
    expect(rman('STARTUP MOUNT;', 'RESTORE DATAFILE 5;', 'RECOVER DATAFILE 5;', 'ALTER DATABASE OPEN;')).not.toContain('RMAN-0');
    expect(cats()).toEqual(['Felix', 'Mina']);
  });

  it('every archived log is on disk, only the ones out of the online groups are applied by name', () => {
    rman('BACKUP DATABASE;');
    switches(4);
    add('Mina');
    loseRefuge();
    const out = rman('STARTUP MOUNT;', 'RESTORE DATAFILE 5;', 'RECOVER DATAFILE 5;');
    expect([...out.matchAll(/archived log for thread 1 with sequence (\d+) is already on disk/g)].map(match => match[1])).toEqual(['1', '2', '3', '4']);
    expect([...out.matchAll(/^archived log file name=\S+ thread=1 sequence=(\d+)$/gm)].map(match => match[1])).toEqual(['1', '2']);
    expect(out).toMatch(/\nstarting media recovery\n\narchived log for thread 1 [\s\S]*\nmedia recovery complete, elapsed time: \d\d:\d\d:\d\d\nFinished recover at /);
  });

  it('a log deleted once backed up does not hide the online group that still holds its redo', () => {
    rman('BACKUP DATABASE;');
    add('Mina');
    switches(1);
    rman('BACKUP ARCHIVELOG ALL DELETE INPUT;');
    loseRefuge();
    const out = rman('STARTUP MOUNT;', 'RESTORE DATAFILE 5;', 'RECOVER DATAFILE 5;', 'ALTER DATABASE OPEN;');
    expect(out).toContain('media recovery complete');
    expect(cats()).toEqual(['Felix', 'Mina']);
  });

  it('with no log to read, a blank line separates the end of the recovery from Finished recover', () => {
    rman('BACKUP DATABASE;');
    loseRefuge();
    expect(rman('STARTUP MOUNT;', 'RESTORE DATAFILE 5;', 'RECOVER DATAFILE 5;')).toMatch(/\nstarting media recovery\nmedia recovery complete, elapsed time: \d\d:\d\d:\d\d\n\nFinished recover at /);
  });

  it('RECOVER DATAFILE n leaves the other files as they are', () => {
    rman('BACKUP DATABASE;');
    add('Mina');
    switches(1);
    loseRefuge();
    const before = sh(`cat ${DATA}/users01.dbf`);
    rman('STARTUP MOUNT;', 'RESTORE DATAFILE 5;', 'RECOVER DATAFILE 5;');
    expect(sh(`cat ${DATA}/users01.dbf`)).toBe(before);
  });

  it('UNTIL SCN brings back a dropped table', () => {
    rman('BACKUP DATABASE;');
    add('Mina');
    const bound = scn();
    sql('DROP TABLE chats PURGE;');
    const out = rman('SHUTDOWN IMMEDIATE;', 'STARTUP MOUNT;', `RUN { SET UNTIL SCN ${bound}; RESTORE DATABASE; RECOVER DATABASE; }`, 'ALTER DATABASE OPEN;', 'ALTER DATABASE OPEN RESETLOGS;');
    expect(out).toContain('ORA-01589');
    expect(cats()).toEqual(['Felix', 'Mina']);
  });
});

describe('what RECOVER cannot do', () => {
  it('a file that is not on disk must be restored first', () => {
    rman('BACKUP DATABASE;');
    loseRefuge();
    const out = rman('STARTUP MOUNT;', 'RECOVER DATAFILE 5;');
    expect(out).toMatch(/RMAN-03002: failure of recover command at [^\n]+\nRMAN-06094: datafile 5 must be restored/);
    expect(out).not.toContain('starting media recovery');
  });

  it('redo that nothing holds any more stops at RMAN-06054', () => {
    sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE NOARCHIVELOG;');
    rman('BACKUP DATABASE;');
    sql('ALTER DATABASE OPEN;');
    switches(4);
    loseRefuge();
    expect(rman('STARTUP MOUNT;', 'RESTORE DATAFILE 5;', 'RECOVER DATAFILE 5;')).toMatch(/\nunable to find archived log\narchived log thread=1 sequence=\d+\n[\s\S]*RMAN-06054: media recovery requesting unknown archived log for thread 1 with sequence \d+ and starting SCN of \d+/);
  });
});

describe('incremental and sectioned backups', () => {
  it('restores the level 0, then RECOVER applies the level 1', () => {
    rman('BACKUP INCREMENTAL LEVEL 0 DATABASE;');
    add('Mina');
    rman('BACKUP INCREMENTAL LEVEL 1 DATABASE;');
    add('Zoe');
    loseRefuge();
    const restored = rman('STARTUP MOUNT;', 'RESTORE DATAFILE 5;');
    expect(restored).toMatch(/reading from backup piece \S+nnnd0\S+/);
    const recovered = rman('RECOVER DATAFILE 5;', 'ALTER DATABASE OPEN;');
    expect(recovered).toMatch(/channel ORA_DISK_1: starting incremental datafile backup set restore\nchannel ORA_DISK_1: specifying datafile\(s\) to restore from backup set\ndestination for restore of datafile 00005: \S+refuge01\.dbf\nchannel ORA_DISK_1: reading from backup piece \S+nnnd1\S+\nchannel ORA_DISK_1: piece handle=\S+ tag=\S+\nchannel ORA_DISK_1: restored backup piece 1\nchannel ORA_DISK_1: restore complete, elapsed time: \S+\n\nstarting media recovery/);
    expect(cats()).toEqual(['Felix', 'Mina', 'Zoe']);
  });

  it('restores each section of a sectioned backup on its own', () => {
    rman('CONFIGURE DEVICE TYPE DISK PARALLELISM 2;', 'BACKUP DATAFILE 5 SECTION SIZE 20M;');
    loseRefuge();
    const out = rman('STARTUP MOUNT;', 'RESTORE DATAFILE 5;');
    expect([...out.matchAll(/channel (\S+): restoring section (\d) of (\d)/g)].map(match => match.slice(1).join(' '))).toEqual(['ORA_DISK_1 1 3', 'ORA_DISK_2 2 3', 'ORA_DISK_1 3 3']);
    rman('RECOVER DATAFILE 5;', 'ALTER DATABASE OPEN;');
    expect(cats()).toEqual(['Felix']);
  });
});

describe('the recovery views', () => {
  it('a missing file, then a restored one, then a recovered one', () => {
    rman('BACKUP DATABASE;');
    switches(4);
    loseRefuge();
    expect(sql('STARTUP')).toMatch(/ORA-01157: cannot identify\/lock data file 5/);
    expect(sql('SELECT file#, online_status, error, change# FROM v$recover_file;')).toMatch(/^\s*5\s+ONLINE\s+FILE NOT FOUND\s+0$/m);
    rman('RESTORE DATAFILE 5;');
    expect(sql('ALTER DATABASE OPEN;')).toMatch(/ORA-01113: file 5 needs media recovery/);
    expect(sql('SELECT file#, recover FROM v$datafile_header ORDER BY file#;')).toMatch(/4\s+NO\n\s*5\s+YES/);
    expect(sql('SELECT sequence# FROM v$recovery_log;')).toMatch(/^\s*1\s*\n\s*2\s*$/m);
    rman('RECOVER DATAFILE 5;');
    expect(sql('SELECT file# FROM v$recover_file;')).toContain('no rows selected');
    expect(sql('SELECT sequence# FROM v$recovery_log;')).toContain('no rows selected');
  });

  it('OFFLINE of a file needs a recovery, OFFLINE of its tablespace does not', () => {
    sql('ALTER DATABASE DATAFILE 5 OFFLINE;');
    expect(sql('SELECT status, enabled FROM v$datafile WHERE file# = 5;')).toMatch(/RECOVER\s+READ WRITE/);
    expect(sql('ALTER DATABASE DATAFILE 5 ONLINE;')).toContain('ORA-01113');
    rman('RECOVER DATAFILE 5;', 'ALTER DATABASE DATAFILE 5 ONLINE;');
    sql('ALTER TABLESPACE refuge OFFLINE;');
    expect(sql('SELECT file#, online_status, error, change# FROM v$recover_file;')).toMatch(/^\s*5\s+OFFLINE\s+OFFLINE NORMAL\s+0$/m);
    expect(sql('ALTER TABLESPACE refuge ONLINE;')).toContain('Tablespace altered.');
    expect(cats()).toEqual(['Felix']);
  });
});

describe('typing', () => {
  it('extra blanks between the words are ignored', () => {
    expect(rman('BACKUP   DATAFILE\t 5;')).toContain('Finished backup at');
  });

  it('WITNESS: a backup taken after the last change restores and opens', () => {
    rman('BACKUP DATABASE;');
    switches(1);
    const out = rman('SHUTDOWN IMMEDIATE;', 'STARTUP MOUNT;', 'RESTORE DATABASE;', 'RECOVER DATABASE;', 'ALTER DATABASE OPEN;');
    expect(out).toContain('media recovery complete');
    expect(cats()).toEqual(['Felix']);
  });
});

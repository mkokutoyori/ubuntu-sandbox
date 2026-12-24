/**
 * V$RMAN_CONFIGURATION and RMAN SHOW ALL read one record table, measured on RMAN/SQL*Plus 19c (container ora19, RMAN 19.9.1, database ORCLCDB; the channel order
 * also on 23.26 FREE): each CONFIGURE writes one record of the control file (CONF#, NAME, VALUE, CON_ID 0), a re-CONFIGURE deletes it and inserts it again at the lowest
 * free slot, a CLEAR deletes it; EXCLUDE and AUXNAME are listed by SHOW ALL but are not records. `# default` in SHOW ALL means "no record", not "value equal to the
 * default": an explicit `BACKUP OPTIMIZATION OFF`, `DEVICE TYPE DISK PARALLELISM 1 BACKUP TYPE TO BACKUPSET` or `COMPRESSION ALGORITHM 'BASIC'` prints without the mark
 * (BASIC then ends `TRUE;`, the default line `TRUE ;`). The `old RMAN configuration parameters:` block is printed iff a record existed, so a second identical
 * CONFIGURE prints it and a CLEAR of an unset parameter prints the reset line alone. CHANNEL lines follow the record order. `BACKED UP n TIMES TO DISK|'SBT_TAPE'`.
 * V$CONTROLFILE_RECORD_SECTION counts the RMAN CONFIGURATION slots ever used (16 after clearing all 16) and LAST_RECID the record writes (new 1, re-configure 2,
 * clear 1, clear of an unset parameter 0: the rule that gives the 66 LAST_RECID read after the five measured RMAN sessions of this database).
 * The simulator had no V$RMAN_CONFIGURATION (ORA-00942), marked `# default` by value, numbered nothing and sorted channels by number.
 * Discriminated with git stash on src/terminal and src/database: 8 of the 9 cases fall; the one that passes either way is the WITNESS (SHOW ALL of an untouched
 * database, all lines `# default`, unchanged by the record table).
 * Not covered here, recorded in TODO.md: the per-device values (a DISK copies/channel/format clause is rendered with SBT_TAPE once the default device is SBT).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
});

const rman = (...lines: string[]): string[] => {
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  return lines.map(line => shell.processLine(line).output.join('\n'));
};

const query = (statement: string): string[] => {
  const session = SqlPlusSubShell.create(lab.prod, ['/', 'as', 'sysdba']).subShell;
  session.processLine('SET PAGESIZE 0 FEEDBACK OFF LINESIZE 200');
  const out = session.processLine(statement).output.join('\n');
  session.dispose();
  return out.split('\n').map(row => row.trim()).filter(row => row !== '');
};

const records = (): string[] => query("select conf# || '|' || name || '|' || value from v$rman_configuration order by conf#;");

const MEASURED_SCRIPT = [
  'configure retention policy to redundancy 2;',
  'configure backup optimization on;',
  'configure default device type to sbt;',
  'configure controlfile autobackup off;',
  'configure datafile backup copies for device type disk to 2;',
  'configure archivelog backup copies for device type disk to 2;',
  'configure maxsetsize to 1g;',
  'configure encryption for database on;',
  "configure encryption algorithm 'AES256';",
  "configure compression algorithm 'MEDIUM';",
  'configure exclude for tablespace users;',
  "configure snapshot controlfile name to '/tmp/snapcf.f';",
  'configure channel 1 device type disk maxpiecesize 1g;',
  "configure channel device type disk format '/tmp/bk_%U';",
  "configure auxname for datafile 1 to '/tmp/aux1.dbf';",
  'configure archivelog deletion policy to backed up 1 times to device type disk;',
  'configure retention policy clear;',
  'configure backup optimization off;',
  "configure db_unique_name 'stby' connect identifier 'stby';",
  'configure retention policy to recovery window of 3 days;',
  'configure device type disk parallelism 1 backup type to backupset;',
];

describe('V$RMAN_CONFIGURATION is the record table SHOW ALL reads', () => {
  it('the measured script leaves the 16 measured records, renumbered into the freed slot', () => {
    rman(...MEASURED_SCRIPT);
    const rows = records().map(row => row.split('|'));
    expect(rows.map(([conf, name]) => `${conf} ${name}`)).toEqual([
      '1 BACKUP OPTIMIZATION',
      '2 DB_UNIQUE_NAME',
      '3 DEFAULT DEVICE TYPE TO',
      '4 CONTROLFILE AUTOBACKUP',
      '5 DATAFILE BACKUP COPIES FOR DEVICE TYPE',
      '6 ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE',
      '7 MAXSETSIZE TO',
      '8 ENCRYPTION FOR DATABASE',
      '9 ENCRYPTION ALGORITHM',
      '10 COMPRESSION ALGORITHM',
      '11 SNAPSHOT CONTROLFILE NAME',
      '12 CHANNEL',
      '13 CHANNEL',
      '14 ARCHIVELOG DELETION POLICY',
      '15 RETENTION POLICY',
      '16 DEVICE TYPE',
    ]);
    const value = (conf: number): string => rows[conf - 1][2];
    expect(value(1)).toBe('OFF');
    expect(value(2)).toBe("'stby' CONNECT IDENTIFIER  'stby'");
    expect(value(3)).toBe("'SBT_TAPE'");
    expect(value(4)).toBe('OFF');
    expect(value(7)).toBe('1 G');
    expect(value(8)).toBe('ON');
    expect(value(9)).toBe("'AES256'");
    expect(value(10)).toBe("'MEDIUM' AS OF RELEASE 'DEFAULT' OPTIMIZE FOR LOAD TRUE");
    expect(value(11)).toBe("TO '/tmp/snapcf.f'");
    expect(value(14)).toBe('TO BACKED UP 1 TIMES TO DISK');
    expect(value(15)).toBe('TO RECOVERY WINDOW OF 3 DAYS');
    expect(value(16)).toBe('DISK PARALLELISM 1 BACKUP TYPE TO BACKUPSET');
    expect(query("select distinct con_id from v$rman_configuration;")).toEqual(['0']);
  });

  it('an explicit default value is a record: no `# default` mark, BASIC ends with TRUE;', () => {
    const [, , , show] = rman(
      'configure backup optimization off;',
      'configure device type disk parallelism 1 backup type to backupset;',
      "configure compression algorithm 'BASIC';",
      'show all;',
    );
    expect(show).toContain('\nCONFIGURE BACKUP OPTIMIZATION OFF;\n');
    expect(show).toContain('\nCONFIGURE DEVICE TYPE DISK PARALLELISM 1 BACKUP TYPE TO BACKUPSET;\n');
    expect(show).toContain("\nCONFIGURE COMPRESSION ALGORITHM 'BASIC' AS OF RELEASE 'DEFAULT' OPTIMIZE FOR LOAD TRUE;\n");
    expect(show).toContain('\nCONFIGURE MAXSETSIZE TO UNLIMITED; # default\n');
    expect(records()).toEqual([
      '1|BACKUP OPTIMIZATION|OFF',
      '2|DEVICE TYPE|DISK PARALLELISM 1 BACKUP TYPE TO BACKUPSET',
      "3|COMPRESSION ALGORITHM|'BASIC' AS OF RELEASE 'DEFAULT' OPTIMIZE FOR LOAD TRUE",
    ]);
  });

  it('the old block is printed iff a record existed', () => {
    const [first, second] = rman('configure retention policy to redundancy 1;', 'configure retention policy to redundancy 1;');
    expect(first).not.toContain('old RMAN configuration parameters:');
    expect(second).toContain('old RMAN configuration parameters:\nCONFIGURE RETENTION POLICY TO REDUNDANCY 1;\nnew RMAN configuration parameters:\nCONFIGURE RETENTION POLICY TO REDUNDANCY 1;\nnew RMAN configuration parameters are successfully stored');
  });

  it('a CLEAR of an unset parameter prints the reset line alone', () => {
    const [cleared] = rman('configure retention policy clear;');
    expect(cleared).not.toContain('old RMAN configuration parameters:');
    expect(cleared).toContain('RMAN configuration parameters are successfully reset to default value');
  });

  it('CHANNEL lines follow the record order, not the channel number', () => {
    const [, , , show] = rman(
      "configure channel device type disk format '/tmp/bk_%U';",
      'configure channel 2 device type disk maxpiecesize 1g;',
      'configure channel 1 device type disk maxpiecesize 2g;',
      'show channel;',
    );
    expect(show).toContain("CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT   '/tmp/bk_%U';\nCONFIGURE CHANNEL 2 DEVICE TYPE DISK MAXPIECESIZE 1 G;\nCONFIGURE CHANNEL 1 DEVICE TYPE DISK MAXPIECESIZE 2 G;");
    expect(records()).toEqual([
      "1|CHANNEL|DEVICE TYPE DISK FORMAT   '/tmp/bk_%U'",
      '2|CHANNEL|2 DEVICE TYPE DISK MAXPIECESIZE 1 G',
      '3|CHANNEL|1 DEVICE TYPE DISK MAXPIECESIZE 2 G',
    ]);
  });

  it('BACKED UP keeps its count and its device', () => {
    const [disk, tape] = rman(
      'configure archivelog deletion policy to backed up 1 times to device type disk;',
      'configure archivelog deletion policy to backed up 2 times to device type sbt;',
    );
    expect(disk).toContain('CONFIGURE ARCHIVELOG DELETION POLICY TO BACKED UP 1 TIMES TO DISK;');
    expect(tape).toContain("CONFIGURE ARCHIVELOG DELETION POLICY TO BACKED UP 2 TIMES TO 'SBT_TAPE';");
  });

  it('an untouched database has no record, and the view is empty rather than missing', () => {
    expect(query('select count(*) from v$rman_configuration;')).toEqual(['0']);
  });

  it('the record section counts the slots ever used and every record write', () => {
    rman(
      'configure retention policy to redundancy 2;',
      'configure backup optimization on;',
      'configure retention policy to redundancy 3;',
      'configure retention policy clear;',
      'configure backup optimization clear;',
      'configure maxsetsize clear;',
    );
    expect(records()).toEqual([]);
    expect(query("select records_total || ' ' || records_used || ' ' || last_recid from v$controlfile_record_section where type = 'RMAN CONFIGURATION';")).toEqual(['50 2 6']);
  });

  it('WITNESS: SHOW ALL of an untouched database is all defaults', () => {
    const [show] = rman('show all;');
    const lines = show.split('\n').filter(line => line.startsWith('CONFIGURE '));
    expect(lines.length).toBeGreaterThan(10);
    expect(lines.every(line => line.endsWith('; # default'))).toBe(true);
  });
});

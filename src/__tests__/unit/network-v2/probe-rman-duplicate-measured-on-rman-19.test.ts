/**
 * DUPLICATE measured on RMAN 19.3 (container ora19, captures p48, p49 and p50: clone from the active database, clone from backups, auxiliary without SPFILE, unreachable directory, standby).
 * The simulator restored the files on an auxiliary that could be OPEN, renamed them after the database name, never changed the auxiliary's own database, accepted and ignored FROM ACTIVE DATABASE,
 * NOFILENAMECHECK, UNTIL and DB_FILE_NAME_CONVERT, and printed a two-line memory script. It now runs every step of the memory scripts on the auxiliary through its Oracle Net session.
 * The missing piece on a second host (RMAN-06026, RMAN-06024) follows the message texts of the error manual: the container has a single host.
 * Discriminated with git stash on src: 13 of the 15 cases fall. The two that pass either way: the witness (no auxiliary connection), and the parallel channels case, a non-regression of this rewrite
 * (the earlier code allocated ORA_DISK_n once and left the auxiliary's own control files alone).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { DeviceCatalogRegistry, DeviceConfigRegistry, BackupKey } from '@/terminal/subshells/rman';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

const ORADATA = '/u01/app/oracle/oradata/ORCL';
let lab: RmanLab;

const rman = (statement: string, auxiliary = `auxiliary sys/oracle@${lab.drIp}:1521/ORCL`): string =>
  lab.sh(lab.prod, `rman target sys/oracle@${lab.prodIp}:1521/ORCL ${auxiliary} <<'EOF'\n${statement}\nEOF`);
const prod = (statement: string): string => lab.sql(lab.prod, statement);
const dr = (statement: string): string => lab.sql(lab.dr, statement);
const restartAuxiliary = (): void => { dr('SHUTDOWN IMMEDIATE;'); dr('STARTUP NOMOUNT;'); };
const auxiliaryNamed = (name: string): void => { dr(`ALTER SYSTEM SET db_name='${name}' SCOPE=SPFILE;`); restartAuxiliary(); };
const failureOf = (output: string): string => output.slice(output.indexOf('RMAN-05501')).split('\n\n')[0].trimEnd();

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  BackupKey._reset(); DeviceCatalogRegistry._reset(); DeviceConfigRegistry._reset();
  lab = await buildRmanLab();
  for (const statement of ['SHUTDOWN IMMEDIATE;', 'STARTUP MOUNT;', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;',
    'CREATE TABLE clients (id NUMBER) TABLESPACE users;', 'INSERT INTO clients VALUES (7);', 'COMMIT;']) prod(statement);
});

describe('DUPLICATE from the active database', () => {
  it('clones the target under another name, with its own DBID, and opens it', () => {
    auxiliaryNamed('COPIE');
    const output = rman('duplicate target database to copie from active database nofilenamecheck;');
    expect(output).toContain('connected to auxiliary database: COPIE (not mounted)');
    expect(output).toContain('Finished Duplicate Db at');
    expect(dr('SELECT name, open_mode, database_role FROM v$database;')).toMatch(/COPIE\s+READ WRITE\s+PRIMARY/);
    expect(dr('SELECT id FROM clients;')).toMatch(/^\s+7$/m);
    const identity = (text: string): string | undefined => /\d{9,}/.exec(text)?.[0];
    expect(identity(dr('SELECT dbid FROM v$database;'))).not.toBe(identity(prod('SELECT dbid FROM v$database;')));
    expect(dr('SELECT name FROM v$tempfile;')).toContain(`${ORADATA}/temp01.dbf`);
    dr('INSERT INTO clients VALUES (8);'); dr('COMMIT;');
    expect(prod('SELECT count(*) FROM clients;')).toMatch(/^\s+1$/m);
  });

  it('prints the memory scripts in the captured order and wording', () => {
    auxiliaryNamed('COPIE');
    const output = rman('duplicate target database to copie from active database nofilenamecheck;');
    const steps = [
      "   sql clone \"alter system set  db_name = \n ''ORCL'' comment=\n ''Modified by RMAN duplicate'' scope=spfile\";",
      '   shutdown clone immediate;\n   startup clone force nomount',
      `   restore clone from service  '${lab.prodIp}:1521/ORCL' primary controlfile;\n   alter clone database mount;\n}`,
      'channel ORA_AUX_DISK_1: using network backup set from service',
      'database mounted',
      `   set newname for datafile  1 to \n "${ORADATA}/system01.dbf";`,
      '   from  nonsparse   from service ',
      'sql statement: alter system archive log current\ncurrent log archived',
      '           archivelog from scn  ',
      'datafile 1 switched to datafile copy',
      '   recover\n   clone database\n    delete archivelog\n   ;',
      'media recovery complete, elapsed time: ',
      '   delete clone force archivelog all;',
      "''Reset to original value by RMAN'' scope=spfile\";",
      'sql statement: CREATE CONTROLFILE REUSE SET DATABASE "COPIE" RESETLOGS ARCHIVELOG ',
      'renamed tempfile 1 to ',
      'cataloged datafile copy',
      '   Alter clone database open resetlogs;',
      'database opened\nFinished Duplicate Db at',
    ];
    const positions = steps.map((step) => output.indexOf(step));
    expect(positions).not.toContain(-1);
    expect(positions).toEqual([...positions].sort((left, right) => left - right));
  });

  it('announces each target channel once with PARALLELISM 2, and writes a sound control file at each location', () => {
    auxiliaryNamed('COPIE');
    const output = rman('configure device type disk parallelism 2;\nduplicate target database to copie from active database nofilenamecheck;');
    expect(output.match(/^allocated channel: ORA_DISK_\d$/gm)).toEqual(['allocated channel: ORA_DISK_1', 'allocated channel: ORA_DISK_2']);
    expect(lab.sh(lab.dr, `head -qn 1 ${ORADATA}/control01.ctl ${ORADATA}/control02.ctl`).trim().split('\n')).toEqual(['[ORACLE CONTROL FILE 1]', '[ORACLE CONTROL FILE 2]']);
  });

  it('refuses another name than the one of the auxiliary (RMAN-05520)', () => {
    auxiliaryNamed('COPIE');
    expect(failureOf(rman('duplicate target database to autre from active database nofilenamecheck;')))
      .toBe('RMAN-05501: aborting duplication of target database\nRMAN-05520: database name mismatch, auxiliary instance has COPIE, command specified AUTRE');
  });

  it('refuses file names of the target, in descending order, then gives the auxiliary its parameters back and stops it', () => {
    auxiliaryNamed('COPIE');
    const output = rman('duplicate target database to copie from active database;');
    expect(failureOf(output)).toContain(['users01', 'undotbs01', 'sysaux01', 'system01']
      .map((file) => `RMAN-05001: auxiliary file name ${ORADATA}/${file}.dbf conflicts with a file used by the target database`).join('\n'));
    expect(output).toContain("sql statement: alter system reset  db_unique_name scope=spfile\n\nOracle instance shut down\nRMAN-00571");
    const again = rman('duplicate target database to copie from active database;');
    expect(again).toContain('connected to auxiliary database (not started)');
    expect(failureOf(again)).toContain('RMAN-06403: could not obtain a fully authorized session\nRMAN-04006: error from auxiliary database: ORA-01034: ORACLE not available');
    dr('STARTUP NOMOUNT;');
    expect(dr('SHOW PARAMETER db_name')).toMatch(/db_name\s+string\s+COPIE/);
  });

  it('DB_FILE_NAME_CONVERT and LOG_FILE_NAME_CONVERT name the files of the clone', () => {
    dr("ALTER SYSTEM SET log_file_name_convert='oradata/ORCL','oradata/COPIE' SCOPE=SPFILE;");
    auxiliaryNamed('COPIE');
    const output = rman("duplicate target database to copie from active database db_file_name_convert 'oradata/ORCL','oradata/COPIE';");
    expect(output).toContain('Finished Duplicate Db at');
    expect(dr('SELECT name FROM v$datafile;').match(/oradata\/COPIE\//g)).toHaveLength(4);
    expect(dr('SELECT member FROM v$logfile;').match(/oradata\/COPIE\//g)).toHaveLength(3);
    expect(lab.sh(lab.dr, 'ls /u01/app/oracle/oradata/COPIE')).toContain('users01.dbf');
    expect(lab.sh(lab.prod, 'ls /u01/app/oracle/oradata/COPIE')).toContain('No such file');
  });

  it('a directory oracle cannot create stops the restore with the captured stack', () => {
    auxiliaryNamed('COPIE');
    const output = rman("duplicate target database to copie from active database nofilenamecheck db_file_name_convert '/u01/app/oracle/oradata/ORCL/users','/nullepart/oradata/users';");
    expect(output).toContain('dbms_backup_restore.restoreCancel() failed\nOracle instance started');
    expect(failureOf(output)).toBe([
      'RMAN-05501: aborting duplication of target database', 'RMAN-03015: error occurred in stored script Memory Script',
      'ORA-19660: some files in the backup set could not be verified', 'ORA-19661: datafile 4 could not be verified',
      `ORA-19849: error while reading backup piece from service ${lab.prodIp}:1521/ORCL`,
      'ORA-19504: failed to create file "/nullepart/oradata/users01.dbf"', 'ORA-27040: file create error, unable to create file',
      'Linux-x86_64 Error: 13: Permission denied', 'Additional information: 3',
    ].join('\n'));
  });

  it('refuses a mounted auxiliary before archiving the current log (RMAN-05500)', () => {
    const output = rman('duplicate target database to orcl from active database nofilenamecheck;');
    expect(failureOf(output)).toBe('RMAN-05501: aborting duplication of target database\nRMAN-05500: the auxiliary database must be not mounted when issuing a DUPLICATE command');
    expect(output).not.toContain('current log archived');
  });
});

describe('DUPLICATE from backups', () => {
  const copyBackupsToAuxiliary = (): void => {
    for (const path of lab.sh(lab.prod, 'find /u01/app/oracle/fast_recovery_area -name "*.bkp"').split('\n').filter(Boolean)) {
      lab.sh(lab.dr, `mkdir -p ${path.slice(0, path.lastIndexOf('/'))}`);
      lab.sh(lab.dr, `cat > ${path} <<'EOF'\n${lab.sh(lab.prod, `cat ${path}`)}\nEOF`);
    }
  };

  it('the auxiliary reads the pieces on its own disk: absent, no control file is found', () => {
    rman('backup database plus archivelog;', '');
    auxiliaryNamed('COPIE');
    const output = rman('duplicate target database to copie nofilenamecheck;');
    expect(output).toContain('   restore clone primary controlfile;');
    expect(output).toMatch(/channel ORA_AUX_DISK_1: ORA-19870: error while restoring backup piece \S+\nORA-19505: failed to identify file/);
    expect(failureOf(output)).toContain('RMAN-06026: some targets not found - aborting restore\nRMAN-06024: no backup or copy of the control file found to restore');
  });

  it('stops at UNTIL SCN: the later row is not in the clone', () => {
    rman('backup database plus archivelog;', '');
    const scn = Number(/\d{6,}/.exec(prod('SELECT current_scn FROM v$database;'))?.[0]);
    prod('INSERT INTO clients VALUES (9);'); prod('COMMIT;'); prod('ALTER SYSTEM SWITCH LOGFILE;');
    rman('backup archivelog all;', '');
    copyBackupsToAuxiliary();
    auxiliaryNamed('COPIE');
    const output = rman(`duplicate target database to copie until scn ${scn + 1} nofilenamecheck;`);
    expect(output).toContain('Finished Duplicate Db at');
    expect(output).toContain(`   set until scn  ${scn + 1};`);
    expect(output).toContain('channel ORA_AUX_DISK_1: starting archived log restore to default destination');
    expect(dr('SELECT id FROM clients;')).toMatch(/^\s+7$/m);
    expect(dr('SELECT id FROM clients;')).not.toMatch(/^\s+9$/m);
  });

  it('a read-only datafile saved long before does not ask for the logs written since its freeze', () => {
    for (const statement of ["CREATE TABLESPACE vieux DATAFILE '/u01/app/oracle/oradata/ORCL/vieux01.dbf' SIZE 10M;", 'ALTER TABLESPACE vieux READ ONLY;']) prod(statement);
    rman('backup database plus archivelog;', '');
    prod('INSERT INTO clients VALUES (8);'); prod('COMMIT;'); prod('ALTER SYSTEM SWITCH LOGFILE;');
    rman('backup tablespace system, sysaux, undotbs1, users;\nbackup archivelog all;', '');
    copyBackupsToAuxiliary();
    auxiliaryNamed('COPIE');
    const scn = Number(/\d{6,}/.exec(prod('SELECT max(next_change#) FROM v$archived_log;'))?.[0]);
    const output = rman(`duplicate target database to copie until scn ${scn} nofilenamecheck;`);
    expect(output).toContain('Finished Duplicate Db at');
    const applied = [...output.matchAll(/^archived log file name=\S+ thread=1 sequence=(\d+)$/gm)].map((match) => Number(match[1]));
    expect(applied).toHaveLength(1);
    expect(dr('SELECT id FROM clients;')).toMatch(/^\s+8$/m);
  });
});

describe('DUPLICATE FOR STANDBY', () => {
  it('sends the password file and leaves a mounted standby of the same database', () => {
    restartAuxiliary();
    const output = rman('duplicate target database for standby from active database dorecover nofilenamecheck;');
    expect(output).toContain("   passwordfile auxiliary format  '");
    expect(output).toContain('   recover\n   standby\n   clone database\n    delete archivelog');
    expect(output).toContain('Finished Duplicate Db at');
    expect(dr('SELECT open_mode, database_role, controlfile_type FROM v$database;')).toMatch(/MOUNTED\s+PHYSICAL STANDBY\s+STANDBY/);
    const identity = (text: string): string | undefined => /\d{9,}/.exec(text)?.[0];
    expect(identity(dr('SELECT dbid FROM v$database;'))).toBe(identity(prod('SELECT dbid FROM v$database;')));
  });
});

describe('CREATE CONTROLFILE', () => {
  const statement = (head: string, groups = 2): string => `CREATE CONTROLFILE REUSE ${head} LOGFILE ${Array.from({ length: groups }, (_, index) => `GROUP ${index + 1} ('${ORADATA}/redo0${index + 1}.log') SIZE 50M REUSE`).join(', ')} DATAFILE '${ORADATA}/system01.dbf' CHARACTER SET AL32UTF8;`;

  it('refuses a mounted database, a single log group and another name than DB_NAME', () => {
    expect(dr(statement('DATABASE "ORCL" RESETLOGS NOARCHIVELOG'))).toContain('ORA-01503: CREATE CONTROLFILE failed\nORA-01100: database already mounted');
    restartAuxiliary();
    expect(dr(statement('DATABASE "ORCL" RESETLOGS NOARCHIVELOG', 1))).toContain('ORA-01518');
    expect(dr(statement('SET DATABASE "AUTRE" RESETLOGS NOARCHIVELOG'))).toContain("ORA-01503: CREATE CONTROLFILE failed\nORA-01504: database name 'AUTRE' does not match parameter db_name 'ORCL'");
  });

  it('the datafiles left out come back as MISSING files once the database is open', () => {
    restartAuxiliary();
    expect(dr(statement('DATABASE "ORCL" RESETLOGS NOARCHIVELOG'))).toContain('Control file created.');
    expect(dr('SELECT count(*) FROM v$datafile;')).toMatch(/^\s+1$/m);
    expect(dr('ALTER DATABASE OPEN;')).toContain('ORA-01589');
    expect(dr('ALTER DATABASE OPEN RESETLOGS;')).toContain('Database altered.');
    expect(dr('SELECT name, status FROM v$datafile WHERE file# = 4;')).toMatch(/\/dbs\/MISSING00004\s+RECOVER/);
  });
});

describe('WITNESS', () => {
  it('without an auxiliary connection the command stops at once (RMAN-06174)', () => {
    expect(failureOf(rman('duplicate target database to copie;', ''))).toBe('RMAN-05501: aborting duplication of target database\nRMAN-06174: not connected to auxiliary database');
  });
});

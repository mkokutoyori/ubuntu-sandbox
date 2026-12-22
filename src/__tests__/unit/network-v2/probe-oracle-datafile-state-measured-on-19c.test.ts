/**
 * Etat des fichiers de donnees, mesure sur une vraie 19.3 EE (captures p13 et p14 du 22 decembre 2026) :
 * - apres SHUTDOWN ABORT, base montee, V$DATAFILE_HEADER.FUZZY vaut YES et V$DATAFILE.LAST_CHANGE# est vide ; apres un arret
 *   propre, NO et le SCN du point de reprise ;
 * - RESTORE laisse V$DATAFILE.STATUS a ONLINE, un fichier mis hors ligne base ouverte passe a RECOVER ;
 * - SYSTEM ne se met pas hors ligne base ouverte (ORA-01541), se met a SYSOFF base montee et bloque l'ouverture (ORA-01147) ;
 *   le tablespace d'annulation ne se met pas hors ligne (ORA-30042) ;
 * - RESTORE cree un fichier jamais sauvegarde (« creating datafile file number=n name=... ») et RECOVER rejoue tout son contenu ;
 * - SWITCH TO COPY garde l'ancien fichier comme copie s'il est encore sur le disque, avec l'etiquette de la copie dont il venait ;
 * - un tempfile efface est recree a l'ouverture, le journal d'alerte le dit ;
 * - ALTER DATABASE OPEN refuse sous RMAN rend « failure of sql statement command at ».
 * RENAME FILE ne deplace rien : le fichier doit deja etre au nouvel endroit. ORA-01511, ORA-01141 et ORA-01121 viennent de la page
 * d'erreurs d'Oracle ; leur empilement (ORA-01110, ORA-27037) n'est pas une capture.
 *
 * Discrimine par `git stash` : 11 des 13 cas tombent avant. Passent dans les deux cas : le TEMOIN (RMAN-06023 sur un fichier d'origine) et
 * les lignes de la copie apres un redemarrage (non-regression : la memoire les portait deja).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';
import { ORACLE_ERRORS } from '@/database/oracle/OracleConfig';

const ORADATA = '/u01/app/oracle/oradata/ORCL';
let server: LinuxServer;
let sqlplus: SqlPlusSubShell;

const sql = (...lines: string[]): string => lines.map((line) => sqlplus.processLine(line).output.join('\n')).join('\n');
const sh = (command: string): string => server.executeShellCommandSync(command);
const rman = (...lines: string[]): string => {
  const { subShell } = ReactiveRmanSubShell.create(server, ['target', '/']);
  const output = lines.map((line) => subShell.processLine(line).output.join('\n')).join('\n');
  subShell.dispose();
  return output;
};
const scalar = (query: string): string => sql(query).split('\n').map((line) => line.trim()).filter((line) => line !== '')[2] ?? '';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'srv-ora', 0, 0);
  sqlplus = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']).subShell;
  sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;');
});

const createCareTablespace = (): void => {
  sql(
    `CREATE TABLESPACE soins DATAFILE '${ORADATA}/soins01.dbf' SIZE 5M;`,
    'CREATE TABLE system.soin (n NUMBER) TABLESPACE soins;', 'INSERT INTO system.soin VALUES (1);', 'COMMIT;',
  );
};

describe('datafile headers after a crash and after a clean shutdown', () => {
  it('marks every online file fuzzy and leaves LAST_CHANGE# empty after an abort', () => {
    sql('SHUTDOWN ABORT', 'STARTUP MOUNT');
    expect(sql('SELECT file#, fuzzy FROM v$datafile_header;')).toMatch(/^\s+4 YES$/m);
    expect(sql('SELECT file#, last_change# FROM v$datafile;')).toMatch(/^\s+4\s*$/m);
  });

  it('closes them at the checkpoint after a clean shutdown', () => {
    sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT');
    expect(sql('SELECT file#, fuzzy FROM v$datafile_header;')).toMatch(/^\s+4 NO$/m);
    expect(scalar('SELECT COUNT(*) FROM v$datafile WHERE last_change# = checkpoint_change#;')).toBe(scalar('SELECT COUNT(*) FROM v$datafile;'));
  });

  it('keeps ONLINE for a restored file and says RECOVER for a file taken offline while open', () => {
    rman('BACKUP DATAFILE 4;');
    sql('ALTER DATABASE DATAFILE 4 OFFLINE;');
    expect(scalar('SELECT status FROM v$datafile WHERE file# = 4;')).toBe('RECOVER');
    expect(scalar('SELECT COUNT(last_change#) FROM v$datafile WHERE file# = 4;')).toBe('1');
    rman('RECOVER DATAFILE 4;');
    sql('ALTER DATABASE DATAFILE 4 ONLINE;', 'SHUTDOWN IMMEDIATE', 'STARTUP MOUNT');
    rman('RESTORE DATAFILE 4;');
    expect(scalar('SELECT status FROM v$datafile WHERE file# = 4;')).toBe('ONLINE');
    expect(scalar('SELECT recover FROM v$datafile_header WHERE file# = 4;')).toBe('YES');
  });
});

describe('SYSTEM and undo cannot leave an open database', () => {
  it('refuses both while the database is open', () => {
    expect(sql('ALTER DATABASE DATAFILE 1 OFFLINE;')).toContain(ORACLE_ERRORS.ORA_01541);
    expect(sql('ALTER TABLESPACE system OFFLINE;')).toContain(ORACLE_ERRORS.ORA_01541);
    expect(sql('ALTER TABLESPACE undotbs1 OFFLINE;')).toContain(ORACLE_ERRORS.ORA_30042);
  });

  it('shows SYSOFF on a mounted database, which then refuses to open', () => {
    sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE DATAFILE 1 OFFLINE;');
    expect(scalar('SELECT status FROM v$datafile WHERE file# = 1;')).toBe('SYSOFF');
    expect(sql('ALTER DATABASE OPEN;')).toMatch(/ORA-01147: SYSTEM tablespace file 1 is offline\nORA-01110: data file 1: '/);
    expect(sql('ALTER DATABASE DATAFILE 1 ONLINE;', 'ALTER DATABASE OPEN;')).not.toMatch(/ORA-/);
  });
});

describe('RESTORE of a datafile that was never backed up', () => {
  it('creates it empty and RECOVER replays everything since its creation', () => {
    createCareTablespace();
    sql('SHUTDOWN ABORT');
    sh(`rm ${ORADATA}/soins01.dbf`);
    sql('STARTUP MOUNT');
    const restored = rman('RESTORE DATAFILE 5;');
    expect(restored).toContain(`creating datafile file number=5 name=${ORADATA}/soins01.dbf\nrestore not done; all files read only, offline, excluded, or already restored`);
    expect(restored).not.toMatch(/RMAN-/);
    expect(rman('RECOVER DATAFILE 5;')).toContain('media recovery complete');
    expect(sql('ALTER DATABASE OPEN;')).not.toMatch(/ORA-/);
    expect(scalar('SELECT COUNT(*) FROM system.soin;')).toBe('1');
  });

  it('WITNESS — a file as old as the database still answers RMAN-06023', () => {
    sql('ALTER DATABASE DATAFILE 4 OFFLINE;');
    expect(rman('RESTORE DATAFILE 4;')).toContain('RMAN-06023: no backup or copy of datafile 4 found to restore');
  });
});

describe('SWITCH TO COPY exchanges the two files', () => {
  const switchToCopy = (): string => rman('ALTER DATABASE DATAFILE 5 OFFLINE;', 'SWITCH DATAFILE 5 TO COPY;', 'RECOVER DATAFILE 5;', 'ALTER DATABASE DATAFILE 5 ONLINE;', 'LIST COPY OF DATAFILE 5;');

  it('lists the former file as a copy when it is still on disk, with the tag it came from', () => {
    createCareTablespace();
    const tag = /tag=(TAG\w+)/.exec(rman(`BACKUP AS COPY DATAFILE 5 FORMAT '/u01/app/oracle/soins_copie.dbf';`))?.[1];
    sh(`rm ${ORADATA}/soins01.dbf`);
    expect(switchToCopy()).toContain('specification does not match any datafile copy in the repository');
    rman(`BACKUP AS COPY DATAFILE 5 FORMAT '${ORADATA}/soins01.dbf';`);
    const back = switchToCopy();
    expect(back).toMatch(new RegExp(`Name: /u01/app/oracle/soins_copie\\.dbf\\n\\s+Tag: ${tag}`));
    expect(sh('ls /u01/app/oracle/soins_copie.dbf')).not.toMatch(/No such/);
    expect(scalar('SELECT COUNT(*) FROM system.soin;')).toBe('1');
  });

  it('keeps the rows of the copy across a restart', () => {
    createCareTablespace();
    rman(`BACKUP AS COPY DATAFILE 5 FORMAT '/u01/app/oracle/soins_copie.dbf';`);
    sql('INSERT INTO system.soin VALUES (2);', 'COMMIT;');
    sh(`rm ${ORADATA}/soins01.dbf`);
    switchToCopy();
    sql('SHUTDOWN IMMEDIATE', 'STARTUP');
    expect(scalar('SELECT COUNT(*) FROM system.soin;')).toBe('2');
  });
});

describe('RENAME FILE only writes the control file', () => {
  it('refuses a file in use, then a target that does not exist', () => {
    const rename = `ALTER DATABASE RENAME FILE '${ORADATA}/users01.dbf' TO '/u01/app/oracle/users01.dbf';`;
    expect(sql(rename)).toMatch(/ORA-01511: error in renaming log\/data files\nORA-01121: cannot rename database file 4 - file is in use or recovery\nORA-01110: data file 4/);
    sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT');
    expect(sql(rename)).toMatch(/ORA-01141: error renaming data file 4 - new file '\/u01\/app\/oracle\/users01\.dbf'\s+not found/);
    sh(`mv ${ORADATA}/users01.dbf /u01/app/oracle/users01.dbf`);
    expect(sql(rename, 'ALTER DATABASE OPEN;')).not.toMatch(/ORA-/);
    expect(scalar('SELECT COUNT(*) FROM hr.employees;')).not.toBe('0');
  });

  it('MOVE DATAFILE carries the content of an online file', () => {
    createCareTablespace();
    const before = sh(`cat ${ORADATA}/soins01.dbf`);
    expect(sql("ALTER DATABASE MOVE DATAFILE 5 TO '/u01/app/oracle/soins01.dbf';")).toContain('Database altered.');
    expect(sh('cat /u01/app/oracle/soins01.dbf')).toBe(before);
    expect(sh(`ls ${ORADATA}/soins01.dbf`)).toMatch(/No such file/);
  });
});

describe('opening', () => {
  it('re-creates a lost tempfile and says so in the alert log', () => {
    sql('SHUTDOWN IMMEDIATE');
    sh(`rm ${ORADATA}/temp01.dbf`);
    expect(sql('STARTUP')).toContain('Database opened.');
    expect(sh(`ls ${ORADATA}/temp01.dbf`)).not.toMatch(/No such/);
    const alert = sh('cat /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log');
    expect(alert).toContain(`Re-creating tempfile ${ORADATA}/temp01.dbf`);
    expect(alert).toContain('File 201 not verified due to error ORA-01157');
  });

  it('RMAN reports a refused ALTER DATABASE OPEN as a sql statement failure', () => {
    expect(rman('ALTER DATABASE OPEN;')).toMatch(/RMAN-03002: failure of sql statement command at \S+ \S+\nORA-01531: a database already open by the instance/);
  });
});

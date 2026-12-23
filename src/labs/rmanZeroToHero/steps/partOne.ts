import type { TutorialStep } from '@/labs/tutorial/engine';
import { oracleStepBuilders } from '@/labs/tutorial/oracleSteps';
import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';
import { HOSTS } from '../plan';

const ORA = HOSTS.oracle.device;
const { root, oracle, sql, rman } = oracleStepBuilders(ORA);
const WIDE_PAGE = 'SET LINESIZE 100 PAGESIZE 50';

const ARCHIVE_DIR = ORACLE_CONFIG.ARCHIVELOG_DIR;
const FRA_DATABASE_DIR = `${ORACLE_CONFIG.FRA}/ORCL`;
const LOG_GROUPS = 'SELECT group#, sequence#, members, bytes/1024/1024 AS mo, status, archived FROM v$log ORDER BY group#;';

const ANIMALS_WITH_SPECIES = 'SELECT a.nom, e.nom AS espece, a.statut FROM refuge.animaux a JOIN refuge.especes e ON e.espece_id = a.espece_id ORDER BY a.animal_id;';

export const PART_ONE_STEPS: readonly TutorialStep[] = [
  oracle('avant-propos-invite', ORA, 'hostname', [/^srv-ora$/m]),

  root('ch2-root-bonjour', ORA, 'whoami\nhostname', [/^root$/m, /^srv-ora$/m]),
  oracle('lab-qui-suis-je', ORA, 'hostname\nid', [/^srv-ora$/m, /uid=54321\(oracle\) gid=54321\(oinstall\) groups=54321\(oinstall\),54322\(dba\)/]),
  oracle('ch2-environnement', ORA, 'echo $ORACLE_SID\necho $ORACLE_HOME\nwhich sqlplus rman', [/^ORCL$/m, new RegExp(`^${ORACLE_CONFIG.HOME}$`, 'm'), new RegExp(`^${ORACLE_CONFIG.BIN_DIR}/sqlplus$`, 'm'), new RegExp(`^${ORACLE_CONFIG.BIN_DIR}/rman$`, 'm')]),
  oracle('ch2-reseau', ORA, 'ping -c 2 srv-sauv', [/2 packets transmitted, 2 received, 0% packet loss/]),
  sql('ch2-premiere-requete', 'SELECT name, open_mode FROM v$database;', [/ORCL\s+READ WRITE/]),
  sql('ch2-animaux', `${WIDE_PAGE}\n${ANIMALS_WITH_SPECIES}`, [/^Rex\s+Chien\s+ADOPTE$/m, /^Tornade\s+Chien\s+SOINS$/m, /12 rows selected\./], { forbids: [/^NOM.*\n[-\s]+\n(?:.*\n)+NOM/m] }),

  oracle('ch3-processus', ORA, 'ps -ef | grep -E "ora_(pmon|smon|dbw0|lgwr|ckpt)" | grep -v grep', ['pmon', 'smon', 'dbw0', 'lgwr', 'ckpt'].map((name) => new RegExp(`^oracle\\s+\\d+\\s+1\\s.*ora_${name}_ORCL$`, 'm'))),
  sql('ch3-instance', 'COLUMN host_name FORMAT a20\nSELECT instance_name, status, host_name FROM v$instance;\nSHOW SGA', [/^ORCL\s+OPEN\s+srv-ora$/m, /^Total System Global Area\s+\d+ bytes$/m, /^Database Buffers\s+\d+ bytes$/m]),
  sql('ch3-fichiers-de-donnees', `${WIDE_PAGE}\nCOLUMN tablespace_name FORMAT a15\nCOLUMN file_name FORMAT a45\nSELECT file_id, tablespace_name, file_name, bytes/1024/1024 AS mo FROM dba_data_files ORDER BY file_id;`, [/^\s+1 SYSTEM\s+\S+system01\.dbf/m, /^\s+5 REFUGE_DATA\s+\S+refuge01\.dbf\s+50$/m]),
  sql('ch3-tablespaces', 'SELECT tablespace_name, contents FROM dba_tablespaces;\nCOLUMN name FORMAT a45\nSELECT name FROM v$tempfile;', [/^TEMP\s+TEMPORARY$/m, /^UNDOTBS1\s+UNDO$/m, /temp01\.dbf$/m]),
  sql('ch3-controle', 'COLUMN name FORMAT a45\nSELECT name FROM v$controlfile;', [/control01\.ctl$/m, /control02\.ctl$/m]),
  sql('ch3-journaux', 'COLUMN member FORMAT a45\nSELECT group#, member FROM v$logfile ORDER BY group#;', [/^\s+1 \S+redo01\.log$/m, /^\s+3 \S+redo03\.log$/m]),
  oracle('ch3-dbs', ORA, 'ls $ORACLE_HOME/dbs', [/orapwORCL/, /spfileORCL\.ora/], { forbids: [/initORCL/] }),
  sql('ch3-spfile', 'SHOW PARAMETER spfile', [/^spfile\s+string\s+\/u01\/app\/oracle\/product\/19c\/db$/m, /^\s{49}home_1\/dbs\/spfileORCL\.ora$/m]),
  sql('ch3-demarrage-trois-temps', 'SHUTDOWN IMMEDIATE\nSTARTUP NOMOUNT\nSELECT status FROM v$instance;\nALTER DATABASE MOUNT;\nSELECT status FROM v$instance;\nALTER DATABASE OPEN;\nSELECT status FROM v$instance;', [/Database closed\.\nDatabase dismounted\.\nORACLE instance shut down\./, /^STARTED$/m, /^MOUNTED$/m, /^OPEN$/m]),

  sql('ch4-v-log', LOG_GROUPS, [/^\s+\d\s+\d+\s+1\s+\d+ CURRENT\s+NO$/m]),
  sql('ch4-switch', 'ALTER SYSTEM SWITCH LOGFILE;\nSELECT group#, sequence#, status FROM v$log ORDER BY group#;', [/^System altered\.$/m, /^\s+\d\s+\d+ ACTIVE$/m, /^\s+\d\s+\d+ CURRENT$/m]),
  sql('ch4-archive-log-list-avant', 'ARCHIVE LOG LIST', [/^Database log mode\s+No Archive Mode$/m, /^Automatic archival\s+Disabled$/m], { forbids: [/^Next log sequence/m] }),
  sql('ch4-passage-archivelog', 'SHUTDOWN IMMEDIATE\nSTARTUP MOUNT\nALTER DATABASE ARCHIVELOG;\nALTER DATABASE OPEN;', [/^Database mounted\.$/m, /^Database altered\.\n(?:.*\n)+Database altered\.$/m]),
  sql('ch4-archive-log-list-apres', 'ARCHIVE LOG LIST', [/^Database log mode\s+Archive Mode$/m, /^Automatic archival\s+Enabled$/m, new RegExp(`^Archive destination\\s+${ARCHIVE_DIR}$`, 'm'), /^Next log sequence to archive\s+\d+$/m]),
  sql('ch4-premiere-archive', 'ALTER SYSTEM SWITCH LOGFILE;\nCOLUMN name FORMAT a50\nSELECT sequence#, name FROM v$archived_log;\nSELECT group#, sequence#, status, archived FROM v$log ORDER BY group#;', [new RegExp(`^\\s+\\d+ ${ARCHIVE_DIR}/1_\\d+_\\d+\\.dbf$`, 'm'), /^\s+\d\s+\d+ ACTIVE\s+YES$/m, /^\s+\d\s+\d+ CURRENT\s+NO$/m]),
  sql('ch4-format', 'SHOW PARAMETER log_archive_format', [/^log_archive_format\s+string\s+%t_%s_%r\.dbf$/m]),
  oracle('ch4-ls-archives', ORA, `ls -l ${ARCHIVE_DIR}`, [/^-rw-r----- 1 oracle oinstall\s+\d+ .+ 1_\d+_\d+\.dbf$/m]),

  rman('ch5-connexion', 'EXIT;', [/^Recovery Manager: Release 19\.0\.0\.0\.0 - Production on /m, /^Version 19\.3\.0\.0\.0$/m, /^connected to target database: ORCL \(DBID=\d+\)$/m, /^Recovery Manager complete\.$/m], { keepBanner: true }),
  rman('ch5-point-virgule', 'SHOW RETENTION POLICY\n;', [/^2> ;$/m, /^CONFIGURE RETENTION POLICY TO REDUNDANCY 1; # default$/m]),
  rman('ch5-report-schema', 'REPORT SCHEMA;', [/^1\s+800\s+SYSTEM\s+YES\s+\S+system01\.dbf$/m, /^3\s+200\s+UNDOTBS1\s+YES\s+/m, /^5\s+50\s+REFUGE_DATA\s+NO\s+\S+refuge01\.dbf$/m, /^1\s+100\s+TEMP\s+32767\s+\S+temp01\.dbf$/m]),
  rman('ch5-show-all', 'SHOW ALL;', [/^CONFIGURE RETENTION POLICY TO REDUNDANCY 1; # default$/m, /^CONFIGURE DEFAULT DEVICE TYPE TO DISK; # default$/m, /^CONFIGURE CONTROLFILE AUTOBACKUP ON; # default$/m, /^CONFIGURE DEVICE TYPE DISK PARALLELISM 1 BACKUP TYPE TO BACKUPSET; # default$/m]),
  sql('ch5-fra', 'SHOW PARAMETER db_recovery_file_dest', [/^db_recovery_file_dest\s+string\s+\/u01\/app\/oracle\/fast_recovery_$/m, /^db_recovery_file_dest_size\s+big integer 4G$/m]),
  rman('ch5-besoin-avant', 'REPORT NEED BACKUP;', [/^Report of files with less than 1 redundant backups$/m, /^1\s+0\s+\S+system01\.dbf$/m, /^5\s+0\s+\S+refuge01\.dbf$/m]),
  rman('ch5-premiere-sauvegarde', 'BACKUP DATABASE;', [/^allocated channel: ORA_DISK_1$/m, /^input datafile file number=00005 name=\S+refuge01\.dbf$/m, /piece handle=\S+\/backupset\/\d{4}_\d\d_\d\d\/o1_mf_nnndf_TAG\d{8}T\d{6}_\w+_\.bkp/, /^Finished backup at /m, /^Finished Control File and SPFILE Autobackup at /m], { forbids: [/RMAN-\d{5}/] }),
  rman('ch5-list-summary', 'LIST BACKUP SUMMARY;', [/^1\s+B\s+F\s+A\s+DISK\s+\S+\s+1\s+1\s+NO\s+TAG\d{8}T\d{6}$/m, /^2\s+B\s+F\s+A\s+DISK\s+/m]),
  rman('ch5-list-database', 'LIST BACKUP OF DATABASE;', [/^1\s+Full\s+\S+\s+DISK\s+/m, /Piece Name: \S+o1_mf_nnndf_/, /^\s+5\s+Full\s+\d+\s+\S+\s+NO\s+\S+refuge01\.dbf$/m]),
  rman('ch5-list-controlfile', 'LIST BACKUP OF CONTROLFILE;', [/^2\s+Full\s+\S+\s+DISK\s+/m, /Piece Name: \S+\/autobackup\/\S+\.bkp/, /Control File Included: Ckp SCN: \d+/]),
  oracle('ch5-fichiers', ORA, `ls -lR ${FRA_DATABASE_DIR}`, [/^drwxr-x--- \d+ oracle oinstall\s+\d+ .+ \S*autobackup\S*$/m, /^drwxr-x--- \d+ oracle oinstall\s+\d+ .+ \S*backupset\S*$/m, /^-rw-r----- 1 oracle oinstall\s+\d+ .+ o1_mf_nnndf_TAG\d{8}T\d{6}_\w+_\.bkp$/m, /^-rw-r----- 1 oracle oinstall\s+\d+ .+ o1_mf_s_\d+_\w+_\.bkp$/m]),
  rman('ch5-besoin-apres', 'REPORT NEED BACKUP;', [/^Report of files with less than 1 redundant backups$/m], { forbids: [/\.dbf$/m] }),
  rman('ch5-tp-sauvegarde', "BACKUP DATABASE TAG 'portes_ouvertes';", [/^Finished backup at /m, /piece handle=\S+o1_mf_nnndf_PORTES_OUVERTES_\w+_\.bkp/], { forbids: [/RMAN-\d{5}/] }),
  rman('ch5-tp-list-tag', "LIST BACKUP TAG 'PORTES_OUVERTES';", [/Tag: PORTES_OUVERTES$/m, /^\s+5\s+Full\s+\d+\s+\S+\s+NO\s+\S+refuge01\.dbf$/m], { forbids: [/Tag: TAG\d/] }),
  rman('ch5-tp-redondance', 'REPORT NEED BACKUP REDUNDANCY 2;', [/^Report of files with less than 2 redundant backups$/m], { forbids: [/\.dbf$/m, /RMAN retention policy/] }),
];

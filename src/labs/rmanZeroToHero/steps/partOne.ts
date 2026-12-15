import type { TutorialStep } from '@/labs/tutorial/engine';
import { oracleStepBuilders } from '@/labs/tutorial/oracleSteps';
import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';
import { HOSTS } from '../plan';

const ORA = HOSTS.oracle.device;
const { root, oracle, sql } = oracleStepBuilders(ORA);
const WIDE_PAGE = 'SET LINESIZE 100 PAGESIZE 50';

const ARCHIVE_DIR = `${ORACLE_CONFIG.BASE}/archivelog`;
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
  oracle('ch3-dbs', ORA, 'ls $ORACLE_HOME/dbs', [/initORCL\.ora/, /orapwORCL/, /spfileORCL\.ora/]),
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
];

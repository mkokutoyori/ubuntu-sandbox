import type { TutorialStep } from '@/labs/tutorial/engine';
import { oracleStepBuilders } from '@/labs/tutorial/oracleSteps';
import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';
import { HOSTS } from '../plan';

const ORA = HOSTS.oracle.device;
const SAUV = HOSTS.backup.device;
const { root, oracle, sql, rman } = oracleStepBuilders(ORA);

const NO_RMAN_ERROR = { forbids: [/RMAN-\d{5}/, /ORA-\d{5}/] };
const NO_ORA_ERROR = { forbids: [/ORA-\d{5}/] };

const HOUR = 3_600_000;
const MINUTE = 60_000;
const ORADATA = ORACLE_CONFIG.ORADATA;
const SECOND_CONTROL_FILE = '/u02/oradata/ORCL/control02.ctl';
const CATALOG_LOGIN = 'rcat/Coffre2027@catalogue';
const OPEN_CATALOG = `CONNECT CATALOG ${CATALOG_LOGIN}\n`;
const GIFTS_TOTAL = 'SELECT COUNT(*), SUM(montant) FROM refuge.dons;';

const inCatalog = (query: string): string => `sqlplus -s ${CATALOG_LOGIN} <<'FIN'\n${query}\nFIN`;
const WITHOUT_WITNESS = inCatalog("SELECT bs_key, tag FROM rc_backup_piece WHERE tag = 'SANS_TEMOIN';");

const CHAPTER_23: readonly TutorialStep[] = [
  sql('ch23-tiroirs', "SHOW PARAMETER control_file_record_keep_time\nSELECT type, records_total, records_used\n  FROM v$controlfile_record_section\n WHERE type IN ('ARCHIVED LOG', 'BACKUP SET', 'RMAN STATUS');", [/record_keep_time\s+integer\s+7/, /^ARCHIVED LOG\s+280\s+\d+$/m, /^BACKUP SET\s+\d+\s+\d+$/m], NO_ORA_ERROR),
  root('ch23-horloge', SAUV, "date\ndate -s '+23 days'", [/Dec 26 .*2026\n+Mon Jan 18 .*2027$/m]),
  sql('ch23-deuxieme-base', 'SELECT name, dbid, open_mode FROM v$database;', [/^ORCL\s+2256424894\s+READ WRITE/m], NO_ORA_ERROR, SAUV),
  sql('ch23-proprietaire', `CREATE TABLESPACE rcat_data\n  DATAFILE '${ORADATA}/rcat01.dbf' SIZE 50M AUTOEXTEND ON;\nCREATE USER rcat IDENTIFIED BY Coffre2027\n  DEFAULT TABLESPACE rcat_data\n  QUOTA UNLIMITED ON rcat_data;\nGRANT recovery_catalog_owner TO rcat;`, [/Tablespace created\./, /User created\./, /Grant succeeded\./], NO_ORA_ERROR, SAUV),
  oracle('ch23-tnsnames', ORA, "cd\ncat >> $ORACLE_HOME/network/admin/tnsnames.ora <<'FIN'\nCATALOGUE =\n  (DESCRIPTION =\n    (ADDRESS = (PROTOCOL = TCP)(HOST = srv-sauv)(PORT = 1521))\n    (CONNECT_DATA = (SERVICE_NAME = ORCL))\n  )\nFIN\ntnsping catalogue | tail -1", [/^OK \(\d+ msec\)$/m]),
  rman('ch23-pas-installe', `${OPEN_CATALOG}LIST BACKUP SUMMARY;`, [/connected to recovery catalog database/, /RMAN-06428: recovery catalog is not installed/]),
  rman('ch23-create', `${OPEN_CATALOG}CREATE CATALOG;`, [/recovery catalog created/], NO_RMAN_ERROR),
  rman('ch23-inconnue', `${OPEN_CATALOG}LIST BACKUP SUMMARY;`, [/RMAN-20001: target database not found in recovery catalog/]),
  rman('ch23-register', `${OPEN_CATALOG}REGISTER DATABASE;`, [/database registered in recovery catalog\nstarting full resync of recovery catalog\nfull resync complete/], NO_RMAN_ERROR),
  oracle('ch23-regarder', ORA, inCatalog('SELECT db_key, dbid, name FROM rc_database;\nSELECT COUNT(*) FROM rc_backup_set;'), [/1603570525 ORCL/, /^\s+\d{3}$/m], NO_ORA_ERROR),
  sql('ch23-comparer', 'SELECT COUNT(*) FROM v$backup_set;', [/^\s+\d{3}$/m], NO_ORA_ERROR),
  rman('ch23-ajout', `${OPEN_CATALOG}ALTER TABLESPACE refuge_data\n  ADD DATAFILE '${ORADATA}/refuge02.dbf' SIZE 20M;`, [/Statement processed\nstarting full resync of recovery catalog\nfull resync complete/], NO_RMAN_ERROR),
  rman('ch23-schema-avant', `${OPEN_CATALOG}REPORT SCHEMA AT TIME 'SYSDATE-1/24';`, [/^8\s+20\s+REFUGE_SOINS/m], { forbids: [/refuge02/, /RMAN-\d{5}/] }),
  rman('ch23-sans-temoin', "BACKUP DATAFILE 9 TAG 'SANS_TEMOIN';", [/using target database control file instead of recovery catalog/, /tag=SANS_TEMOIN/], { ...NO_RMAN_ERROR, advanceMs: 5 * MINUTE }),
  oracle('ch23-absent', ORA, WITHOUT_WITNESS, [/no rows selected/], NO_ORA_ERROR),
  rman('ch23-resync', `${OPEN_CATALOG}RESYNC CATALOG;`, [/starting full resync of recovery catalog\nfull resync complete/], NO_RMAN_ERROR),
  oracle('ch23-present', ORA, WITHOUT_WITNESS, [/^\s+\d+ SANS_TEMOIN$/m], NO_ORA_ERROR),
  rman('ch23-script', `${OPEN_CATALOG}CREATE SCRIPT nuit COMMENT 'incrementale puis menage'\n{\n  SET COMMAND ID TO 'nuit';\n  BACKUP INCREMENTAL LEVEL 1 DATABASE PLUS ARCHIVELOG DELETE INPUT;\n  DELETE NOPROMPT OBSOLETE;\n}\nLIST SCRIPT NAMES;`, [/created script nuit/, /Scripts of Target Database ORCL/], NO_RMAN_ERROR),
  rman('ch23-executer', `${OPEN_CATALOG}RUN { EXECUTE SCRIPT nuit; }`, [/executing script: nuit/, /Finished backup/], { ...NO_RMAN_ERROR, head: 0, tail: 0, shows: [/^$/, /^connected/, /^executing/, /^Starting/, /^Finished/, /obsolete/] }),
  rman('ch23-notaire', `${OPEN_CATALOG}BACKUP DATABASE TAG 'NOTAIRE' KEEP FOREVER;`, [/backup will never be obsolete/, /including current control file in backup set/], { ...NO_RMAN_ERROR, head: 14, tail: 10 }),
  oracle('ch23-gardees', ORA, inCatalog("COLUMN tag FORMAT a12\nSELECT p.tag, COUNT(*) AS jeux, MAX(s.keep_until) AS garder_jusque\n  FROM rc_backup_set s\n  JOIN rc_backup_piece p ON p.bs_key = s.bs_key\n WHERE s.keep = 'YES'\n GROUP BY p.tag\n ORDER BY p.tag;"), [/^BILAN_2026\s+\d+ 05-JAN-28$/m, /^NOTAIRE\s+\d+$/m], NO_ORA_ERROR),
  sql('ch23-don', "INSERT INTO refuge.dons VALUES (9008, 'Ecole des Tilleuls', 60, DATE '2027-01-18');\nCOMMIT;", [/1 row created\./], NO_ORA_ERROR),
  oracle('ch23-bernard', ORA, `rm ${ORADATA}/control01.ctl ${SECOND_CONTROL_FILE}\nls ${ORADATA}/*.ctl`, [/No such file or directory/]),
  sql('ch23-abort', 'SHUTDOWN ABORT', [/ORACLE instance shut down\./]),
  rman('ch23-amnesie', 'STARTUP NOMOUNT;\nLIST BACKUP SUMMARY;', [/Oracle instance started/, /RMAN-03002: failure of list command/, /ORA-01507: database not mounted/]),
  rman('ch23-memoire', `${OPEN_CATALOG}RESTORE CONTROLFILE;`, [/restoring control file/, /output file name=\/u02/], NO_RMAN_ERROR),
  rman('ch23-rouvrir', `${OPEN_CATALOG}ALTER DATABASE MOUNT;\nRECOVER DATABASE;\nALTER DATABASE OPEN RESETLOGS;`, [/media recovery complete/, /new incarnation of database registered in recovery catalog/], { ...NO_RMAN_ERROR, head: 0, tail: 0, shows: [/^$/, /^connected/, /^Statement/, /^Starting recover/, /^archived log/, /^media/, /^Finished recover/, /^new inc/, /resync/] }),
  sql('ch23-compte', GIFTS_TOTAL, [/^\s+3312\s+34280\.5$/m], NO_ORA_ERROR),
  rman('ch23-apres', `${OPEN_CATALOG}BACKUP DATABASE PLUS ARCHIVELOG;`, [/Finished backup/], { ...NO_RMAN_ERROR, head: 0, tail: 4, shows: [/^$/, /^connected/] }),
  oracle('ch23-eteindre', SAUV, 'lsnrctl stop', [/The command completed successfully/]),
  oracle('ch23-panne', ORA, `rman target / catalog ${CATALOG_LOGIN} script nuit\necho $?`, [/RMAN-04004: error from recovery catalog database: ORA-12541/, /^1$/m]),
  oracle('ch23-rallumer', SAUV, 'lsnrctl start | tail -1', [/The command completed successfully/]),
  rman('ch23-ex-noarchivelog', 'BACKUP DATABASE;', [/RMAN-06149: cannot BACKUP DATABASE in NOARCHIVELOG mode/], {}, SAUV),
  sql('ch23-ex-archivelog', 'SHUTDOWN IMMEDIATE\nSTARTUP MOUNT\nALTER DATABASE ARCHIVELOG;\nALTER DATABASE OPEN;', [/Database mounted\./, /Database altered\.[\s\S]*Database altered\./], NO_ORA_ERROR, SAUV),
  rman('ch23-ex-sauver', 'BACKUP DATABASE PLUS ARCHIVELOG;', [/rcat01\.dbf/, /Finished Control File and SPFILE Autobackup/], { ...NO_RMAN_ERROR, head: 0, tail: 0, shows: [/^$/, /^connected/, /^Starting/, /rcat01/, /^piece handle/, /^Finished/] }, SAUV),
  oracle('ch23-ex-synchro', ORA, `cat > /home/oracle/rman/synchro.sh <<'FIN'\n#!/bin/bash\nexport ORACLE_SID=ORCL\nexport ORACLE_HOME=${ORACLE_CONFIG.HOME}\nexport PATH=$ORACLE_HOME/bin:/usr/bin:/bin\nJOURNAL=/home/oracle/logs/synchro_$(date +%Y%m%d).log\necho 'RESYNC CATALOG;' | rman target / catalog ${CATALOG_LOGIN} log=$JOURNAL > /dev/null\nif [ $? -ne 0 ]; then\n  logger -t sauvegarde "catalogue injoignable, voir $JOURNAL"\nfi\nFIN\nchmod 700 /home/oracle/rman/synchro.sh\n(crontab -l; echo '15 3 * * * /home/oracle/rman/synchro.sh') | crontab -\ncrontab -l`, [/^30 2 \* \* 1-6 .*nuit$/m, /^15 3 \* \* \* \/home\/oracle\/rman\/synchro\.sh$/m]),
  oracle('ch23-ex-preuve', ORA, inCatalog("COLUMN command_id FORMAT a10\nCOLUMN input_type FORMAT a12\nCOLUMN status FORMAT a10\nSELECT command_id, input_type, status, TO_CHAR(end_time, 'DD/MM HH24:MI') AS fin\n  FROM rc_rman_backup_job_details\n WHERE command_id = 'nuit' AND end_time > SYSDATE - 1;\nSELECT resync_type, TO_CHAR(MAX(resync_time), 'DD/MM HH24:MI') AS le FROM rc_resync GROUP BY resync_type;"), [/^nuit\s+DB INCR\s+COMPLETED\s+19\/01 02:3\d$/m, /^FULL\s+19\/01 03:15$/m], { ...NO_ORA_ERROR, advanceMs: 13 * HOUR }),
];

export const PART_FOUR_STEPS: readonly TutorialStep[] = [...CHAPTER_23];

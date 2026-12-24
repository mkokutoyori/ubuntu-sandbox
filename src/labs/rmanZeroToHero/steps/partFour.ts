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

const RECOVERY_AREA = ORACLE_CONFIG.FRA;
const FLASHBACK_LOGS = `${RECOVERY_AREA}/ORCL/flashback`;
const ADOPTIONS_COUNT = 'SELECT COUNT(*) FROM refuge.adoptions;';
const REMOUNT = 'SHUTDOWN IMMEDIATE\nSTARTUP MOUNT';
const AREA_USAGE = 'SELECT file_type, percent_space_used, number_of_files\n  FROM v$recovery_area_usage\n WHERE number_of_files > 0;';
const AREA_TOTAL = 'SELECT space_limit/1048576 AS limite_mo, space_used/1048576 AS utilise_mo,\n       number_of_files AS fichiers\n  FROM v$recovery_file_dest;';

const CHAPTER_24: readonly TutorialStep[] = [
  sql('ch24-avant', `${GIFTS_TOTAL}\n${ADOPTIONS_COUNT}`, [/^\s+3312\s+34280\.5$/m, /^\s+6$/m], NO_ORA_ERROR),
  sql('ch24-petits-dons', 'DELETE FROM refuge.dons WHERE montant <= 5;\nCOMMIT;', [/^3\d\d rows deleted\.$/m], { ...NO_ORA_ERROR, advanceMs: 20 * MINUTE }),
  sql('ch24-as-of', `${GIFTS_TOTAL}\nSELECT COUNT(*), SUM(montant)\n  FROM refuge.dons AS OF TIMESTAMP SYSTIMESTAMP - INTERVAL '15' MINUTE;`, [/^\s+3312\s+34280\.5$/m], { ...NO_ORA_ERROR, advanceMs: 10 * MINUTE }),
  sql('ch24-row-movement', "FLASHBACK TABLE refuge.dons\n  TO TIMESTAMP SYSTIMESTAMP - INTERVAL '15' MINUTE;", [/ORA-08189: cannot flashback the table because row movement is not enabled/]),
  sql('ch24-recopier', `INSERT INTO refuge.dons\n  SELECT * FROM refuge.dons AS OF TIMESTAMP SYSTIMESTAMP - INTERVAL '15' MINUTE\n   WHERE montant <= 5;\nCOMMIT;\n${GIFTS_TOTAL}`, [/^3\d\d rows created\.$/m, /^\s+3312\s+34280\.5$/m], NO_ORA_ERROR),
  sql('ch24-activer-movement', "ALTER TABLE refuge.dons ENABLE ROW MOVEMENT;\nFLASHBACK TABLE refuge.dons\n  TO TIMESTAMP SYSTIMESTAMP - INTERVAL '15' MINUTE;", [/Table altered\./, /ORA-01466: unable to read data - table definition has changed/]),
  sql('ch24-drop', "DROP TABLE refuge.adoptions;\nCOLUMN original_name FORMAT a14\nCOLUMN object_name FORMAT a32\nCOLUMN type FORMAT a6\nSELECT original_name, object_name, type\n  FROM dba_recyclebin WHERE owner = 'REFUGE';", [/Table dropped\./, /^ADOPTIONS\s+BIN\$\S+\s+TABLE$/m], NO_ORA_ERROR),
  sql('ch24-before-drop', `FLASHBACK TABLE refuge.adoptions TO BEFORE DROP;\n${ADOPTIONS_COUNT}`, [/Flashback complete\./, /^\s+6$/m], NO_ORA_ERROR),
  sql('ch24-zone', `SHOW PARAMETER db_recovery_file\n${AREA_TOTAL}`, [/db_recovery_file_dest_size\s+big integer 4G/, /^\s+4096\s/m], NO_ORA_ERROR),
  sql('ch24-point', 'CREATE RESTORE POINT avant_migration GUARANTEE FLASHBACK DATABASE;', [/Restore point created\./], NO_ORA_ERROR),
  sql('ch24-point-vue', 'COLUMN name FORMAT a16\nSELECT name, scn, guarantee_flashback_database AS garanti,\n       storage_size/1048576 AS mo\n  FROM v$restore_point;\nSELECT flashback_on FROM v$database;', [/^AVANT_MIGRATION\s+\d+ YES\s+200$/m, /^AVANT_MENAGE\s+\d+ NO\s+0$/m, /^RESTORE POINT ONLY$/m], NO_ORA_ERROR),
  oracle('ch24-fichier', ORA, `ls -lh ${FLASHBACK_LOGS}`, [/ 201M .*\.flb$/m]),
  sql('ch24-usage', `${AREA_TOTAL}\n${AREA_USAGE}`, [/^\s+4096\s+200\s+1$/m, /^FLASHBACK LOG\s+4\.88\s+1$/m], NO_ORA_ERROR),
  oracle('ch24-migration', ORA, "cat > /home/oracle/migration_v4.sql <<'FIN'\nALTER TABLE refuge.dons ADD (devise VARCHAR2(3) DEFAULT 'EUR');\nUPDATE refuge.dons SET montant = TRUNC(montant);\nCREATE TABLE refuge.recus (recu_id NUMBER PRIMARY KEY, don_id NUMBER);\nDROP TABLE refuge.adoptions PURGE;\nCOMMIT;\nEXIT\nFIN\nsqlplus -s / as sysdba @/home/oracle/migration_v4.sql", [/Table altered\./, /3312 rows updated\./, /Table created\./, /Table dropped\./], { ...NO_ORA_ERROR, advanceMs: 15 * MINUTE }),
  sql('ch24-morel', "INSERT INTO refuge.dons (don_id, donateur, montant, jour)\n  VALUES (9009, 'Garage Morel', 150, DATE '2027-01-19');\nCOMMIT;", [/1 row created\./], { ...NO_ORA_ERROR, advanceMs: 20 * MINUTE }),
  sql('ch24-degats', `${GIFTS_TOTAL}\n${ADOPTIONS_COUNT}`, [/^\s+3313\s+\d+$/m, /ORA-00942/], { advanceMs: 5 * MINUTE }),
  sql('ch24-flashback', `${REMOUNT}\nFLASHBACK DATABASE TO RESTORE POINT avant_migration;`, [/Database mounted\./, /Flashback complete\./], NO_ORA_ERROR),
  sql('ch24-ouvrir', 'ALTER DATABASE OPEN;', [/ORA-01589/]),
  sql('ch24-lecture', `ALTER DATABASE OPEN READ ONLY;\n${GIFTS_TOTAL}\n${ADOPTIONS_COUNT}\nSELECT * FROM refuge.dons WHERE don_id = 9009;`, [/Database altered\./, /^\s+3312\s+34280\.5$/m, /^\s+6$/m, /no rows selected/], NO_ORA_ERROR),
  sql('ch24-present', `${REMOUNT}\nRECOVER DATABASE;\nALTER DATABASE OPEN;\nSELECT * FROM refuge.dons WHERE don_id = 9009;`, [/Media recovery complete\./, /^\s+9009 Garage Morel\s+150 19-JAN-27 EUR$/m], NO_ORA_ERROR),
  sql('ch24-remonter', REMOUNT, [/Database mounted\./], NO_ORA_ERROR),
  rman('ch24-definitif', 'FLASHBACK DATABASE TO RESTORE POINT avant_migration;\nALTER DATABASE OPEN RESETLOGS;', [/starting media recovery\nmedia recovery complete, elapsed time: 00:00:01/, /Finished flashback/], NO_RMAN_ERROR),
  sql('ch24-ressaisir', `INSERT INTO refuge.dons VALUES (9009, 'Garage Morel', 150, DATE '2027-01-19');\nCOMMIT;\n${GIFTS_TOTAL}\n${ADOPTIONS_COUNT}`, [/^\s+3313\s+34430\.5$/m, /^\s+6$/m], NO_ORA_ERROR),
  sql('ch24-supprimer', 'DROP RESTORE POINT avant_migration;\nSELECT flashback_on FROM v$database;', [/Restore point dropped\./, /^NO$/m], NO_ORA_ERROR),
  oracle('ch24-vide', ORA, `ls -lh ${FLASHBACK_LOGS}`, [/^total 0$/m]),
  sql('ch24-on', 'ALTER DATABASE FLASHBACK ON;\nSHOW PARAMETER db_flashback_retention_target\nSELECT flashback_on FROM v$database;', [/Database altered\./, /retention_target\s+integer\s+1440/, /^YES$/m], NO_ORA_ERROR),
  sql('ch24-journal', "SELECT TO_CHAR(oldest_flashback_time, 'DD/MM HH24:MI') AS depuis,\n       retention_target, flashback_size/1048576 AS mo\n  FROM v$flashback_database_log;", [/^\d\d\/01 \d\d:\d\d\s+1440\s+200$/m], { ...NO_ORA_ERROR, advanceMs: 3 * HOUR }),
  sql('ch24-ex-point', 'CREATE RESTORE POINT avant_import;', [/Restore point created\./], NO_ORA_ERROR),
  sql('ch24-ex-accident', "UPDATE refuge.adoptions SET adoptant_id = 1;\nDELETE FROM refuge.soins;\nUPDATE refuge.dons SET donateur = 'ANONYME';\nCOMMIT;", [/6 rows updated\./, /3313 rows updated\./], { ...NO_ORA_ERROR, advanceMs: 30 * MINUTE }),
  sql('ch24-ex-monter', REMOUNT, [/Database mounted\./], NO_ORA_ERROR),
  rman('ch24-ex-trop-loin', "FLASHBACK DATABASE TO TIME 'SYSDATE-3';", [/RMAN-06796: Not enough flashback database log data to do FLASHBACK\./], {}),
  rman('ch24-ex-retour', 'FLASHBACK DATABASE TO RESTORE POINT avant_import;\nALTER DATABASE OPEN RESETLOGS;', [/Finished flashback/, /Statement processed/], NO_RMAN_ERROR),
  sql('ch24-ex-verif', "SELECT COUNT(DISTINCT adoptant_id) AS adoptants FROM refuge.adoptions;\nSELECT COUNT(*) AS anonymes FROM refuge.dons WHERE donateur = 'ANONYME';", [/ADOPTANTS/, /^\s+0$/m], NO_ORA_ERROR),
  rman('ch24-ex-points', 'LIST RESTORE POINT ALL;', [/AVANT_MENAGE$/m, /AVANT_IMPORT$/m], NO_RMAN_ERROR),
  sql('ch24-ex-menage', 'DROP RESTORE POINT avant_menage;\nDROP RESTORE POINT avant_import;\nSELECT COUNT(*) FROM v$restore_point;', [/^\s+0$/m], NO_ORA_ERROR),
  rman('ch24-ex-sauver', 'BACKUP DATABASE PLUS ARCHIVELOG;', [/Finished backup/], { ...NO_RMAN_ERROR, head: 0, tail: 4, shows: [/^connected/] }),
];

const SECOURS = HOSTS.standby.device;
const REMOTE_SECOURS = 'sqlplus -s sys/oracle@essai as sysdba';
const EMPTY_INSTANCE = 'STARTUP NOMOUNT';
const IDENTITY = 'SELECT name, dbid, open_mode FROM v$database;';
const BIG_GIFTS = 'SELECT COUNT(*) FROM refuge.dons WHERE montant > 100;';
const DONORS = 'SELECT don_id, donateur, montant FROM refuge.dons\n WHERE don_id >= 9008 ORDER BY don_id;';
const FAILED_DUPLICATE = [/^connected/, /^RMAN[->]*\s?[D\d]/, /^2>/, /^Starting Duplicate/, /^ORA-/, /^Linux/, /^Additional/, /^sql statement: .*Reset to original/];
const COPY_LOG = '/home/oracle/logs/copie.log';
const MILESTONES = "grep -E '^(Starting|Finished|database|media recovery)'";
const tnsEntry = (alias: string, host: string): string => `${alias} =\n  (DESCRIPTION =\n    (ADDRESS = (PROTOCOL = TCP)(HOST = ${host})(PORT = 1521))\n    (CONNECT_DATA = (SERVICE_NAME = ORCL))\n  )\n`;
const betweenBoth = (script: string, log = ''): string => `rman target sys/oracle@refuge auxiliary sys/oracle@essai${log === '' ? '' : ` log=${log}`} <<'FIN'\n${script}\nFIN`;
const ANONYMISE = "UPDATE refuge.dons SET donateur = 'Donateur ' || don_id;\nUPDATE refuge.adoptants SET nom = 'Adoptant ' || adoptant_id;\nCOMMIT;";
const restartEmpty = (id: string): TutorialStep => sql(id, EMPTY_INSTANCE, [/ORACLE instance started\./], NO_ORA_ERROR, SECOURS);

const CHAPTER_25: readonly TutorialStep[] = [
  root('ch25-horloge', SECOURS, "date -s '+23 days'", [/Jan 19 .*2027$/m]),
  sql('ch25-secours', `${IDENTITY}\nSELECT COUNT(*) FROM dba_users WHERE username = 'REFUGE';`, [/^ORCL\s+1803167441\s+READ WRITE/m, /^\s+0$/m], NO_ORA_ERROR, SECOURS),
  oracle('ch25-tnsnames', ORA, `cat >> $ORACLE_HOME/network/admin/tnsnames.ora <<'FIN'\n${tnsEntry('REFUGE', HOSTS.oracle.hostname)}${tnsEntry('ESSAI', HOSTS.standby.hostname)}FIN\ntnsping refuge | tail -1\ntnsping essai | tail -1`, [/^OK \(\d+ msec\)\n+OK \(\d+ msec\)$/m]),
  sql('ch25-nomount', `ALTER SYSTEM SET db_name = 'ESSAI' SCOPE = SPFILE;\nSHUTDOWN IMMEDIATE\n${EMPTY_INSTANCE}`, [/System altered\./, /ORACLE instance started\./], NO_ORA_ERROR, SECOURS),
  oracle('ch25-connexion', ORA, betweenBoth('EXIT'), [/connected to target database: ORCL \(DBID=1603570525\)/, /connected to auxiliary database: ESSAI \(not mounted\)/], NO_RMAN_ERROR),
  oracle('ch25-conflit', ORA, betweenBoth('DUPLICATE TARGET DATABASE TO essai FROM ACTIVE DATABASE;'), [/RMAN-05501: aborting duplication of target database/, /RMAN-05001: auxiliary file name \S+system01\.dbf conflicts with a file used by the target database/], { head: 0, tail: 0, shows: FAILED_DUPLICATE }),
  restartEmpty('ch25-rallumer'),
  oracle('ch25-u02', ORA, betweenBoth('DUPLICATE TARGET DATABASE TO essai\n  FROM ACTIVE DATABASE NOFILENAMECHECK;'), [/ORA-19504: failed to create file "\/u02\/oradata\/ORCL\/photos01\.dbf"/, /Permission denied/], { head: 0, tail: 0, shows: FAILED_DUPLICATE }),
  root('ch25-mkdir', SECOURS, 'mkdir -p /u02/oradata/ORCL\nchown -R oracle:oinstall /u02\nls -ld /u02/oradata/ORCL', [/^drwxr-xr-x .* oracle oinstall .*\/u02\/oradata\/ORCL$/m]),
  restartEmpty('ch25-rallumer-2'),
  oracle('ch25-active', ORA, `${betweenBoth('DUPLICATE TARGET DATABASE TO essai\n  FROM ACTIVE DATABASE NOFILENAMECHECK;', COPY_LOG)}\necho $?`, [/^0$/m], NO_RMAN_ERROR),
  oracle('ch25-etapes', ORA, `${MILESTONES} ${COPY_LOG}`, [/^database mounted$/m, /^media recovery complete/m, /^database opened$/m, /^Finished Duplicate Db/m], NO_RMAN_ERROR),
  oracle('ch25-programme', ORA, `grep -B2 -A6 'set until scn' ${COPY_LOG}`, [/contents of Memory Script:\n\{\n\s+set until scn/, /recover\n\s+clone database/], NO_RMAN_ERROR),
  sql('ch25-copie', `${IDENTITY}\n${GIFTS_TOTAL}`, [/^ESSAI\s+\d+\s+READ WRITE/m, /^\s+3313\s+34430\.5$/m], NO_ORA_ERROR, SECOURS),
  sql('ch25-anonymiser', `${ANONYMISE}\n${DONORS}`, [/3313 rows updated\./, /Donateur 9009/], NO_ORA_ERROR, SECOURS),
  sql('ch25-original', DONORS, [/9009 Garage Morel/], { ...NO_ORA_ERROR, advanceMs: 50 * MINUTE }),
  root('ch25-montage', SECOURS, 'mkdir /sauvegardes\nmount -t nfs srv-sauv:/srv/sauvegardes /sauvegardes\nls /sauvegardes | wc -l', [/^\d{2,3}$/m], { forbids: [/denied|cannot|No such/] }),
  sql('ch25-bernard', `DELETE FROM refuge.dons WHERE montant > 100;\nCOMMIT;\n${GIFTS_TOTAL}`, [/6 rows deleted\./, /^\s+3307\s+31840$/m], { ...NO_ORA_ERROR, advanceMs: 25 * MINUTE }),
  sql('ch25-heure', "SELECT TO_CHAR(SYSDATE, 'HH24:MI') AS maintenant,\n       TO_CHAR(MAX(next_time), 'HH24:MI') AS dernier_journal\n  FROM v$archived_log;", [/^14:\d\d 14:00$/m], NO_ORA_ERROR),
  sql('ch25-rallumer-3', `SHUTDOWN IMMEDIATE\n${EMPTY_INSTANCE}`, [/ORACLE instance started\./], NO_ORA_ERROR, SECOURS),
  oracle('ch25-sauvegardes', ORA, `${betweenBoth("DUPLICATE TARGET DATABASE TO essai\n  UNTIL TIME 'SYSDATE - 30/1440' NOFILENAMECHECK;", COPY_LOG)}\necho $?\ngrep 'reading from' ${COPY_LOG}\n${MILESTONES} ${COPY_LOG}`, [/^0$/m, /reading from backup piece \/sauvegardes\//, /Finished Duplicate Db/], NO_RMAN_ERROR),
  sql('ch25-sauvegardes-verif', `${IDENTITY}\n${GIFTS_TOTAL}\n${BIG_GIFTS}`, [/^ESSAI\s+\d+\s+READ WRITE/m, /^\s+3313\s+34430\.5$/m, /^\s+6$/m], NO_ORA_ERROR, SECOURS),
  sql('ch25-lien', "CREATE DATABASE LINK copie\n  CONNECT TO system IDENTIFIED BY oracle USING 'essai';\nSELECT don_id, donateur, montant FROM refuge.dons@copie\nMINUS\nSELECT don_id, donateur, montant FROM refuge.dons;", [/Database link created\./, /6 rows selected\./], NO_ORA_ERROR),
  sql('ch25-recopier', `INSERT INTO refuge.dons\n  SELECT * FROM refuge.dons@copie\n  MINUS\n  SELECT * FROM refuge.dons;\nCOMMIT;\n${GIFTS_TOTAL}\nDROP DATABASE LINK copie;`, [/6 rows created\./, /^\s+3313\s+34430\.5$/m, /Database link dropped\./], { ...NO_ORA_ERROR, advanceMs: 15 * MINUTE }),
  oracle('ch25-ex-script', ORA, `cat > /home/oracle/rman/copie_essai.sh <<'SCRIPT'\n#!/bin/bash\nexport ORACLE_SID=ORCL\nexport ORACLE_HOME=${ORACLE_CONFIG.HOME}\nexport PATH=$ORACLE_HOME/bin:/usr/bin:/bin\nJOURNAL=/home/oracle/logs/copie_$(date +%Y%m%d).log\n\n${REMOTE_SECOURS} > /dev/null <<'FIN'\nSHUTDOWN IMMEDIATE\nSTARTUP NOMOUNT\nFIN\n\nrman target sys/oracle@refuge auxiliary sys/oracle@essai log=$JOURNAL > /dev/null <<'FIN'\nBACKUP ARCHIVELOG ALL;\nDUPLICATE TARGET DATABASE TO essai\n  UNTIL TIME 'SYSDATE - 10/1440' NOFILENAMECHECK;\nFIN\nif [ $? -ne 0 ]; then\n  echo "Copie ratee, voir $JOURNAL"\n  exit 1\nfi\n\n${REMOTE_SECOURS} > /dev/null <<'FIN'\n${ANONYMISE}\nFIN\necho "Copie prete"\nSCRIPT\nchmod 700 /home/oracle/rman/copie_essai.sh\nls -l /home/oracle/rman/copie_essai.sh`, [/^-rwx------ .*copie_essai\.sh$/m]),
  oracle('ch25-ex-lancer', ORA, '/home/oracle/rman/copie_essai.sh\necho $?\ntail -3 /home/oracle/logs/copie_*.log', [/^Copie prete$/m, /^0$/m]),
  sql('ch25-ex-verif', `${IDENTITY}\n${GIFTS_TOTAL}\n${DONORS}`, [/^\s+3313\s+34430\.5$/m, /Donateur 9009/], { forbids: [/ORA-\d{5}/, /Garage Morel/] }, SECOURS),
  sql('ch25-ex-eteindre', 'SHUTDOWN IMMEDIATE', [/ORACLE instance shut down\./], NO_ORA_ERROR, SECOURS),
];

const APPLY = 'ALTER DATABASE RECOVER MANAGED STANDBY DATABASE\n  DISCONNECT FROM SESSION;';
const STOP_APPLY = 'ALTER DATABASE RECOVER MANAGED STANDBY DATABASE CANCEL;';
const ROLE = 'SELECT name, dbid, database_role, open_mode FROM v$database;';
const NEXT_LOG = 'ALTER SYSTEM SWITCH LOGFILE;';
const DESTINATION = 'SELECT status, database_mode, archived_seq# AS envoye,\n       applied_seq# AS applique, gap_status\n  FROM v$archive_dest_status WHERE dest_id = 2;';
const LATEST_LOGS = 'SELECT sequence#, dest_id, creator, applied\n  FROM v$archived_log\n WHERE completion_time > SYSDATE - 10/1440\n ORDER BY sequence#, dest_id;';
const STANDBY_LOG = '/home/oracle/logs/secours.log';
const shipTo = (alias: string, uniqueName: string): string => `ALTER SYSTEM SET log_archive_dest_2 =\n  'SERVICE=${alias} ASYNC VALID_FOR=(ONLINE_LOGFILES,PRIMARY_ROLE) DB_UNIQUE_NAME=${uniqueName}';`;
const gift = (id: number, donor: string, amount: number): string => `INSERT INTO refuge.dons VALUES (${id}, '${donor}', ${amount}, DATE '2027-01-19');\nCOMMIT;`;
const addEntries = (entries: string): string => `cat >> $ORACLE_HOME/network/admin/tnsnames.ora <<'FIN'\n${entries}FIN\ntnsping refuge | tail -1\ntnsping secours | tail -1`;
const BOTH_ANSWER = [/^OK \(\d+ msec\)\n+OK \(\d+ msec\)$/m];
const IN_SYNC = /^VALID\s+MOUNTED-STANDBY\s+(\d+)\s+\1 NO GAP/m;

const CHAPTER_26: readonly TutorialStep[] = [
  sql('ch26-force', 'ALTER DATABASE FORCE LOGGING;\nSELECT log_mode, force_logging FROM v$database;', [/^ARCHIVELOG\s+YES/m], NO_ORA_ERROR),
  oracle('ch26-adresses-ora', ORA, addEntries(tnsEntry('SECOURS', HOSTS.standby.hostname)), BOTH_ANSWER),
  oracle('ch26-adresses-secours', SECOURS, addEntries(tnsEntry('REFUGE', HOSTS.oracle.hostname) + tnsEntry('SECOURS', HOSTS.standby.hostname)), BOTH_ANSWER),
  sql('ch26-nomount', `${EMPTY_INSTANCE}\nALTER SYSTEM SET db_name = 'ORCL' SCOPE = SPFILE;\nALTER SYSTEM SET db_unique_name = 'SECOURS' SCOPE = SPFILE;\nALTER SYSTEM SET log_archive_config = 'DG_CONFIG=(ORCL,SECOURS)' SCOPE = SPFILE;\nSHUTDOWN IMMEDIATE\n${EMPTY_INSTANCE}`, [/System altered\.[\s\S]*System altered\.[\s\S]*System altered\./, /ORACLE instance started\.[\s\S]*ORACLE instance started\./], {}, SECOURS),
  oracle('ch26-duplicate', ORA, `rman target sys/oracle@refuge auxiliary sys/oracle@secours log=${STANDBY_LOG} <<'FIN'\nDUPLICATE TARGET DATABASE FOR STANDBY\n  FROM ACTIVE DATABASE DORECOVER NOFILENAMECHECK;\nFIN\necho $?\n${MILESTONES} ${STANDBY_LOG}`, [/^0$/m, /^media recovery complete/m, /^Finished Duplicate Db/m], NO_RMAN_ERROR),
  oracle('ch26-differences', ORA, `grep -i standby ${STANDBY_LOG}`, [/standby controlfile;/, /mount standby database/], NO_RMAN_ERROR),
  sql('ch26-role-ora', ROLE, [/^ORCL\s+1603570525 PRIMARY\s+READ WRITE$/m], NO_ORA_ERROR),
  sql('ch26-role-secours', ROLE, [/^ORCL\s+1603570525 PHYSICAL STANDBY MOUNTED$/m], NO_ORA_ERROR, SECOURS),
  sql('ch26-transport', `ALTER SYSTEM SET log_archive_config = 'DG_CONFIG=(ORCL,SECOURS)';\n${shipTo('secours', 'SECOURS')}\n${NEXT_LOG}`, [/System altered\.[\s\S]*System altered\.[\s\S]*System altered\./], NO_ORA_ERROR),
  sql('ch26-etat', DESTINATION, [/^VALID\s+MOUNTED-STANDBY\s+\d+\s+0 NO GAP$/m], NO_ORA_ERROR),
  sql('ch26-recu', 'SELECT sequence#, registrar, applied FROM v$archived_log\n ORDER BY recid;', [/^\s+\d+ RFS\s+NO$/m], NO_ORA_ERROR, SECOURS),
  sql('ch26-appliquer', `${APPLY}\nSELECT process, status, sequence# FROM v$managed_standby;`, [/Database altered\./, /^MRP0\s+WAIT_FOR_LOG\s+\d+$/m], NO_ORA_ERROR, SECOURS),
  sql('ch26-don', `${gift(9010, 'Pharmacie du Port', 80)}\n${NEXT_LOG}\n${DESTINATION}`, [/1 row created\./, IN_SYNC], { ...NO_ORA_ERROR, advanceMs: MINUTE }),
  sql('ch26-applique', LATEST_LOGS, [/^\s+\d+\s+2 LGWR\s+YES$/m, /^\s+\d+\s+1 ARCH\s+NO$/m], NO_ORA_ERROR),
  sql('ch26-retard', 'COLUMN name FORMAT a24\nCOLUMN value FORMAT a14\nSELECT name, value FROM v$dataguard_stats;', [/^transport lag\s+\+00 00:00:00$/m, /^apply lag\s+\+00 00:00:00$/m], NO_ORA_ERROR, SECOURS),
  sql('ch26-ouvrir', 'ALTER DATABASE OPEN READ ONLY;', [/ORA-10456: cannot open standby database/], {}, SECOURS),
  sql('ch26-lecture', `${STOP_APPLY}\nALTER DATABASE OPEN READ ONLY;\nSELECT * FROM refuge.dons WHERE don_id = 9010;\nDELETE FROM refuge.dons;`, [/^\s+9010 Pharmacie du Port\s+80/m, /ORA-16000: database or pluggable database open for read-only access/], {}, SECOURS),
  sql('ch26-lire-et-suivre', `${APPLY}\n${ROLE}`, [/PHYSICAL STANDBY READ ONLY WITH APPLY$/m], NO_ORA_ERROR, SECOURS),
  sql('ch26-refermer', `${STOP_APPLY}\n${REMOUNT}\n${APPLY}`, [/Database mounted\.\n+Database altered\./], NO_ORA_ERROR, SECOURS),
  sql('ch26-bernard', `DELETE FROM refuge.adoptions;\nCOMMIT;\n${NEXT_LOG}`, [/6 rows deleted\./], { ...NO_ORA_ERROR, advanceMs: 10 * MINUTE }),
  sql('ch26-bernard-secours', `${STOP_APPLY}\nALTER DATABASE OPEN READ ONLY;\n${ADOPTIONS_COUNT}`, [/^\s+0$/m], NO_ORA_ERROR, SECOURS),
  sql('ch26-reparer', `INSERT INTO refuge.adoptions\n  SELECT * FROM refuge.adoptions AS OF TIMESTAMP SYSTIMESTAMP - INTERVAL '15' MINUTE;\nCOMMIT;\n${ADOPTIONS_COUNT}`, [/6 rows created\./, /^\s+6$/m], NO_ORA_ERROR),
  sql('ch26-coupure', 'SHUTDOWN IMMEDIATE', [/ORACLE instance shut down\./], NO_ORA_ERROR, SECOURS),
  sql('ch26-pendant', `${NEXT_LOG}\n${gift(9011, 'Librairie Ecume', 45)}\n${NEXT_LOG}\n${DESTINATION}\nSELECT error FROM v$archive_dest_status WHERE dest_id = 2;`, [/^ERROR\s+MOUNTED-STANDBY\s+\d+\s+\d+ RESOLVABLE GAP$/m, /^ORA-01034: ORACLE not available$/m]),
  sql('ch26-retour', `STARTUP MOUNT\n${APPLY}`, [/Database mounted\.\n+Database altered\./], NO_ORA_ERROR, SECOURS),
  sql('ch26-rattrapage', `ALTER SYSTEM SET log_archive_dest_state_2 = ENABLE;\n${DESTINATION}`, [IN_SYNC], NO_ORA_ERROR),
  sql('ch26-rattrapes', LATEST_LOGS, [/^\s+\d+\s+2 ARCH\s+YES$/m], NO_ORA_ERROR),
  sql('ch26-messages', 'SELECT * FROM v$archive_gap;\nCOLUMN message FORMAT a75\nSELECT message FROM v$dataguard_status;', [/no rows selected/, /^Media Recovery Log \/u01/m, /^Media Recovery Waiting for T-1\.S-\d+$/m], NO_ORA_ERROR, SECOURS),
  rman('ch26-politique', 'CONFIGURE ARCHIVELOG DELETION POLICY\n  TO APPLIED ON ALL STANDBY BACKED UP 1 TIMES TO DISK;', [/APPLIED ON ALL STANDBY BACKED UP 1 TIMES TO DISK;/], NO_RMAN_ERROR),
  sql('ch26-suspendre', STOP_APPLY, [/Database altered\./], NO_ORA_ERROR, SECOURS),
  rman('ch26-garde', 'BACKUP ARCHIVELOG ALL;\nDELETE NOPROMPT ARCHIVELOG ALL;', [/RMAN-08120: warning: archived log not deleted, not yet applied by standby/, /Deleted \d+ objects/], { forbids: [/ORA-\d{5}/], head: 0, tail: 0, shows: [/^connected/, /^Finished backup/, /^RMAN-08/, /^Deleted/] }),
  sql('ch26-reprendre', APPLY, [/Database altered\./], NO_ORA_ERROR, SECOURS),
  rman('ch26-sauver', "LIST DB_UNIQUE_NAME ALL;\nBACKUP DATABASE TAG 'DEPUIS_SECOURS';", [/PHYSICAL STANDBY SECOURS/, /Finished backup/], { ...NO_RMAN_ERROR, head: 0, tail: 0, shows: [/^$/, /^connected/, /^DB Key/, /^-------/, /STANDBY/, /^Starting/, /^input datafile/, /^piece handle/, /^Finished/] }, SECOURS),
  sql('ch26-verifier', 'SELECT switchover_status FROM v$database;\nALTER DATABASE SWITCHOVER TO secours VERIFY;', [/^TO STANDBY$/m, /ORA-16475: succeeded with warnings, check alert log for more details/]),
  oracle('ch26-alerte', ORA, 'tail -2 $ORACLE_BASE/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log', [/SWITCHOVER VERIFY WARNING: no standby redo logfiles configured/]),
  sql('ch26-basculer', `ALTER DATABASE SWITCHOVER TO secours;\n${ROLE}`, [/Database altered\./, /ORA-01034: ORACLE not available/]),
  sql('ch26-nouvelle-primaire', `${ROLE}\nALTER DATABASE OPEN;\n${GIFTS_TOTAL}`, [/PRIMARY\s+MOUNTED$/m, /Database altered\./, /^\s+3315\s+34555\.5$/m], NO_ORA_ERROR, SECOURS),
  sql('ch26-ancienne-primaire', `STARTUP MOUNT\n${APPLY}\n${ROLE}`, [/PHYSICAL STANDBY MOUNTED$/m], NO_ORA_ERROR),
  sql('ch26-sens-inverse', `${shipTo('refuge', 'ORCL')}\n${gift(9012, 'Cafe des Halles', 25)}\n${NEXT_LOG}\n${DESTINATION}`, [IN_SYNC], { ...NO_ORA_ERROR, advanceMs: 5 * MINUTE }, SECOURS),
  sql('ch26-revenir', 'ALTER DATABASE SWITCHOVER TO orcl;', [/Database altered\./], NO_ORA_ERROR, SECOURS),
  sql('ch26-revenue', `ALTER DATABASE OPEN;\n${ROLE}\n${GIFTS_TOTAL}`, [/PRIMARY\s+READ WRITE$/m, /^\s+3316\s+34580\.5$/m], NO_ORA_ERROR),
  sql('ch26-remettre', `STARTUP MOUNT\n${APPLY}`, [/Database mounted\.\n+Database altered\./], NO_ORA_ERROR, SECOURS),
  sql('ch26-ex-don', `${NEXT_LOG}\n${gift(9013, 'Club de voile', 70)}`, [/1 row created\./], NO_ORA_ERROR),
  sql('ch26-ex-panne', 'SHUTDOWN ABORT', [/ORACLE instance shut down\./]),
  sql('ch26-ex-failover', `ALTER DATABASE FAILOVER TO secours;\nALTER DATABASE OPEN;\n${ROLE}\n${GIFTS_TOTAL}`, [/PRIMARY\s+READ WRITE$/m, /^\s+3316\s+34580\.5$/m], NO_ORA_ERROR, SECOURS),
  sql('ch26-ex-incarnation', 'SELECT standby_became_primary_scn FROM v$database;\nSELECT incarnation#, resetlogs_change#, status\n  FROM v$database_incarnation ORDER BY incarnation# DESC FETCH FIRST 2 ROWS ONLY;', [/STANDBY_BECAME_PRIMARY_SCN/, /CURRENT$/m], NO_ORA_ERROR, SECOURS),
  sql('ch26-ex-deux', `STARTUP MOUNT\n${ROLE}`, [/PRIMARY\s+MOUNTED$/m], NO_ORA_ERROR),
  oracle('ch26-ex-reintegrer', ORA, `SCN=$(sqlplus -s sys/oracle@secours as sysdba <<'FIN'\nSET HEADING OFF PAGESIZE 0\nSELECT standby_became_primary_scn FROM v$database;\nFIN\n)\necho "retour au SCN $SCN"\nsqlplus -s / as sysdba <<FIN\nFLASHBACK DATABASE TO SCN $SCN;\nALTER DATABASE CONVERT TO PHYSICAL STANDBY;\nSHUTDOWN IMMEDIATE\nSTARTUP MOUNT\n${APPLY}\nFIN`, [/retour au SCN\s+\d+/, /Flashback complete\./, /Database mounted\.\n+Database altered\./]),
  sql('ch26-ex-suivre', `ALTER SYSTEM SET log_archive_dest_state_2 = ENABLE;\n${gift(9013, 'Club de voile', 70)}\n${NEXT_LOG}\n${DESTINATION}`, [/1 row created\./, IN_SYNC], { ...NO_ORA_ERROR, advanceMs: 5 * MINUTE }, SECOURS),
  sql('ch26-ex-retour', 'ALTER DATABASE SWITCHOVER TO orcl;', [/Database altered\./], NO_ORA_ERROR, SECOURS),
  sql('ch26-ex-maison', `ALTER DATABASE OPEN;\n${ROLE}\n${GIFTS_TOTAL}`, [/PRIMARY\s+READ WRITE$/m, /^\s+3317\s+34650\.5$/m], NO_ORA_ERROR),
  sql('ch26-ex-secours', `STARTUP MOUNT\nALTER DATABASE FLASHBACK ON;\n${APPLY}`, [/Database altered\.\n+Database altered\./], NO_ORA_ERROR, SECOURS),
  rman('ch26-ex-sauver', 'BACKUP DATABASE PLUS ARCHIVELOG;', [/Finished backup/], { ...NO_RMAN_ERROR, head: 0, tail: 4, shows: [/^connected/] }),
];

const CRON_LOGS = '0 8-19 * * * /home/oracle/rman/sauvegarde.sh journaux';
const RESYNC = 'ALTER SYSTEM SET log_archive_dest_state_2 = ENABLE;';

const CHAPTER_27: readonly TutorialStep[] = [
  oracle('ch27-a-coulisses', ORA, "crontab -l | grep -v journaux | crontab -\nrman target / <<'FIN' > /dev/null\nCONFIGURE CONTROLFILE AUTOBACKUP OFF;\nFIN\necho 'Et voila, bien range !'", [/bien range/]),
  sql('ch27-a-roles', 'SELECT database_role, open_mode, log_mode, flashback_on\n  FROM v$database;', [/^PRIMARY\s+READ WRITE\s+ARCHIVELOG\s+YES$/m], NO_ORA_ERROR),
  sql('ch27-a-travaux', "SELECT TO_CHAR(end_time, 'DD/MM HH24:MI') AS fin, input_type, status\n  FROM v$rman_backup_job_details\n WHERE end_time > SYSDATE - 4/24\n ORDER BY end_time;", [/DB FULL\s+COMPLETED/], { forbids: [/FAILED/] }),
  sql('ch27-a-fichiers', 'SELECT file#, error FROM v$recover_file;\nSELECT file#, block# FROM v$database_block_corruption;', [/no rows selected\n+no rows selected/], NO_ORA_ERROR),
  rman('ch27-a-valider', 'RESTORE DATABASE VALIDATE;', [/Finished restore/], { ...NO_RMAN_ERROR, head: 0, tail: 0, shows: [/^RMAN> RESTORE/, /piece handle=/, /^Finished restore/] }),
  rman('ch27-a-reglages', 'SHOW ALL;', [/CONFIGURE CONTROLFILE AUTOBACKUP OFF;/], NO_RMAN_ERROR),
  oracle('ch27-a-cron', ORA, 'crontab -l', [/sauvegarde\.sh nuit/, /synchro\.sh/], { forbids: [/journaux/] }),
  sql('ch27-a-secours', DESTINATION, [/^ERROR\s+UNKNOWN\s+0\s+0 RESOLVABLE GAP$/m], NO_ORA_ERROR),
  rman('ch27-a-corriger-rman', 'CONFIGURE CONTROLFILE AUTOBACKUP ON;', [/CONFIGURE CONTROLFILE AUTOBACKUP ON;/], NO_RMAN_ERROR),
  oracle('ch27-a-corriger-cron', ORA, `(crontab -l; echo '${CRON_LOGS}') | crontab -\ncrontab -l`, [/sauvegarde\.sh journaux/]),
  sql('ch27-a-corriger-secours', `${RESYNC}\n${DESTINATION}`, [IN_SYNC], NO_ORA_ERROR),
  sql('ch27-b-don', gift(9014, 'Fromagerie du Marche', 35), [/1 row created\./], { ...NO_ORA_ERROR, advanceMs: HOUR }),
  sql('ch27-b-panne', `DROP TABLE refuge.adoptions PURGE;\n${NEXT_LOG}`, [/Table dropped\./], { ...NO_ORA_ERROR, advanceMs: 20 * MINUTE }),
  sql('ch27-b-vie', gift(9015, 'Atelier du Pont', 60), [/1 row created\./], NO_ORA_ERROR),
  sql('ch27-b-constat', `${ADOPTIONS_COUNT}\nFLASHBACK TABLE refuge.adoptions TO BEFORE DROP;\n${GIFTS_TOTAL}`, [/ORA-00942/, /ORA-38305: object not in RECYCLE BIN/, /^\s+3319\s+34745\.5$/m]),
  sql('ch27-b-reculer', `${STOP_APPLY}\nFLASHBACK DATABASE TO TIMESTAMP SYSDATE - 30/1440;\nALTER DATABASE OPEN READ ONLY;\n${ADOPTIONS_COUNT}`, [/Flashback complete\./, /^\s+6$/m], NO_ORA_ERROR, SECOURS),
  sql('ch27-b-rapporter', `CREATE DATABASE LINK passe CONNECT TO system IDENTIFIED BY oracle\n  USING 'secours';\nCREATE TABLE refuge.adoptions AS\n  SELECT * FROM refuge.adoptions@passe;\nALTER TABLE refuge.adoptions ADD PRIMARY KEY (adoption_id);\nALTER TABLE refuge.adoptions ADD FOREIGN KEY (animal_id) REFERENCES refuge.animaux;\nALTER TABLE refuge.adoptions ADD FOREIGN KEY (adoptant_id) REFERENCES refuge.adoptants;\nDROP DATABASE LINK passe;\n${ADOPTIONS_COUNT}\n${GIFTS_TOTAL}`, [/Table created\./, /^\s+6$/m, /^\s+3319\s+34745\.5$/m], NO_ORA_ERROR),
  sql('ch27-b-avancer', `${REMOUNT}\n${APPLY}`, [/Database mounted\.\n+Database altered\./], NO_ORA_ERROR, SECOURS),
  sql('ch27-b-verifier', `${NEXT_LOG}\n${RESYNC}\n${DESTINATION}`, [IN_SYNC], { ...NO_ORA_ERROR, advanceMs: 10 * MINUTE }),
  sql('ch27-c-ines', STOP_APPLY, [/Database altered\./], NO_ORA_ERROR, SECOURS),
  sql('ch27-c-dons', `${gift(9016, 'Ecole Jules Verne', 150)}\n${NEXT_LOG}\n${gift(9017, 'Chorale du Lavoir', 40)}\n${NEXT_LOG}`, [/1 row created\.[\s\S]*1 row created\./], { ...NO_ORA_ERROR, advanceMs: 30 * MINUTE }),
  root('ch27-c-panne', 'SRV-ORA', 'pkill -9 -f ora_pmon_ORCL\nrm -rf /u01/app/oracle/oradata/ORCL /u02/oradata/ORCL\nls /u01/app/oracle/oradata | wc -l', [/^0$/m]),
  sql('ch27-c-constat', 'SELECT status FROM v$instance;\nSTARTUP', [/ORA-01034/, /ORA-00205/]),
  sql('ch27-c-retard', `${ROLE}\nCOLUMN name FORMAT a24\nCOLUMN value FORMAT a14\nSELECT name, value FROM v$dataguard_stats WHERE name LIKE '%lag';\nSELECT * FROM v$archive_gap;`, [/^transport lag\s+\+00 00:00:00$/m, /^apply lag\s+\+00 00:3\d:\d\d$/m, /no rows selected/], NO_ORA_ERROR, SECOURS),
  sql('ch27-c-prendre', `ALTER DATABASE FAILOVER TO secours;\nALTER DATABASE OPEN;\n${ROLE}\n${GIFTS_TOTAL}\n${ADOPTIONS_COUNT}`, [/PRIMARY\s+READ WRITE$/m, /^\s+3321\s+34935\.5$/m, /^\s+6$/m], NO_ORA_ERROR, SECOURS),
  rman('ch27-c-sauver', 'BACKUP DATABASE PLUS ARCHIVELOG;', [/Finished backup/, /Control File and SPFILE Autobackup/], { ...NO_RMAN_ERROR, head: 0, tail: 4, shows: [/^connected/] }, SECOURS),
];

const ANNEXES: readonly TutorialStep[] = [
  sql('annexe-spparameter', "ALTER SYSTEM SET processes = 400 SCOPE = SPFILE;\nCOLUMN en_memoire FORMAT a12\nCOLUMN au_demarrage FORMAT a12\nSELECT p.name, p.value AS en_memoire, s.value AS au_demarrage\n  FROM v$parameter p JOIN v$spparameter s ON s.name = p.name\n WHERE p.name = 'processes';", [/^processes$|^processes\s/m, /\s400$/m], NO_ORA_ERROR, SECOURS),
];

export const PART_FOUR_STEPS: readonly TutorialStep[] = [...CHAPTER_23, ...CHAPTER_24, ...CHAPTER_25, ...CHAPTER_26, ...CHAPTER_27, ...ANNEXES];

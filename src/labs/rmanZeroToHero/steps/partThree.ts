import type { TutorialStep } from '@/labs/tutorial/engine';
import { oracleStepBuilders } from '@/labs/tutorial/oracleSteps';
import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';
import { HOSTS } from '../plan';

const ORA = HOSTS.oracle.device;
const { root, oracle, sql, rman } = oracleStepBuilders(ORA);

const NO_RMAN_ERROR = { forbids: [/RMAN-\d{5}/] };
const NO_ORA_ERROR = { forbids: [/ORA-\d{5}/] };

const DATAFILE_STATES = "SELECT file#, recover, checkpoint_change#\n  FROM v$datafile_header\n ORDER BY file#;";

const ORADATA = ORACLE_CONFIG.ORADATA;
const NEW_DISK = '/u02/oradata/ORCL';
const LOST_FILES = 'SELECT file#, online_status, error FROM v$recover_file;';
const GUILTY_GIFT = "INSERT INTO refuge.dons VALUES (9001, 'Bernard', 50, DATE '2027-01-18');";

export const PART_THREE_STEPS: readonly TutorialStep[] = [
  sql('ch16-avant', "SELECT animal_id, nom, statut\n  FROM refuge.animaux\n WHERE statut <> 'ADOPTE'\n ORDER BY animal_id;\nSELECT COUNT(*), SUM(montant) FROM refuge.dons;", [/^\s+4 Filou\s+PRESENT$/m, /^\s+5 Coco\s+PRESENT$/m, /^\s+3305\s+33400\.5$/m]),
  sql('ch16-checkpoint', 'ALTER SYSTEM CHECKPOINT;', [/^System altered\.$/m]),
  sql('ch16-coupure', "UPDATE refuge.animaux SET statut = 'ADOPTE' WHERE nom = 'Filou';\nCOMMIT;\nDELETE FROM refuge.dons;\nSHUTDOWN ABORT", [/^1 row updated\.$/m, /^Commit complete\.$/m, /^3305 rows deleted\.$/m, /^ORACLE instance shut down\.$/m], { forbids: [/Database closed/] }),
  sql('ch16-monter', 'STARTUP MOUNT', [/^Database mounted\.$/m], { forbids: [/Database opened/, /ORA-\d{5}/] }),
  sql('ch16-entetes', "SELECT file#, fuzzy, checkpoint_change#\n  FROM v$datafile_header\n ORDER BY file#;\nSELECT file#, checkpoint_change#, last_change#\n  FROM v$datafile\n ORDER BY file#;", [/^\s+5 YES\s+(\d+)$/m, /^\s+5\s+\d+$/m, /^\s+6 NO\s+\d+$/m]),
  sql('ch16-ouvrir', 'ALTER DATABASE OPEN;', [/^Database altered\.$/m], NO_ORA_ERROR),
  sql('ch16-apres', "SELECT nom, statut FROM refuge.animaux WHERE nom = 'Filou';\nSELECT COUNT(*), SUM(montant) FROM refuge.dons;", [/^Filou\s+ADOPTE$/m, /^\s+3305\s+33400\.5$/m]),
  oracle('ch16-alerte', ORA, `cd ${ORACLE_CONFIG.DIAG_TRACE}\ngrep -A 13 'Beginning crash recovery' alert_${ORACLE_CONFIG.SID}.log\ncd`, [/Beginning crash recovery of 1 threads$/m, /^Recovery of Online Redo Log: Thread 1 Group \d Seq \d+ Reading mem 0$|Recovery of Online Redo Log: Thread 1/m, /Completed crash recovery at$/m]),
  sql('ch16-journee', "ALTER SYSTEM SWITCH LOGFILE;\nUPDATE refuge.animaux SET statut = 'ADOPTE' WHERE nom = 'Coco';\nCOMMIT;\nALTER SYSTEM SWITCH LOGFILE;\nALTER SYSTEM SWITCH LOGFILE;\nALTER SYSTEM SWITCH LOGFILE;", [/^1 row updated\.$/m, /^Commit complete\.$/m], NO_ORA_ERROR),
  sql('ch16-arret-propre', 'SHUTDOWN IMMEDIATE\nSTARTUP MOUNT', [/^Database closed\.$/m, /^Database mounted\.$/m], NO_ORA_ERROR),
  rman('ch16-restore', 'RESTORE DATAFILE 5;', [/^channel ORA_DISK_1: restoring datafile 00005 to \S+refuge01\.dbf$/m, /^Finished restore at /m], NO_RMAN_ERROR),
  sql('ch16-entetes-restaure', DATAFILE_STATES, [/^\s+5 YES\s+\d+$/m, /^\s+4 NO\s+\d+$/m]),
  sql('ch16-recover-file', 'SELECT file#, online_status, change#, time FROM v$recover_file;', [/^\s+5 ONLINE\s+\d+ 18-JAN-27$/m]),
  sql('ch16-recovery-log', "COLUMN archive_name FORMAT a50\nSELECT sequence#, time, archive_name FROM v$recovery_log;", [/^\s+32 18-JAN-27 \S+1_32_\d+\.dbf$/m, /^\s+34 18-JAN-27 \S+1_34_\d+\.dbf$/m], { forbids: [/1_35_/] }),
  sql('ch16-groupes', 'SELECT group#, sequence#, status, first_change#\n  FROM v$log\n ORDER BY sequence#;', [/^\s+\d\s+35 INACTIVE\s+\d+$/m, /^\s+\d\s+37 CURRENT\s+\d+$/m]),
  sql('ch16-ouvrir-refus', 'ALTER DATABASE OPEN;', [/^ORA-01113: file 5 needs media recovery$/m, /^ORA-01110: data file 5: '\S+refuge01\.dbf'$/m]),
  rman('ch16-recover', 'RECOVER DATAFILE 5;', [/^archived log for thread 1 with sequence 33 is already on disk as file /m, /^archived log thread=1 sequence=32$/m, /^archived log file name=\S+ thread=1 sequence=34$/m, /^media recovery complete, elapsed time: /m], { forbids: [/RMAN-\d{5}/, /^archived log file name=\S+ thread=1 sequence=35$/m] }),
  sql('ch16-ouvrir-ok', "ALTER DATABASE OPEN;\nSELECT animal_id, nom, statut\n  FROM refuge.animaux\n WHERE statut <> 'ADOPTE'\n ORDER BY animal_id;", [/^Database altered\.$/m, /^\s+7 Bella\s+PRESENT$/m], { forbids: [/Coco/, /ORA-\d{5}/] }),
  sql('ch16-progress', "COLUMN type FORMAT a14\nCOLUMN item FORMAT a11\nSELECT TO_CHAR(start_time, 'DD/MM HH24:MI') debut, type, item, sofar, total\n  FROM v$recovery_progress;", [/^18\/01 \d\d:\d\d Media Recovery Recovery ID\s+0\s+0$/m]),
  sql('ch16-ex-offline', 'ALTER DATABASE DATAFILE 4 OFFLINE;\nSELECT file#, status FROM v$datafile ORDER BY file#;\nSELECT file#, online_status, change# FROM v$recover_file;', [/^\s+4 RECOVER$/m, /^\s+4 OFFLINE\s+\d+$/m]),
  sql('ch16-ex-online', 'ALTER DATABASE DATAFILE 4 ONLINE;', [/^ORA-01113: file 4 needs media recovery$/m]),
  sql('ch16-ex-recover', 'RECOVER DATAFILE 4;\nALTER DATABASE DATAFILE 4 ONLINE;\nSELECT file#, status FROM v$datafile WHERE file# = 4;', [/^Media recovery complete\.$/m, /^\s+4 ONLINE$/m], NO_ORA_ERROR),
  oracle('ch17-accident', ORA, `cd ${ORADATA}\nls -l *.dbf\nrm refuge01.dbf\ncd`, [/ refuge01\.dbf$/m, / system01\.dbf$/m]),
  sql('ch17-insert-refuse', GUILTY_GIFT, [/^ORA-01116: error in opening database file 5$/m, /^ORA-01110: data file 5: '\S+refuge01\.dbf'$/m, /^ORA-27041: unable to open file$/m]),
  sql('ch17-constat', LOST_FILES, [/^\s+5 ONLINE\s+FILE NOT FOUND$/m]),
  rman('ch17-restore-refuse', 'RESTORE DATAFILE 5;', [/^ORA-19573: cannot obtain exclusive enqueue for datafile 5$/m]),
  sql('ch17-offline', 'ALTER DATABASE DATAFILE 5 OFFLINE;\nSELECT COUNT(*) FROM refuge.animaux;\nSELECT COUNT(*) FROM refuge.dons_2025;', [/^Database altered\.$/m, /^ORA-00376: file 5 cannot be read at this time$/m, /^\s+3$/m]),
  rman('ch17-reparer', 'RESTORE DATAFILE 5;\nRECOVER DATAFILE 5;\nALTER DATABASE DATAFILE 5 ONLINE;', [/restoring datafile 00005 to \S+refuge01\.dbf$/m, /^media recovery complete/m, /^Statement processed$/m], NO_RMAN_ERROR),
  sql('ch17-verifier', `${GUILTY_GIFT}\nCOMMIT;\nSELECT COUNT(*), SUM(montant) FROM refuge.dons;`, [/^1 row created\.$/m, /^\s+3306\s+33450\.5$/m], NO_ORA_ERROR),
  oracle('ch17-accident-2', ORA, `rm ${ORADATA}/refuge01.dbf\nls ${ORADATA}/refuge01.dbf`, [/cannot access '\S+refuge01\.dbf': No such file or directory$/m]),
  rman('ch17-tablespace', 'RUN {\n  ALTER TABLESPACE refuge_data OFFLINE IMMEDIATE;\n  RESTORE TABLESPACE refuge_data;\n  RECOVER TABLESPACE refuge_data;\n  ALTER TABLESPACE refuge_data ONLINE;\n}', [/restoring datafile 00005 to /m, /^media recovery complete/m], NO_RMAN_ERROR),
  oracle('ch17-system-accident', ORA, `rm ${ORADATA}/system01.dbf\nls ${ORADATA}/system01.dbf`, [/cannot access '\S+system01\.dbf': No such file or directory$/m]),
  sql('ch17-system-offline', 'ALTER DATABASE DATAFILE 1 OFFLINE;', [/^ORA-01541: system tablespace cannot be brought offline; shut down if necessary$/m]),
  sql('ch17-system-arret', 'SHUTDOWN IMMEDIATE', [/^ORA-01116: error in opening database file 1$/m], { forbids: [/shut down\.$/m] }),
  sql('ch17-system-abort', 'SHUTDOWN ABORT\nSTARTUP', [/^ORACLE instance shut down\.$/m, /^Database mounted\.$/m, /^ORA-01157: cannot identify\/lock data file 1 /m], { forbids: [/Database opened/] }),
  rman('ch17-system-reparer', 'RESTORE DATAFILE 1;\nRECOVER DATAFILE 1;\nALTER DATABASE OPEN;', [/restoring section 1 of 3$/m, /^media recovery complete/m, /^Statement processed$/m], NO_RMAN_ERROR),
  root('ch17-u02', ORA, 'mkdir -p /u02/oradata/ORCL\nchown -R oracle:oinstall /u02/oradata\nls -ld /u02/oradata/ORCL', [/oracle oinstall .+\/u02\/oradata\/ORCL/m]),
  oracle('ch17-photos-accident', ORA, `rm ${ORADATA}/photos01.dbf\nls ${ORADATA}/photos01.dbf`, [/cannot access '\S+photos01\.dbf': No such file or directory$/m]),
  rman('ch17-newname', `RUN {\n  ALTER DATABASE DATAFILE 7 OFFLINE;\n  SET NEWNAME FOR DATAFILE 7 TO '${NEW_DISK}/photos01.dbf';\n  RESTORE DATAFILE 7;\n  SWITCH DATAFILE ALL;\n  RECOVER DATAFILE 7;\n  ALTER DATABASE DATAFILE 7 ONLINE;\n}`, [/^executing command: SET NEWNAME$/m, /restoring datafile 00007 to \/u02\/oradata\/ORCL\/photos01\.dbf$/m, /^datafile 7 switched to datafile copy$/m, /^media recovery complete/m], NO_RMAN_ERROR),
  sql('ch17-newname-verif', 'COLUMN name FORMAT a45\nSELECT file#, status, name FROM v$datafile ORDER BY file#;', [/^\s+7 ONLINE\s+\/u02\/oradata\/ORCL\/photos01\.dbf$/m, /^\s+1 SYSTEM /m]),
  rman('ch17-copie', `BACKUP AS COPY DATAFILE 5 FORMAT '${NEW_DISK}/refuge01.dbf';`, [/^output file name=\/u02\/oradata\/ORCL\/refuge01\.dbf tag=TAG/m], NO_RMAN_ERROR),
  sql('ch17-bella', "UPDATE refuge.animaux SET statut = 'ADOPTE' WHERE nom = 'Bella';\nCOMMIT;", [/^1 row updated\.$/m, /^Commit complete\.$/m]),
  oracle('ch17-accident-3', ORA, `rm ${ORADATA}/refuge01.dbf\nls ${ORADATA}/refuge01.dbf`, [/cannot access '\S+refuge01\.dbf': No such file or directory$/m]),
  rman('ch17-switch-copy', 'ALTER DATABASE DATAFILE 5 OFFLINE;\nSWITCH DATAFILE 5 TO COPY;\nRECOVER DATAFILE 5;\nALTER DATABASE DATAFILE 5 ONLINE;', [/^datafile 5 switched to datafile copy "\/u02\/oradata\/ORCL\/refuge01\.dbf"$/m, /^media recovery complete/m], NO_RMAN_ERROR),
  sql('ch17-bella-verif', "SELECT nom, statut FROM refuge.animaux WHERE nom = 'Bella';", [/^Bella\s+ADOPTE$/m]),
  rman('ch17-retour', `BACKUP AS COPY DATAFILE 5 FORMAT '${ORADATA}/refuge01.dbf';\nALTER DATABASE DATAFILE 5 OFFLINE;\nSWITCH DATAFILE 5 TO COPY;\nRECOVER DATAFILE 5;\nALTER DATABASE DATAFILE 5 ONLINE;\nLIST COPY OF DATAFILE 5;`, [/^datafile 5 switched to datafile copy "\S+oradata\/ORCL\/refuge01\.dbf"$/m, /^\s+Name: \/u02\/oradata\/ORCL\/refuge01\.dbf$/m], NO_RMAN_ERROR),
  sql('ch17-soins-creer', `CREATE TABLESPACE refuge_soins DATAFILE '${ORADATA}/soins01.dbf' SIZE 20M;\nALTER USER refuge QUOTA UNLIMITED ON refuge_soins;\nCREATE TABLE refuge.soins (soin_id NUMBER PRIMARY KEY, animal_id NUMBER, jour DATE, acte VARCHAR2(30)) TABLESPACE refuge_soins;\nINSERT INTO refuge.soins VALUES (1, 8, DATE '2027-01-18', 'Vaccin');\nCOMMIT;`, [/^Tablespace created\.$/m, /^Table created\.$/m, /^1 row created\.$/m], NO_ORA_ERROR),
  oracle('ch17-soins-accident', ORA, `rm ${ORADATA}/soins01.dbf\nls ${ORADATA}/soins01.dbf`, [/cannot access '\S+soins01\.dbf': No such file or directory$/m]),
  rman('ch17-soins-besoin', 'REPORT NEED BACKUP;', [/^8\s+\d+\s+\S+soins01\.dbf$/m], NO_RMAN_ERROR),
  rman('ch17-soins-reparer', 'ALTER DATABASE DATAFILE 8 OFFLINE;\nRESTORE DATAFILE 8;\nRECOVER DATAFILE 8;\nALTER DATABASE DATAFILE 8 ONLINE;', [/^creating datafile file number=8 name=\S+soins01\.dbf$/m, /^media recovery complete/m], NO_RMAN_ERROR),
  sql('ch17-soins-verif', 'SELECT * FROM refuge.soins;', [/^\s+1\s+8 18-JAN-27 Vaccin$/m]),
  oracle('ch17-temp-accident', ORA, `rm ${ORADATA}/temp01.dbf\nls ${ORADATA}/temp01.dbf`, [/cannot access '\S+temp01\.dbf': No such file or directory$/m]),
  sql('ch17-temp-redemarrage', 'SHUTDOWN IMMEDIATE\nSTARTUP', [/^Database opened\.$/m], NO_ORA_ERROR),
  oracle('ch17-temp-alerte', ORA, `grep 'tempfile' ${ORACLE_CONFIG.DIAG_TRACE}/alert_${ORACLE_CONFIG.SID}.log\nls -l ${ORADATA}/temp01.dbf`, [/Re-creating tempfile \S+temp01\.dbf$/m, / oracle oinstall .+temp01\.dbf$/m]),
  oracle('ch17-ex-accident', ORA, `rm ${ORADATA}/users01.dbf ${ORADATA}/soins01.dbf\nls ${ORADATA}/users01.dbf ${ORADATA}/soins01.dbf`, [/cannot access '\S+users01\.dbf': No such file or directory$/m, /cannot access '\S+soins01\.dbf': No such file or directory$/m]),
  sql('ch17-ex-constat', LOST_FILES, [/^\s+4 ONLINE\s+FILE NOT FOUND$/m, /^\s+8 ONLINE\s+FILE NOT FOUND$/m]),
  rman('ch17-ex-reparer', 'RUN {\n  ALTER DATABASE DATAFILE 4, 8 OFFLINE;\n  RESTORE DATAFILE 4, 8;\n  RECOVER DATAFILE 4, 8;\n  ALTER DATABASE DATAFILE 4, 8 ONLINE;\n}', [/^creating datafile file number=8 /m, /restoring datafile 00004 to \S+users01\.dbf$/m, /^media recovery complete/m], NO_RMAN_ERROR),
  sql('ch17-ex-verif', `${LOST_FILES}\nSELECT * FROM refuge.soins;`, [/^no rows selected$/m, /Vaccin$/m]),
  rman('ch17-ex-sauvegarde', 'BACKUP DATABASE PLUS ARCHIVELOG DELETE INPUT;', [/^input datafile file number=00008 name=\S+soins01\.dbf$/m, /^input datafile file number=00007 name=\/u02\/oradata\/ORCL\/photos01\.dbf$/m], { ...NO_RMAN_ERROR, head: 14, tail: 8 }),
  sql('ch18-don', "INSERT INTO refuge.dons VALUES (9002, 'Mairie de Rennes', 500, DATE '2027-01-18');\nCOMMIT;", [/^1 row created\.$/m, /^Commit complete\.$/m]),
  oracle('ch18-catastrophe', ORA, `rm ${ORADATA}/*.dbf ${NEW_DISK}/*.dbf\nls ${ORADATA} ${NEW_DISK}`, [/control01\.ctl/, /redo01\.log/], { forbids: [/\.dbf/m] }),
  sql('ch18-arret', 'SHUTDOWN ABORT\nSTARTUP', [/^Database mounted\.$/m, /^ORA-01157: cannot identify\/lock data file 1 /m], { forbids: [/Database opened/] }),
  sql('ch18-constat', LOST_FILES, [/^\s+1 ONLINE\s+FILE NOT FOUND$/m, /^\s+8 ONLINE\s+FILE NOT FOUND$/m, /^8 rows selected\.$/m]),
  rman('ch18-preview', 'RESTORE DATABASE PREVIEW SUMMARY;', [/^\d+\s+B\s+F\s+A\s+DISK\s+/m, /^Media recovery start SCN is \d+$/m], NO_RMAN_ERROR),
  rman('ch18-header', 'RESTORE DATABASE VALIDATE HEADER;', [/^validation succeeded for backup piece$/m, /^Finished restore at /m], { ...NO_RMAN_ERROR, head: 26, tail: 6 }),
  rman('ch18-restore', 'RESTORE DATABASE;', [/restoring datafile 00001 to /m, /restoring datafile 00007 to \/u02\/oradata\/ORCL\/photos01\.dbf$/m, /^Finished restore at /m], NO_RMAN_ERROR),
  rman('ch18-restore-encore', 'RESTORE DATABASE;', [/^skipping datafile 1; already restored to file \S+system01\.dbf$/m, /^skipping datafile 6; already restored to file /m, /^restore not done; all files read only, offline, excluded, or already restored$/m], NO_RMAN_ERROR),
  sql('ch18-etat', 'SELECT file#, error, change#, time FROM v$recover_file;', [/^\s+1\s+\d+ 1\d-JAN-27$/m, /^7 rows selected\.$/m], { forbids: [/FILE NOT FOUND/, /^\s+6 /m] }),
  rman('ch18-recover', 'RECOVER DATABASE;', [/^starting media recovery$/m, /^media recovery complete, elapsed time: /m], NO_RMAN_ERROR),
  sql('ch18-verifier', 'ALTER DATABASE OPEN;\nSELECT donateur, montant, jour FROM refuge.dons WHERE don_id > 9000;\nSELECT COUNT(*), SUM(montant) FROM refuge.dons;', [/^Database altered\.$/m, /^Mairie de Rennes\s+500 /m, /^\s+3307\s+33950\.5$/m], NO_ORA_ERROR),
  sql('ch18-duree', "COLUMN operation FORMAT a10\nCOLUMN status FORMAT a10\nSELECT operation, status,\n       TO_CHAR(start_time, 'HH24:MI:SS') debut,\n       ROUND((end_time - start_time) * 86400) secondes\n  FROM v$rman_status\n WHERE object_type = 'DB FULL' AND operation IN ('RESTORE', 'RECOVER')\n ORDER BY recid;", [/^RESTORE\s+COMPLETED\s+\d\d:\d\d:\d\d\s+\d+$/m, /^RECOVER\s+COMPLETED\s+/m]),
  root('ch18-ex-demonter', ORA, 'umount /sauvegardes\nls -la /sauvegardes', [/^total \d+$/m], { forbids: [/\.bkp/] }),
  oracle('ch18-ex-catastrophe', ORA, `rm ${ORADATA}/*.dbf ${NEW_DISK}/*.dbf\nls ${ORADATA} ${NEW_DISK}`, [/control01\.ctl/], { forbids: [/\.dbf/m] }),
  rman('ch18-ex-refus', 'STARTUP FORCE MOUNT;\nRESTORE DATABASE;', [/^database mounted$/m, /ORA-19870: error while restoring backup piece \/sauvegardes\//m, /^Linux-x86_64 Error: 2: No such file or directory$/m, /^RMAN-06026: some targets not found - aborting restore$/m, /^RMAN-06023: no backup or copy of datafile 1 found to restore$/m], { head: 55, tail: 14 }),
  oracle('ch18-ex-voir', ORA, 'ls -l /sauvegardes\ndf -h /sauvegardes', [/^total 0$/m], { forbids: [/srv-sauv/] }),
  root('ch18-ex-remonter', ORA, 'mount /sauvegardes\ndf -h /sauvegardes', [/^srv-sauv:\/srv\/sauvegardes\s/m]),
  rman('ch18-ex-reparer', 'RESTORE DATABASE;\nRECOVER DATABASE;\nALTER DATABASE OPEN;', [/^Finished restore at /m, /^media recovery complete/m, /^Statement processed$/m], { ...NO_RMAN_ERROR, head: 14, tail: 14 }),
  sql('ch18-ex-verifier', `${LOST_FILES}\nSELECT COUNT(*), SUM(montant) FROM refuge.dons;`, [/^no rows selected$/m, /^\s+3307\s+33950\.5$/m]),
];

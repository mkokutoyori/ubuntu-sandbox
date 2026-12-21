import type { TutorialStep } from '@/labs/tutorial/engine';
import { oracleStepBuilders } from '@/labs/tutorial/oracleSteps';
import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';
import { BACKUP_EXPORT, BACKUP_MOUNT, HOSTS } from '../plan';

const ORA = HOSTS.oracle.device;
const SAUV = HOSTS.backup.device;
const ARCHIVE_DIR = ORACLE_CONFIG.ARCHIVELOG_DIR;
const ORADATA = ORACLE_CONFIG.ORADATA;
const { root, oracle, sql, rman } = oracleStepBuilders(ORA);

const NO_RMAN_ERROR = { forbids: [/RMAN-\d{5}/] };

export const PART_TWO_STEPS: readonly TutorialStep[] = [
  root('ch6-montage', ORA, `grep sauvegardes /etc/fstab\nmount -a\nmount | grep ${BACKUP_MOUNT}\ndf -h ${BACKUP_MOUNT}\nls -ld ${BACKUP_MOUNT}`, [/^srv-sauv:\/srv\/sauvegardes \/sauvegardes nfs defaults 0 0$/m, /^srv-sauv:\/srv\/sauvegardes on \/sauvegardes type nfs \(rw/m, /^srv-sauv:\/srv\/sauvegardes\s+48G\s+/m, /^drwxrwxr-x \d+ oracle oinstall .+\/sauvegardes\S*$/m]),
  oracle('ch6-ecriture', ORA, `touch ${BACKUP_MOUNT}/essai\nls -l ${BACKUP_MOUNT}\nrm ${BACKUP_MOUNT}/essai`, [/^-rw-r--r-- 1 oracle oinstall 0 .+ essai$/m], { forbids: [/denied/i] }),
  rman('ch6-format-u', `BACKUP DATABASE FORMAT '${BACKUP_MOUNT}/%U';`, [/piece handle=\/sauvegardes\/\w{8}_1_1 tag=TAG\d{8}T\d{6} /, /^Finished backup at /m, /piece handle=\S+\/fast_recovery_area\/\S+\/autobackup\//], NO_RMAN_ERROR),
  root('ch6-cote-serveur', SAUV, `ls -l ${BACKUP_EXPORT}`, [/^-rw-r----- 1 oracle oinstall \d{9,} .+ \w{8}_1_1$/m]),
  rman('ch6-format-fixe', `BACKUP DATAFILE 4 FORMAT '${BACKUP_MOUNT}/users.bkp';`, [/piece handle=\/sauvegardes\/users\.bkp tag=TAG/, /^Finished backup at /m], NO_RMAN_ERROR),
  rman('ch6-format-fixe-encore', `BACKUP DATAFILE 4 FORMAT '${BACKUP_MOUNT}/users.bkp';`, [/^RMAN-03009: failure of backup command on ORA_DISK_1 channel at /m, /^ORA-19504: failed to create file "\/sauvegardes\/users\.bkp"$/m, /^ORA-27038: created file already exists$/m], { forbids: [/Finished backup at/] }),
  rman('ch6-format-lisible', `BACKUP DATABASE FORMAT '${BACKUP_MOUNT}/%d_%T_%U.bkp' TAG 'refuge_complet';`, [/piece handle=\/sauvegardes\/ORCL_\d{8}_\w{8}_1_1\.bkp tag=REFUGE_COMPLET /], NO_RMAN_ERROR),
  rman('ch6-run-canal', `RUN {\n  ALLOCATE CHANNEL disque1 DEVICE TYPE DISK FORMAT '${BACKUP_MOUNT}/%d_%T_%U.bkp';\n  BACKUP DATABASE TAG 'canal_manuel';\n}`, [/^allocated channel: disque1$/m, /^channel disque1: starting full datafile backup set$/m, /piece handle=\/sauvegardes\/ORCL_\d{8}_\w{8}_1_1\.bkp tag=CANAL_MANUEL /, /^released channel: disque1$/m], { forbids: [/ORA_DISK_1/, /RMAN-\d{5}/] }),
  rman('ch6-list-summary', 'LIST BACKUP SUMMARY;', [/^\d+\s+B\s+F\s+A\s+DISK\s+\S+\s+1\s+1\s+NO\s+REFUGE_COMPLET$/m, /^\d+\s+B\s+F\s+A\s+DISK\s+\S+\s+1\s+1\s+NO\s+CANAL_MANUEL$/m]),
  rman('ch6-list-controlfile', 'LIST BACKUP OF CONTROLFILE;', [/Piece Name: \S+\/fast_recovery_area\/\S+\/autobackup\//, /Control File Included: Ckp SCN: \d+/], { forbids: [/Piece Name: \/sauvegardes/], head: 12, tail: 7 }),
  oracle('ch6-ls', ORA, `ls -l ${BACKUP_MOUNT}`, [/^-rw-r----- 1 oracle oinstall\s+\d+ .+ users\.bkp$/m, /^-rw-r----- 1 oracle oinstall\s+\d+ .+ ORCL_\d{8}_\w{8}_1_1\.bkp$/m]),
  rman('ch6-tp-sauvegarde', `BACKUP DATAFILE 5 FORMAT '${BACKUP_MOUNT}/refuge_%d_%s_%p.bkp' TAG 'refuge_donnees';`, [/piece handle=\/sauvegardes\/refuge_ORCL_\d+_1\.bkp tag=REFUGE_DONNEES /], NO_RMAN_ERROR),
  root('ch6-tp-verif', SAUV, `ls -l ${BACKUP_EXPORT}/refuge_*`, [/^-rw-r----- 1 oracle oinstall \d+ .+ \/srv\/sauvegardes\/refuge_ORCL_\d+_1\.bkp$/m]),
  rman('ch7-show-avant', 'SHOW CHANNEL;\nSHOW CONTROLFILE AUTOBACKUP FORMAT;', [/^RMAN configuration parameters for database with db_unique_name ORCL are:$/m, /^RMAN configuration has no stored or default parameters$/m, /^CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '%F'; # default$/m], NO_RMAN_ERROR),
  rman('ch7-configure-canal', `CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '${BACKUP_MOUNT}/%d_%T_%U.bkp';`, [/^new RMAN configuration parameters:$/m, /^CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT\s+'\/sauvegardes\/%d_%T_%U\.bkp';$/m, /^new RMAN configuration parameters are successfully stored$/m], NO_RMAN_ERROR),
  rman('ch7-configure-autobackup', `CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '${BACKUP_MOUNT}/%F';`, [/^CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '\/sauvegardes\/%F';$/m, /^new RMAN configuration parameters are successfully stored$/m], NO_RMAN_ERROR),
  rman('ch7-sans-f', `CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '${BACKUP_MOUNT}/cf_%U';`, [/RMAN-06492: control file AUTOBACKUP format "\/sauvegardes\/cf_%U" must specify a "%F" format specifier/], { forbids: [/successfully stored/] }),
  rman('ch7-show-apres', 'SHOW ALL;', [/^CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT\s+'\/sauvegardes\/%d_%T_%U\.bkp';$/m, /^CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '\/sauvegardes\/%F';$/m, /^CONFIGURE RETENTION POLICY TO REDUNDANCY 1; # default$/m, /^CONFIGURE SNAPSHOT CONTROLFILE NAME TO '\S+snapcf_ORCL\.f'; # default$/m], NO_RMAN_ERROR),
  rman('ch7-sauvegarde', "BACKUP DATABASE TAG 'reglee';", [/piece handle=\/sauvegardes\/ORCL_\d{8}_\w{8}_1_1\.bkp tag=REGLEE /, /piece handle=\/sauvegardes\/c-\d+-\d{8}-00 comment=NONE/], NO_RMAN_ERROR),
  root('ch7-cote-serveur', SAUV, `ls -lt ${BACKUP_EXPORT} | head -3`, [/ c-\d+-\d{8}-00$/m, / ORCL_\d{8}_\w{8}_1_1\.bkp$/m]),
  rman('ch7-format-explicite', "BACKUP DATAFILE 4 FORMAT '/home/oracle/users_%U.bkp';", [/piece handle=\/home\/oracle\/users_\w{8}_1_1\.bkp tag=/, /piece handle=\/sauvegardes\/c-\d+-\d{8}-01 comment=NONE/], NO_RMAN_ERROR),
  rman('ch7-run-sans-format', 'RUN {\n  ALLOCATE CHANNEL c1 DEVICE TYPE DISK;\n  BACKUP DATAFILE 4;\n}', [/^allocated channel: c1$/m, /piece handle=\S+\/fast_recovery_area\/ORCL\/backupset\/\S+ tag=/, /^released channel: c1$/m], { forbids: [/piece handle=\/sauvegardes\/ORCL_/, /RMAN-\d{5}/] }),
  rman('ch7-clear', 'CONFIGURE CHANNEL DEVICE TYPE DISK CLEAR;\nSHOW CHANNEL;', [/^old RMAN configuration parameters:$/m, /^old RMAN configuration parameters are successfully deleted$/m, /^RMAN configuration has no stored or default parameters$/m], NO_RMAN_ERROR),
  rman('ch7-reconfigure', `CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '${BACKUP_MOUNT}/%d_%T_%U.bkp';`, [/^new RMAN configuration parameters are successfully stored$/m], NO_RMAN_ERROR),
  rman('ch7-tp-sauvegarde', 'BACKUP TABLESPACE refuge_data;', [/piece handle=\/sauvegardes\/ORCL_\d{8}_\w{8}_1_1\.bkp tag=TAG/, /piece handle=\/sauvegardes\/c-\d+-\d{8}-0[2-9a-f] comment=NONE/], NO_RMAN_ERROR),
  root('ch7-tp-verif', SAUV, `ls -lt ${BACKUP_EXPORT} | head -3`, [/ c-\d+-\d{8}-0[2-9a-f]$/m]),
  rman('ch8-list-archives', 'LIST ARCHIVELOG ALL;', [/^List of Archived Log Copies for database with db_unique_name ORCL$/m, new RegExp(`Name: ${ARCHIVE_DIR}/1_\\d+_\\d+\\.dbf`)], NO_RMAN_ERROR),
  oracle('ch8-ls-archives', ORA, `ls -l ${ARCHIVE_DIR}`, [/^-rw-r----- 1 oracle oinstall\s+\d+ .+ 1_\d+_\d+\.dbf$/m]),
  rman('ch8-sauvegarde', 'BACKUP ARCHIVELOG ALL;', [/^current log archived$/m, /^channel ORA_DISK_1: starting archived log backup set$/m, /^input archived log thread=1 sequence=\d+ RECID=\d+ STAMP=\d+$/m, /piece handle=\/sauvegardes\/ORCL_\d{8}_\w{8}_1_1\.bkp tag=TAG/, /piece handle=\/sauvegardes\/c-\d+-\d{8}-[0-9a-f]{2} comment=NONE/], NO_RMAN_ERROR),
  rman('ch8-list-backup', 'LIST BACKUP OF ARCHIVELOG ALL;', [/List of Archived Logs in backup set \d+/, /^\s+1\s+\d+\s+\d+\s+\S+\s+\d+\s+\S+$/m], NO_RMAN_ERROR),
  rman('ch8-encore', 'BACKUP ARCHIVELOG ALL;', [/^current log archived$/m, /^input archived log thread=1 sequence=\d+ RECID=\d+ STAMP=\d+$/m], NO_RMAN_ERROR),
  rman('ch8-not-backed-up', 'BACKUP ARCHIVELOG ALL NOT BACKED UP 1 TIMES;', [/^current log archived$/m, /^input archived log thread=1 sequence=\d+ RECID=\d+ STAMP=\d+$/m], NO_RMAN_ERROR),
  rman('ch8-delete-input', 'BACKUP ARCHIVELOG ALL DELETE INPUT;', [/^channel ORA_DISK_1: deleting archived log\(s\)$/m, new RegExp(`^archived log file name=${ARCHIVE_DIR}/1_\\d+_\\d+\\.dbf RECID=\\d+ STAMP=\\d+$`, 'm')], NO_RMAN_ERROR),
  oracle('ch8-ls-apres', ORA, `ls -l ${ARCHIVE_DIR}`, [/^total 0$/m]),
  rman('ch8-politique', 'CONFIGURE ARCHIVELOG DELETION POLICY TO BACKED UP 1 TIMES TO DEVICE TYPE DISK;', [/^CONFIGURE ARCHIVELOG DELETION POLICY TO BACKED UP 1 TIMES TO DISK;$/m, /^new RMAN configuration parameters are successfully stored$/m], NO_RMAN_ERROR),
  rman('ch8-bascules', 'ALTER SYSTEM SWITCH LOGFILE;\nALTER SYSTEM SWITCH LOGFILE;\nLIST ARCHIVELOG ALL;', [/^Statement processed$/m, new RegExp(`Name: ${ARCHIVE_DIR}/1_\\d+_\\d+\\.dbf`)], NO_RMAN_ERROR),
  rman('ch8-delete-refuse', 'DELETE NOPROMPT ARCHIVELOG ALL;', [/^RMAN-08138: warning: archived log not deleted - must create more backups$/m, new RegExp(`^RMAN-08515: archived log file name=${ARCHIVE_DIR}/1_\\d+_\\d+\\.dbf thread=1 sequence=\\d+$`, 'm')], { forbids: [/^deleted archived log$/m] }),
  rman('ch8-sauvegarde-politique', 'BACKUP ARCHIVELOG ALL;', [/^input archived log thread=1 sequence=\d+ RECID=\d+ STAMP=\d+$/m], NO_RMAN_ERROR),
  rman('ch8-delete-ok', 'DELETE NOPROMPT ARCHIVELOG ALL;', [/^deleted archived log$/m, /^Deleted \d+ objects$/m], NO_RMAN_ERROR),
  rman('ch8-plus-archivelog', 'BACKUP DATABASE PLUS ARCHIVELOG DELETE INPUT;', [/^channel ORA_DISK_1: starting archived log backup set[\s\S]+^channel ORA_DISK_1: starting full datafile backup set[\s\S]+^channel ORA_DISK_1: starting archived log backup set$/m, /^channel ORA_DISK_1: deleting archived log\(s\)$/m, /piece handle=\/sauvegardes\/c-\d+-\d{8}-[0-9a-f]{2} comment=NONE/], NO_RMAN_ERROR),
  rman('ch8-tp-journee', 'ALTER SYSTEM SWITCH LOGFILE;\nALTER SYSTEM SWITCH LOGFILE;\nALTER SYSTEM SWITCH LOGFILE;', [/^Statement processed$/m], NO_RMAN_ERROR),
  oracle('ch8-tp-avant', ORA, `ls -l ${ARCHIVE_DIR}`, [/^-rw-r----- 1 oracle oinstall\s+\d+ .+ 1_\d+_\d+\.dbf$/m]),
  rman('ch8-tp-sauvegarde', 'BACKUP ARCHIVELOG ALL DELETE INPUT;', [/^current log archived$/m, /^channel ORA_DISK_1: deleting archived log\(s\)$/m, /piece handle=\/sauvegardes\/ORCL_\d{8}_\w{8}_1_1\.bkp tag=TAG/], NO_RMAN_ERROR),
  oracle('ch8-tp-vide', ORA, `ls -l ${ARCHIVE_DIR}`, [/^total 0$/m]),
  root('ch8-tp-verif', SAUV, `ls -lt ${BACKUP_EXPORT} | head -3`, [/ ORCL_\d{8}_\w{8}_1_1\.bkp$/m]),
  rman('ch9-schema', 'REPORT SCHEMA;', [/^5\s+50\s+REFUGE_DATA\s+NO\s+\S+refuge01\.dbf$/m], NO_RMAN_ERROR),
  rman('ch9-datafile', 'BACKUP DATAFILE 5;', [/^input datafile file number=00005 name=\S+refuge01\.dbf$/m, /piece handle=\/sauvegardes\/ORCL_\d{8}_\w{8}_1_1\.bkp tag=TAG/], { forbids: [/RMAN-\d{5}/, /file number=0000[1-4]/] }),
  rman('ch9-tablespaces', 'BACKUP TABLESPACE users, refuge_data;', [/^input datafile file number=00004 /m, /^input datafile file number=00005 /m], NO_RMAN_ERROR),
  rman('ch9-list', 'LIST BACKUP OF TABLESPACE refuge_data SUMMARY;', [/^List of Backups$/m], NO_RMAN_ERROR),
  rman('ch9-controlfile', 'BACKUP CURRENT CONTROLFILE;', [/including current control file in backup set/, /piece handle=\/sauvegardes\/ORCL_\d{8}_\w{8}_1_1\.bkp tag=TAG/], NO_RMAN_ERROR),
  rman('ch9-spfile', 'BACKUP SPFILE;', [/including current SPFILE in backup set/, /piece handle=\/sauvegardes\/ORCL_\d{8}_\w{8}_1_1\.bkp tag=TAG/], NO_RMAN_ERROR),
  sql('ch9-creer-archives', `CREATE TABLESPACE refuge_archives DATAFILE '${ORADATA}/archives01.dbf' SIZE 20M;\nALTER USER refuge QUOTA UNLIMITED ON refuge_archives;\nCREATE TABLE refuge.dons_2025 (don_id NUMBER PRIMARY KEY, donateur VARCHAR2(25) NOT NULL, montant NUMBER(8,2) NOT NULL, jour DATE NOT NULL) TABLESPACE refuge_archives;\nINSERT INTO refuge.dons_2025 VALUES (1, 'Boulangerie Le Fournil', 180, DATE '2025-03-14');\nINSERT INTO refuge.dons_2025 VALUES (2, 'Mairie de Rennes', 1200, DATE '2025-06-02');\nINSERT INTO refuge.dons_2025 VALUES (3, 'Claire Fontaine', 45, DATE '2025-11-23');\nCOMMIT;`, [/^Tablespace created\.$/m, /^Table created\.$/m, /^Commit complete\.$/m]),
  sql('ch9-lecture-seule', 'ALTER TABLESPACE refuge_archives READ ONLY;\nSELECT tablespace_name, status FROM dba_tablespaces;', [/^Tablespace altered\.$/m, /^REFUGE_ARCHIVES\s+READ ONLY$/m]),
  sql('ch9-refus', "INSERT INTO refuge.dons_2025 VALUES (4, 'Anonyme', 20, DATE '2025-12-31');", [/^ORA-00372: file 6 cannot be modified at this time$/m, /^ORA-01110: data file 6: '\S+archives01\.dbf'$/m]),
  rman('ch9-base-1', 'BACKUP DATABASE;', [/^input datafile file number=00006 name=\S+archives01\.dbf$/m], NO_RMAN_ERROR),
  rman('ch9-optimisation', 'CONFIGURE BACKUP OPTIMIZATION ON;', [/^CONFIGURE BACKUP OPTIMIZATION ON;$/m], NO_RMAN_ERROR),
  rman('ch9-base-2', 'BACKUP DATABASE;', [/^input datafile file number=00006 /m], { forbids: [/RMAN-\d{5}/, /^skipping/m] }),
  rman('ch9-retention', 'SHOW RETENTION POLICY;', [/^CONFIGURE RETENTION POLICY TO REDUNDANCY 1; # default$/m], NO_RMAN_ERROR),
  rman('ch9-base-3', 'BACKUP DATABASE;', [/^skipping datafile 6; already backed up 2 time\(s\)$/m, /^input datafile file number=00005 /m], { forbids: [/RMAN-\d{5}/, /file number=00006/] }),
  rman('ch9-force', 'BACKUP TABLESPACE refuge_archives;', [/^input datafile file number=00006 /m], NO_RMAN_ERROR),
  sql('ch9-tp-creer', `CREATE TABLESPACE refuge_photos DATAFILE '${ORADATA}/photos01.dbf' SIZE 30M;`, [/^Tablespace created\.$/m]),
  rman('ch9-tp-sauvegarde', 'BACKUP TABLESPACE refuge_photos;', [/^input datafile file number=00007 name=\S+photos01\.dbf$/m], NO_RMAN_ERROR),
  rman('ch9-tp-liste', 'LIST BACKUP OF TABLESPACE refuge_photos SUMMARY;', [/^List of Backups$/m], NO_RMAN_ERROR),
];

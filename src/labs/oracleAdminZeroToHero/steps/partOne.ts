import type { TutorialStep } from '@/labs/tutorial/engine';
import { oracleStepBuilders } from '@/labs/tutorial/oracleSteps';
import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';
import { APPLICATION_SCRIPT, HOSTS } from '../plan';

const ORA = HOSTS.oracle.device;
const ADMIN = HOSTS.admin.device;
const APP = HOSTS.application.device;
const PC_USER = 'user';
const { root, oracle, sql, logon } = oracleStepBuilders(ORA);
const WIDE_PAGE = 'SET LINESIZE 100 PAGESIZE 50';

export const PART_ONE_STEPS: readonly TutorialStep[] = [
  oracle('avant-propos-invite', ORA, 'hostname', [/^srv-ora$/m]),

  root('ch2-root-bonjour', ORA, 'whoami\nhostname', [/^root$/m, /^srv-ora$/m]),
  oracle('ch2-qui-suis-je', ORA, 'id', [/uid=54321\(oracle\) gid=54321\(oinstall\) groups=54321\(oinstall\),54322\(dba\)/]),
  oracle('ch2-environnement', ORA, 'echo $ORACLE_SID\necho $ORACLE_HOME\nwhich sqlplus lsnrctl', [/^ORCL$/m, new RegExp(`^${ORACLE_CONFIG.HOME}$`, 'm'), new RegExp(`^${ORACLE_CONFIG.BIN_DIR}/sqlplus$`, 'm')]),
  sql('ch2-premiere-requete', 'SELECT name, open_mode FROM v$database;', [/ORCL\s+READ WRITE/]),
  sql('ch2-tables', "SELECT table_name FROM dba_tables WHERE owner = 'HOTEL' ORDER BY table_name;", [/^CHAMBRES$/m, /^RESERVATIONS$/m, /5 rows selected|EMPLOYES/]),
  sql('ch2-arrivees', `${WIDE_PAGE}\nSELECT c.nom, r.chambre_id, r.arrivee, r.nuits FROM hotel.reservations r JOIN hotel.clients c ON c.client_id = r.client_id ORDER BY r.arrivee;`, [/^Anne Dupin\s+301 24-DEC-26\s+5$/m, /8 rows selected\./]),
  root('ch2-application', APP, APPLICATION_SCRIPT, [/^Marc Lefort\s+101 28-DEC-26\s+1$/m]),
  logon('ch2-depuis-admin', ADMIN, PC_USER, 'odile/sapin@srv-ora/ORCL', 'SHOW USER\nSELECT COUNT(*) FROM hotel.reservations;', [/^USER is "ODILE"$/m, /^\s+8$/m]),

  sql('ch3-instance', 'COLUMN host_name FORMAT a12\nSELECT instance_name, status, host_name, startup_time FROM v$instance;', [/^ORCL\s+OPEN\s+srv-ora/m]),
  sql('ch3-sga', 'SHOW SGA', [/^Total System Global Area\s+\d+ bytes$/m, /^Database Buffers\s+\d+ bytes$/m]),
  sql('ch3-sgainfo', 'COLUMN name FORMAT a34\nSELECT name, ROUND(bytes/1024/1024) AS mo FROM v$sgainfo ORDER BY bytes DESC FETCH FIRST 6 ROWS ONLY;', [/^Buffer Cache Size\s+\d+$/m, /^Shared Pool Size\s+\d+$/m]),
  sql('ch3-pga', "COLUMN name FORMAT a34\nSELECT name, ROUND(value/1024/1024) AS mo FROM v$pgastat WHERE name IN ('aggregate PGA target parameter', 'total PGA allocated');", [/^aggregate PGA target parameter\s+\d+$/m]),
  oracle('ch3-processus', ORA, 'ps -ef | grep -E "ora_(pmon|smon|dbw0|lgwr|ckpt|mmon|reco)" | grep -v grep', ['pmon', 'smon', 'dbw0', 'lgwr', 'ckpt', 'mmon'].map((name) => new RegExp(`ora_${name}_ORCL$`, 'm'))),
  sql('ch3-bgprocess', "COLUMN name FORMAT a6\nCOLUMN description FORMAT a40\nSELECT name, description FROM v$bgprocess WHERE paddr <> '00' AND name IN ('PMON','SMON','DBW0','LGWR','CKPT','MMON','RECO') ORDER BY name;", [/^LGWR\s+Redo etc\.$/m]),
  sql('ch3-datafiles', 'COLUMN tablespace_name FORMAT a12\nCOLUMN file_name FORMAT a44\nSELECT file_id, tablespace_name, file_name, bytes/1024/1024 AS mo FROM dba_data_files ORDER BY file_id;', [/hotel01\.dbf\s+20$/m, /^\s+1 SYSTEM/m]),
  sql('ch3-autres-fichiers', 'COLUMN name FORMAT a50\nCOLUMN member FORMAT a50\nSELECT name FROM v$controlfile;\nSELECT group#, member FROM v$logfile ORDER BY group#;\nSELECT name FROM v$tempfile;', [/control01\.ctl$/m, /redo01\.log$/m, /temp01\.dbf$/m]),
  oracle('ch3-oradata', ORA, `ls -l ${ORACLE_CONFIG.ORADATA}`, [/^-rw-r----- 1 oracle oinstall\s+\d+ .+ system01\.dbf$/m, /hotel01\.dbf$/m]),
  sql('ch3-version', 'COLUMN banner_full FORMAT a70\nSELECT banner_full FROM v$version;', [/^Oracle Database 19c Enterprise Edition Release 19\.0\.0\.0\.0 - Production$/m, /^Version 19\.3\.0\.0\.0$/m]),

  sql('ch4-moche', 'SELECT * FROM hotel.clients WHERE client_id <= 2;', [/Anne Dupin/]),
  sql('ch4-propre', `${WIDE_PAGE}\nCOLUMN client_id FORMAT 999 HEADING "No"\nCOLUMN courriel FORMAT a26\nSELECT * FROM hotel.clients WHERE client_id <= 2;`, [/^\s+No NOM\s+COURRIEL\s+CARTE$/m, /^\s+1 Anne Dupin\s+anne\.dupin@exemple\.fr\s+4970-1012-3456-7890$/m]),
  sql('ch4-desc', 'DESC hotel.reservations', [/^\s*RESERVATION_ID\s+NOT NULL NUMBER$/m, /^\s*ARRIVEE\s+NOT NULL DATE$/m]),
  sql('ch4-tampon', "SELECT nom FROM hotel.clients\nWHERE client_id = 3;\nLIST\nCHANGE /3/4\n/", [/^Ines Moreau$/m, /^\s*2\*\s+WHERE client_id = 4$/m, /^Marc Lefort$/m]),
  sql('ch4-variable', "SET VERIFY OFF\nDEFINE chambre = 301\nSELECT categorie, prix_nuit FROM hotel.chambres WHERE chambre_id = &chambre;", [/^SUITE\s+210$/m]),
  oracle('ch4-script', ORA, "cat > ~/scripts/occupation.sql <<'FIN'\nSET LINESIZE 80 PAGESIZE 50 FEEDBACK OFF\nCOLUMN nom FORMAT a16\nSPOOL /home/oracle/logs/occupation.txt\nSELECT r.chambre_id, c.nom, r.arrivee, r.arrivee + r.nuits AS depart\nFROM hotel.reservations r JOIN hotel.clients c ON c.client_id = r.client_id\nWHERE DATE '2026-12-28' BETWEEN r.arrivee AND r.arrivee + r.nuits\nORDER BY r.chambre_id;\nSPOOL OFF\nEXIT\nFIN\nsqlplus -s / as sysdba @scripts/occupation.sql", [/^\s+101 Marc Lefort\s+28-DEC-26 29-DEC-26$/m, /^\s+301 Anne Dupin/m]),
  oracle('ch4-spool', ORA, 'cat ~/logs/occupation.txt', [/^\s+101 Marc Lefort/m]),
  sql('ch4-login', 'SHOW PAGESIZE\nSHOW LINESIZE\nSHOW FEEDBACK', [/^pagesize 14$/m, /^linesize 80$/m]),
  oracle('ch4-glogin', ORA, "cat > ~/scripts/login.sql <<'FIN'\nSET LINESIZE 120 PAGESIZE 50\nFIN\nexport ORACLE_PATH=/home/oracle/scripts\nsqlplus -s / as sysdba <<'FIN'\nSHOW LINESIZE\nSHOW PAGESIZE\nFIN", [/^linesize 120$/m, /^pagesize 50$/m]),

  sql('ch5-dictionary', "COLUMN table_name FORMAT a22\nCOLUMN comments FORMAT a56\nSET PAGESIZE 50\nSELECT table_name, comments FROM dictionary WHERE table_name IN ('USER_TABLES','ALL_TABLES','DBA_TABLES') ORDER BY 1;", [/^DBA_TABLES\s+Description of all relational tables in the database$/m]),
  sql('ch5-combien', 'SELECT COUNT(*) FROM dictionary;', [/^\s+1\d{3}$/m]),
  sql('ch5-trois-familles', "CONNECT hotel/hotel\nSELECT COUNT(*) FROM user_tables;\nSELECT COUNT(*) FROM all_tables;\nSELECT COUNT(*) FROM dba_tables;", [/^\s+5$/m, /ORA-00942/]),
  sql('ch5-colonnes', "COLUMN column_name FORMAT a14\nCOLUMN data_type FORMAT a10\nSELECT column_name, data_type, data_length, nullable FROM dba_tab_columns WHERE owner = 'HOTEL' AND table_name = 'CLIENTS' ORDER BY column_id;", [/^CARTE\s+VARCHAR2\s+19 Y$/m]),
  sql('ch5-contraintes', "SET LINESIZE 100 PAGESIZE 50\nCOLUMN table_name FORMAT a14\nCOLUMN constraint_name FORMAT a16\nSELECT table_name, constraint_type, COUNT(*) FROM dba_constraints WHERE owner = 'HOTEL' GROUP BY table_name, constraint_type ORDER BY 1, 2;", [/^RESERVATIONS\s+R\s+2$/m]),
  sql('ch5-objets', "COLUMN object_type FORMAT a12\nSELECT object_type, COUNT(*) FROM dba_objects WHERE owner = 'HOTEL' GROUP BY object_type ORDER BY 1;", [/^TABLE\s+5$/m, /^INDEX\s+5$/m]),
  sql('ch5-majuscules', "SELECT COUNT(*) FROM dba_tables WHERE owner = 'hotel';", [/^\s+0$/m]),
  sql('ch5-vdollar', "SELECT COUNT(*) FROM v$fixed_table WHERE name LIKE 'V$%';\nCOLUMN sid FORMAT 9999\nCOLUMN username FORMAT a10\nCOLUMN program FORMAT a34\nSELECT sid, username, status, program FROM v$session WHERE username IS NOT NULL;", [/^\s*\d+ SYS\s+ACTIVE\s+sqlplus/m], { forbids: [/INACTIVE/] }),
  sql('ch5-metadata', "SET LONG 5000 PAGESIZE 0\nSELECT DBMS_METADATA.GET_DDL('TABLE', 'CHAMBRES', 'HOTEL') FROM dual;", [/CREATE TABLE "HOTEL"\."CHAMBRES"/]),

  sql('ch6-arret-immediate', 'SHUTDOWN IMMEDIATE', [/^Database closed\.\nDatabase dismounted\.\nORACLE instance shut down\.$/m]),
  root('ch6-application-ferme', APP, APPLICATION_SCRIPT, [/ORA-12514|ORA-01034|ORA-12505/]),
  sql('ch6-nomount', 'STARTUP NOMOUNT\nSELECT status FROM v$instance;\nSELECT name FROM v$database;', [/^ORACLE instance started\.$/m, /^STARTED$/m, /ORA-01507: database not mounted/]),
  sql('ch6-mount', 'ALTER DATABASE MOUNT;\nSELECT status FROM v$instance;\nSELECT COUNT(*) FROM hotel.clients;', [/^MOUNTED$/m, /ORA-01219/]),
  sql('ch6-open', 'ALTER DATABASE OPEN;\nSELECT status FROM v$instance;\nSELECT COUNT(*) FROM hotel.clients;', [/^OPEN$/m, /^\s+6$/m]),
  sql('ch6-restrict', 'ALTER SYSTEM ENABLE RESTRICTED SESSION;\nSELECT logins FROM v$instance;\nCONNECT karim/karim\nCONNECT / as sysdba\nALTER SYSTEM DISABLE RESTRICTED SESSION;\nSELECT logins FROM v$instance;', [/^RESTRICTED$/m, /ORA-01035/, /^ALLOWED$/m]),
  sql('ch6-lecture-seule', "SHUTDOWN IMMEDIATE\nSTARTUP MOUNT\nALTER DATABASE OPEN READ ONLY;\nSELECT open_mode FROM v$database;\nDELETE FROM hotel.factures;\nSHUTDOWN IMMEDIATE\nSTARTUP", [/^READ ONLY$/m, /ORA-16000|ORA-00604/, /^Database opened\.$/m]),
  sql('ch6-abort', 'SHUTDOWN ABORT\nSTARTUP', [/^ORACLE instance shut down\.$/m, /^Database opened\.$/m]),
  oracle('ch6-alert', ORA, `grep -E "Starting ORACLE instance|Shutting down instance|crash recovery|Completed: ALTER DATABASE OPEN" ${ORACLE_CONFIG.DIAG_HOME}/trace/alert_ORCL.log | tail -12`, [/crash recovery/]),

  sql('ch7-version', 'COLUMN host_name FORMAT a10\nSELECT instance_name, host_name, version_full, status FROM v$instance;\nSELECT dbid, name, created, log_mode, open_mode FROM v$database;', [/19\.3\.0\.0\.0\s+OPEN/, /NOARCHIVELOG\s+READ WRITE/]),
  sql('ch7-place', "SELECT t.tablespace_name, ROUND(SUM(d.bytes)/1024/1024) AS mo FROM dba_tablespaces t JOIN dba_data_files d ON d.tablespace_name = t.tablespace_name GROUP BY t.tablespace_name ORDER BY 1;", [/^HOTEL_DATA\s+20$/m]),
  sql('ch7-schemas', "SET PAGESIZE 50\nCOLUMN owner FORMAT a12\nSELECT s.owner, COUNT(*) AS segments, SUM(s.bytes)/1024 AS ko FROM dba_segments s JOIN dba_users u ON u.username = s.owner WHERE u.oracle_maintained = 'N' GROUP BY s.owner ORDER BY 1;", [/^HOTEL\s+\d+\s+\d+$/m]),
  sql('ch7-comptes', "SET PAGESIZE 50\nCOLUMN username FORMAT a12\nCOLUMN account_status FORMAT a16\nCOLUMN profile FORMAT a10\nSELECT username, account_status, created, profile FROM dba_users WHERE oracle_maintained = 'N' ORDER BY username;", [/^TOM\s+OPEN\s+28-DEC-26 DEFAULT$/m, /^SCOTT\s+/m]),
  sql('ch7-dba', "COLUMN grantee FORMAT a12\nSELECT grantee, admin_option FROM dba_role_privs WHERE granted_role = 'DBA' ORDER BY 1;", [/^TOM\s+NO$/m]),
  sql('ch7-invalides', "SELECT owner, object_type, object_name FROM dba_objects WHERE status = 'INVALID';\nSELECT COUNT(*) AS sauvegardes FROM v$backup_set;", [/^no rows selected$/m, /^\s+0$/m]),
];

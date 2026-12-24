import type { TutorialStep } from '@/labs/tutorial/engine';
import { oracleStepBuilders } from '@/labs/tutorial/oracleSteps';
import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';
import { HOSTS, SCRIPT_DIR } from '../plan';

const ORA = HOSTS.oracle.device;
const { oracle, sql } = oracleStepBuilders(ORA);

const WIDE_PAGE = 'SET LINESIZE 100 PAGESIZE 50';
const PARAMETER_PAGE = `${WIDE_PAGE}\nCOLUMN name FORMAT a28\nCOLUMN value FORMAT a34`;
const DATA = ORACLE_CONFIG.ORADATA;
const RECOVERY = ORACLE_CONFIG.FRA;
const FILE_PAGE = `${WIDE_PAGE}\nCOLUMN tablespace_name FORMAT a14\nCOLUMN file_name FORMAT a42`;
const SEGMENT_PAGE = `${WIDE_PAGE}\nCOLUMN owner FORMAT a8\nCOLUMN segment_name FORMAT a16\nCOLUMN segment_type FORMAT a12\nCOLUMN tablespace_name FORMAT a14`;
const MEASURE = 'SET AUTOTRACE TRACEONLY STATISTICS\nSELECT COUNT(note) FROM hotel.passages;';
const NO_REFUSAL = { forbids: [/ORA-\d|SP2-\d/] };

export const PART_TWO_STEPS: readonly TutorialStep[] = [
  sql('ch8-show', 'SHOW PARAMETER processes', [/^processes\s+integer\s+\d+$/m]),
  sql('ch8-show-morceau', 'SHOW PARAMETER sga', [/^sga_target\s+big integer\s+\S+$/m]),
  sql('ch8-vparameter', `${WIDE_PAGE}\nCOLUMN name FORMAT a20\nCOLUMN value FORMAT a6\nCOLUMN description FORMAT a50\nSELECT name, value, isdefault, description\nFROM v$parameter\nWHERE name IN ('db_name', 'open_cursors', 'job_queue_processes');`, [/^db_name\s+ORCL\s+FALSE/m, /^job_queue_processes\s+\d+\s+TRUE/m], NO_REFUSAL),
  sql('ch8-ecrits', `${PARAMETER_PAGE}\nSELECT name, value FROM v$parameter WHERE isdefault = 'FALSE' ORDER BY name;`, [/^open_cursors\s+300$/m], NO_REFUSAL),
  sql('ch8-spfile', 'SHOW PARAMETER spfile', [/^spfile\s+string\s+\/u01\/app\/oracle\/product\/19c\/db$/m]),
  oracle('ch8-dbs', ORA, 'ls -l $ORACLE_HOME/dbs', [/spfileORCL\.ora$/m]),
  sql('ch8-creer-pfile', `CREATE PFILE='${SCRIPT_DIR}/initORCL.ora' FROM SPFILE;`, [/^File created\.$/m]),
  oracle('ch8-lire-pfile', ORA, `cat ${SCRIPT_DIR}/initORCL.ora`, [/^\*\.db_name='ORCL'$/m, /^\*\.open_cursors=300$/m]),
  sql('ch8-modifiable', `${PARAMETER_PAGE}\nSELECT name, issys_modifiable, isses_modifiable\nFROM v$parameter\nWHERE name IN ('open_cursors', 'processes', 'job_queue_processes', 'nls_date_format');`, [/^processes\s+FALSE\s+FALSE$/m, /^open_cursors\s+IMMEDIATE\s+FALSE$/m, /^nls_date_format\s+FALSE\s+TRUE$/m]),
  sql('ch8-both', "ALTER SYSTEM SET open_cursors = 500 COMMENT = 'logiciel de caisse' SCOPE = BOTH;\nSHOW PARAMETER open_cursors", [/^System altered\.$/m, /^open_cursors\s+integer\s+500$/m]),
  sql('ch8-memory', 'ALTER SYSTEM SET job_queue_processes = 20 SCOPE = MEMORY;\nSHOW PARAMETER job_queue_processes', [/^System altered\.$/m, /^job_queue_processes\s+integer\s+20$/m]),
  sql('ch8-deux-verites', `${PARAMETER_PAGE}\nCOLUMN en_memoire FORMAT a12\nCOLUMN dans_le_fichier FORMAT a16\nSELECT p.name, p.value AS en_memoire, s.value AS dans_le_fichier\nFROM v$parameter p JOIN v$spparameter s ON s.name = p.name\nWHERE p.name IN ('open_cursors', 'job_queue_processes');`, [/^open_cursors\s+500\s+500$/m, /^job_queue_processes\s+20\s*$/m]),
  sql('ch8-statique-refus', 'ALTER SYSTEM SET processes = 400;', [/^ORA-02095: specified initialization parameter cannot be modified$/m]),
  sql('ch8-statique-spfile', 'ALTER SYSTEM SET processes = 400 SCOPE = SPFILE;\nSHOW PARAMETER processes', [/^System altered\.$/m, /^processes\s+integer\s+3\d\d$/m]),
  sql('ch8-redemarrer', 'SHUTDOWN IMMEDIATE\nSTARTUP\nSHOW PARAMETER processes\nSHOW PARAMETER open_cursors', [/^processes\s+integer\s+400$/m, /^job_queue_processes\s+integer\s+[^2]\d*$/m, /^open_cursors\s+integer\s+500$/m]),
  sql('ch8-session', "SELECT SYSDATE FROM dual;\nALTER SESSION SET nls_date_format = 'DD/MM/YYYY HH24:MI';\nSELECT SYSDATE FROM dual;", [/^\d\d-DEC-26$/m, /^Session altered\.$/m, /^\d\d\/12\/2026 \d\d:\d\d$/m]),
  sql('ch8-session-suivante', 'SELECT SYSDATE FROM dual;', [/^\d\d-DEC-26$/m]),
  sql('ch8-valeur-interdite', 'ALTER SYSTEM SET cursor_sharing = peutetre;', [/^ORA-00096: invalid value PEUTETRE for parameter cursor_sharing, must be from$/m]),
  sql('ch8-valeurs-permises', `${WIDE_PAGE}\nCOLUMN value FORMAT a10\nCOLUMN isdefault FORMAT a9\nSELECT ordinal, value, isdefault FROM v$parameter_valid_values WHERE name = 'cursor_sharing';`, [/^\s+\d\s+EXACT\s+TRUE$/m]),
  sql('ch8-reset', `ALTER SYSTEM RESET open_cursors SCOPE = SPFILE;\n${PARAMETER_PAGE}\nSELECT name, value, isspecified FROM v$spparameter WHERE name = 'open_cursors';`, [/^System altered\.$/m, /^open_cursors\s+FALSE$/m]),
  sql('ch8-gaffe', 'ALTER SYSTEM SET sga_max_size = 1G SCOPE = SPFILE;\nALTER SYSTEM SET sga_target = 8G SCOPE = SPFILE;\nSHUTDOWN IMMEDIATE\nSTARTUP', [/^ORA-00823: Specified value of sga_target greater than sga_max_size$/m, /^ORA-01078: failure in processing system parameters$/m]),
  sql('ch8-reparer-pfile', `CREATE PFILE='${SCRIPT_DIR}/reparation.ora' FROM SPFILE;`, [/^File created\.$/m]),
  oracle('ch8-corriger', ORA, `grep '^[*].sga' ${SCRIPT_DIR}/reparation.ora\nsed -i '/[*].sga_max_size/d; s/[*].sga_target=.*/*.sga_target=512M/' ${SCRIPT_DIR}/reparation.ora\ngrep '^[*].sga' ${SCRIPT_DIR}/reparation.ora`, [/^\S*\*\.sga\S*_max_size=1073741824$/m, /^\S*\*\.sga\S*_target=512M$/m]),
  sql('ch8-remonter-spfile', `CREATE SPFILE FROM PFILE='${SCRIPT_DIR}/reparation.ora';\nSTARTUP\nSHOW PARAMETER sga_target`, [/^File created\.$/m, /^Database opened\.$/m, /^sga_target\s+big integer\s+512M$/m]),
  sql('ch8-tp-lire', `${PARAMETER_PAGE}\nSELECT name, value, issys_modifiable FROM v$parameter WHERE name = 'undo_retention';`, [/^undo_retention\s+900\s+IMMEDIATE$/m]),
  sql('ch8-tp-changer', `ALTER SYSTEM SET undo_retention = 3600 COMMENT = 'corrections de la reception' SCOPE = BOTH;`, [/^System altered\.$/m]),
  sql('ch8-tp-verifier', `${WIDE_PAGE}\nCOLUMN name FORMAT a15\nCOLUMN value FORMAT a8\nCOLUMN update_comment FORMAT a30\nSELECT name, value, update_comment FROM v$spparameter WHERE name = 'undo_retention';`, [/^undo_retention\s+3600\s+corrections de la reception$/m]),

  sql('ch9-tablespaces', `${WIDE_PAGE}\nCOLUMN tablespace_name FORMAT a14\nSELECT tablespace_name, contents, status, extent_management, segment_space_management\nFROM dba_tablespaces;`, [/^SYSTEM\s+PERMANENT\s+ONLINE\s+LOCAL\s+MANUAL$/m, /^HOTEL_DATA\s+PERMANENT\s+ONLINE\s+LOCAL\s+AUTO$/m, /^UNDOTBS1\s+UNDO/m, /^TEMP\s+TEMPORARY/m]),
  sql('ch9-fichiers', `${FILE_PAGE}\nSELECT file_id, tablespace_name, file_name, bytes/1024/1024 AS mo, autoextensible, maxbytes/1024/1024 AS max_mo\nFROM dba_data_files ORDER BY file_id;`, [/HOTEL_DATA\s+\S+hotel01\.dbf\s+20 NO\s+0$/m]),
  sql('ch9-temp', `${FILE_PAGE}\nSELECT file_id, tablespace_name, file_name, bytes/1024/1024 AS mo FROM dba_temp_files;`, [/TEMP\s+\S+temp01\.dbf/m]),
  sql('ch9-place', `${WIDE_PAGE}\nCOLUMN tablespace_name FORMAT a14\nSELECT d.tablespace_name, d.mo AS taille_mo, ROUND(f.mo, 1) AS libre_mo\nFROM (SELECT tablespace_name, SUM(bytes)/1024/1024 AS mo FROM dba_data_files GROUP BY tablespace_name) d\nLEFT JOIN (SELECT tablespace_name, SUM(bytes)/1024/1024 AS mo FROM dba_free_space GROUP BY tablespace_name) f\nON f.tablespace_name = d.tablespace_name\nORDER BY d.tablespace_name;`, [/^HOTEL_DATA\s+20\s+\d/m]),
  sql('ch9-creer', `CREATE TABLESPACE hotel_index\n  DATAFILE '${DATA}/hotel_index01.dbf' SIZE 10M\n  AUTOEXTEND ON NEXT 5M MAXSIZE 50M;`, [/^Tablespace created\.$/m]),
  oracle('ch9-ls', ORA, `ls -lh ${DATA}`, [/hotel_index01\.dbf$/m]),
  sql('ch9-agrandir', `ALTER DATABASE DATAFILE '${DATA}/hotel01.dbf' RESIZE 40M;`, [/^Database altered\.$/m]),
  sql('ch9-ajouter', `ALTER TABLESPACE hotel_data ADD DATAFILE '${DATA}/hotel02.dbf' SIZE 20M\n  AUTOEXTEND ON NEXT 10M MAXSIZE 200M;`, [/^Tablespace altered\.$/m]),
  sql('ch9-deux-fichiers', `${FILE_PAGE}\nSELECT file_id, file_name, bytes/1024/1024 AS mo, autoextensible, maxbytes/1024/1024 AS max_mo\nFROM dba_data_files WHERE tablespace_name = 'HOTEL_DATA';`, [/hotel01\.dbf\s+40 NO\s+0$/m, /hotel02\.dbf\s+20 YES\s+200$/m]),
  sql('ch9-plein', `CREATE TABLESPACE placard DATAFILE '${DATA}/placard01.dbf' SIZE 2M;\nCREATE TABLE hotel.objets_trouves (id NUMBER, description VARCHAR2(200)) TABLESPACE placard;\nALTER USER hotel QUOTA UNLIMITED ON placard;\nINSERT INTO hotel.objets_trouves\nSELECT LEVEL, RPAD('parapluie noir', 200, '.') FROM dual CONNECT BY LEVEL <= 20000;`, [/^ORA-01653: unable to extend table HOTEL\.OBJETS_TROUVES by \d+ in tablespace$/m]),
  sql('ch9-autoextend', `ALTER DATABASE DATAFILE '${DATA}/placard01.dbf' AUTOEXTEND ON NEXT 1M MAXSIZE 20M;\nINSERT INTO hotel.objets_trouves\nSELECT LEVEL, RPAD('parapluie noir', 200, '.') FROM dual CONNECT BY LEVEL <= 20000;\nCOMMIT;`, [/^Database altered\.$/m, /^20000 rows created\.$/m, /^Commit complete\.$/m]),
  sql('ch9-quota-refus', 'GRANT CREATE TABLE TO karim;\nCONNECT karim/karim\nCREATE TABLE pense_bete (note VARCHAR2(100)) TABLESPACE hotel_data;\nINSERT INTO pense_bete VALUES (\'rappeler le plombier\');', [/^ORA-01950: no privileges on tablespace 'HOTEL_DATA'$/m]),
  sql('ch9-quota', "ALTER USER karim QUOTA 5M ON hotel_data;\nCONNECT karim/karim\nINSERT INTO pense_bete VALUES ('rappeler le plombier');\nCOMMIT;\nCOLUMN tablespace_name FORMAT a14\nSELECT tablespace_name, bytes, max_bytes FROM user_ts_quotas;", [/^1 row created\.$/m, /^HOTEL_DATA\s+65536\s+5242880$/m]),
  sql('ch9-defaut', `${WIDE_PAGE}\nCOLUMN property_name FORMAT a28\nCOLUMN property_value FORMAT a14\nSELECT property_name, property_value FROM database_properties WHERE property_name LIKE 'DEFAULT%TABLESPACE';\nCOLUMN username FORMAT a10\nCOLUMN default_tablespace FORMAT a18\nCOLUMN temporary_tablespace FORMAT a20\nSELECT username, default_tablespace, temporary_tablespace FROM dba_users WHERE username IN ('HOTEL', 'KARIM');`, [/^DEFAULT_PERMANENT_TABLESPACE\s+USERS$/m, /^KARIM\s+USERS\s+TEMP$/m]),
  sql('ch9-deplacer', `ALTER DATABASE MOVE DATAFILE '${DATA}/placard01.dbf' TO '${DATA}/objets_trouves01.dbf';`, [/^Database altered\.$/m]),
  sql('ch9-hors-ligne', "ALTER TABLESPACE placard OFFLINE;\nSELECT COUNT(*) FROM hotel.objets_trouves;\nALTER TABLESPACE placard ONLINE;\nSELECT COUNT(*) FROM hotel.objets_trouves;", [/^ORA-00376: file \d+ cannot be read at this time$/m, /^\s+20000$/m]),
  sql('ch9-supprimer', 'DROP TABLESPACE placard;\nDROP TABLESPACE placard INCLUDING CONTENTS AND DATAFILES;', [/^ORA-01549: tablespace not empty, use INCLUDING CONTENTS option$/m, /^Tablespace dropped\.$/m]),
  oracle('ch9-ls-apres', ORA, `ls ${DATA}`, [/^hotel02\.dbf$|hotel02\.dbf/m], { forbids: [/objets_trouves/] }),
  sql('ch9-exo-creer', `CREATE TABLESPACE hotel_factures\n  DATAFILE '${DATA}/factures01.dbf' SIZE 5M AUTOEXTEND ON NEXT 5M MAXSIZE 30M;\nALTER USER hotel QUOTA UNLIMITED ON hotel_factures;\nALTER TABLE hotel.factures MOVE TABLESPACE hotel_factures;`, [/^Tablespace created\.$/m, /^Table altered\.$/m]),
  sql('ch9-exo-index', `${WIDE_PAGE}\nCOLUMN index_name FORMAT a14\nCOLUMN tablespace_name FORMAT a14\nSELECT index_name, tablespace_name, status FROM dba_indexes WHERE owner = 'HOTEL' AND table_name = 'FACTURES';`, [/^SYS_C\d+\s+HOTEL_DATA\s+UNUSABLE$/m]),

  sql('ch10-segments', `${SEGMENT_PAGE}\nSELECT segment_name, segment_type, tablespace_name, extents, blocks, bytes/1024 AS ko\nFROM dba_segments WHERE owner = 'HOTEL' ORDER BY segment_type DESC, segment_name;`, [/^CHAMBRES\s+TABLE\s+HOTEL_DATA\s+1\s+8\s+64$/m], NO_REFUSAL),
  sql('ch10-bloc', 'SHOW PARAMETER db_block_size', [/^db_block_size\s+integer\s+8192$/m]),
  sql('ch10-creer', `CREATE TABLE hotel.passages (\n  passage_id NUMBER,\n  porte      VARCHAR2(12),\n  badge      NUMBER,\n  instant    DATE,\n  note       VARCHAR2(60)\n) TABLESPACE hotel_data;\nSELECT segment_name, extents, blocks FROM dba_segments WHERE owner = 'HOTEL' AND segment_name = 'PASSAGES';`, [/^Table created\.$/m, /^no rows selected$/m]),
  sql('ch10-remplir', `INSERT INTO hotel.passages\nSELECT LEVEL, 'PORTE ' || MOD(LEVEL, 8), MOD(LEVEL, 40), DATE '2026-12-01' + LEVEL/1440, RPAD('passage', 50, '.')\nFROM dual CONNECT BY LEVEL <= 30000;\nCOMMIT;\n${SEGMENT_PAGE}\nSELECT segment_name, extents, blocks, bytes/1024 AS ko\nFROM dba_segments WHERE owner = 'HOTEL' AND segment_name = 'PASSAGES';`, [/^30000 rows created\.$/m, /^PASSAGES\s+18\s+384\s+3072$/m]),
  sql('ch10-extents', `${WIDE_PAGE}\nSELECT extent_id, file_id, block_id, blocks, bytes/1024 AS ko\nFROM dba_extents WHERE owner = 'HOTEL' AND segment_name = 'PASSAGES'\nORDER BY extent_id;`, [/^\s+0\s+\d+\s+\d+\s+8\s+64$/m, /^\s+17\s+\d+\s+\d+\s+128\s+1024$/m]),
  sql('ch10-rowid', `${WIDE_PAGE}\nSELECT ROWID, passage_id,\n       DBMS_ROWID.ROWID_BLOCK_NUMBER(ROWID) AS bloc,\n       DBMS_ROWID.ROWID_ROW_NUMBER(ROWID) AS place\nFROM hotel.passages WHERE passage_id IN (1, 2, 3, 20000);`, [/^\S{18}\s+1\s+\d+\s+0$/m, /^\S{18}\s+3\s+\d+\s+2$/m]),
  sql('ch10-gourmands', `${SEGMENT_PAGE}\nSELECT owner, segment_name, segment_type, bytes/1024/1024 AS mo\nFROM dba_segments WHERE tablespace_name LIKE 'HOTEL%'\nORDER BY bytes DESC FETCH FIRST 3 ROWS ONLY;`, [/^HOTEL\s+PASSAGES\s+TABLE\s+3$/m]),
  sql('ch10-mesure', MEASURE, [/^\s+\d{3}\s+consistent gets$/m]),
  sql('ch10-delete', `DELETE FROM hotel.passages WHERE passage_id > 1000;\nCOMMIT;\n${SEGMENT_PAGE}\nSELECT segment_name, extents, blocks, bytes/1024 AS ko\nFROM dba_segments WHERE owner = 'HOTEL' AND segment_name = 'PASSAGES';`, [/^29000 rows deleted\.$/m, /^PASSAGES\s+18\s+384\s+3072$/m]),
  sql('ch10-mesure-delete', MEASURE, [/^\s+\d{3}\s+consistent gets$/m]),
  sql('ch10-shrink-refus', 'ALTER TABLE hotel.passages SHRINK SPACE;', [/^ORA-10636: ROW MOVEMENT is not enabled$/m]),
  sql('ch10-shrink', `ALTER TABLE hotel.passages ENABLE ROW MOVEMENT;\nALTER TABLE hotel.passages SHRINK SPACE;\n${SEGMENT_PAGE}\nSELECT segment_name, extents, blocks, bytes/1024 AS ko\nFROM dba_segments WHERE owner = 'HOTEL' AND segment_name = 'PASSAGES';`, [/^PASSAGES\s+2\s+16\s+128$/m]),
  sql('ch10-mesure-shrink', MEASURE, [/^\s+\d{2}\s+consistent gets$/m]),
  sql('ch10-move', `ALTER USER hotel QUOTA UNLIMITED ON hotel_index;\nCREATE INDEX hotel.passages_badge ON hotel.passages (badge) TABLESPACE hotel_index;\nALTER TABLE hotel.passages MOVE;\n${WIDE_PAGE}\nCOLUMN index_name FORMAT a16\nSELECT index_name, status FROM dba_indexes WHERE owner = 'HOTEL' AND table_name = 'PASSAGES';`, [/^PASSAGES_BADGE\s+UNUSABLE$/m]),
  sql('ch10-facture-refusee', "INSERT INTO hotel.factures\nSELECT 9001, MIN(reservation_id), 68, 'N' FROM hotel.reservations;", [/^ORA-01502: index 'HOTEL\.SYS_C\d+' or partition of such index is in unusable( state)?$/m]),
  sql('ch10-rebuild', `ALTER INDEX hotel.passages_badge REBUILD;\n${WIDE_PAGE}\nCOLUMN index_name FORMAT a16\nSELECT index_name, status FROM dba_indexes WHERE owner = 'HOTEL' AND table_name = 'PASSAGES';`, [/^Index altered\.$/m, /^PASSAGES_BADGE\s+VALID$/m]),
  sql('ch10-move-online', `ALTER TABLE hotel.passages MOVE ONLINE;\n${WIDE_PAGE}\nCOLUMN index_name FORMAT a16\nSELECT index_name, status FROM dba_indexes WHERE owner = 'HOTEL' AND table_name = 'PASSAGES';`, [/^PASSAGES_BADGE\s+VALID$/m]),
  sql('ch10-truncate', `TRUNCATE TABLE hotel.passages;\nROLLBACK;\nSELECT COUNT(*) FROM hotel.passages;\n${SEGMENT_PAGE}\nSELECT segment_name, extents, blocks, bytes/1024 AS ko\nFROM dba_segments WHERE owner = 'HOTEL' AND segment_name LIKE 'PASSAGES%';`, [/^Table truncated\.$/m, /^PASSAGES\s+1\s+8\s+64$/m]),
  sql('ch10-exo-taille', `SELECT segment_type, COUNT(*) AS nombre, SUM(bytes)/1024 AS ko\nFROM dba_segments WHERE owner = 'HOTEL' GROUP BY segment_type;`, [/^TABLE\s+\d+\s+\d+$/m]),
  sql('ch10-exo-ecrire', `${WIDE_PAGE}\nCOLUMN instruction FORMAT a60\nSELECT 'ALTER INDEX ' || owner || '.' || index_name || ' REBUILD;' AS instruction\nFROM dba_indexes WHERE status = 'UNUSABLE' AND owner = 'HOTEL';`, [/^ALTER INDEX HOTEL\.SYS_C\d+ REBUILD;$/m], { capture: { INDEX_FACTURES: /HOTEL\.(SYS_C\d+) REBUILD/ } }),
  sql('ch10-exo-reconstruire', `ALTER INDEX hotel.$INDEX_FACTURES REBUILD TABLESPACE hotel_index;\nSELECT COUNT(*) AS inutilisables FROM dba_indexes WHERE owner = 'HOTEL' AND status = 'UNUSABLE';`, [/^Index altered\.$/m, /^\s+0$/m]),

  sql('ch11-undo', `${WIDE_PAGE}\nSELECT tablespace_name, contents, retention FROM dba_tablespaces WHERE contents = 'UNDO';\nSHOW PARAMETER undo`, [/^UNDOTBS1\s+UNDO\s+NOGUARANTEE$/m, /^undo_retention\s+integer\s+3600$/m]),
  sql('ch11-transaction', `UPDATE hotel.chambres SET prix_nuit = 0 WHERE chambre_id = 101;\nSELECT status, used_ublk, used_urec FROM v$transaction;\nSELECT chambre_id, prix_nuit FROM hotel.chambres WHERE chambre_id = 101;\nROLLBACK;\nSELECT chambre_id, prix_nuit FROM hotel.chambres WHERE chambre_id = 101;\nSELECT COUNT(*) FROM v$transaction;`, [/^ACTIVE\s+1\s+1$/m, /^\s+101\s+0$/m, /^\s+101\s+[1-9]\d*$/m, /^\s+0$/m]),
  sql('ch11-gaffe', 'UPDATE hotel.chambres SET prix_nuit = 0;\nCOMMIT;\nROLLBACK;\nSELECT chambre_id, prix_nuit FROM hotel.chambres ORDER BY chambre_id;', [/^8 rows updated\.$/m, /^\s+101\s+0$/m], { advanceMs: 600_000 }),
  sql('ch11-passe', `SELECT chambre_id, prix_nuit FROM hotel.chambres\nAS OF TIMESTAMP SYSTIMESTAMP - INTERVAL '15' MINUTE\nORDER BY chambre_id;`, [/^\s+101\s+[1-9]\d*$/m]),
  sql('ch11-reparer', `UPDATE hotel.chambres c SET prix_nuit = (\n  SELECT a.prix_nuit FROM hotel.chambres AS OF TIMESTAMP SYSTIMESTAMP - INTERVAL '15' MINUTE a\n  WHERE a.chambre_id = c.chambre_id);\nCOMMIT;\nSELECT chambre_id, prix_nuit FROM hotel.chambres ORDER BY chambre_id;`, [/^8 rows updated\.$/m, /^\s+101\s+[1-9]\d*$/m]),
  sql('ch11-temp', `${WIDE_PAGE}\nCOLUMN tablespace_name FORMAT a14\nSELECT tablespace_name, tablespace_size/1024/1024 AS taille_mo, free_space/1024/1024 AS libre_mo\nFROM dba_temp_free_space;`, [/^TEMP\s+\d+\s+\d+$/m]),
  sql('ch11-tris', `COLUMN name FORMAT a16\nSELECT name, value FROM v$sysstat WHERE name IN ('sorts (memory)', 'sorts (disk)');`, [/^sorts \(disk\)\s+0$/m]),
  sql('ch11-journaux', `${WIDE_PAGE}\nSELECT group#, sequence#, bytes/1024/1024 AS mo, members, status FROM v$log ORDER BY group#;\nCOLUMN member FORMAT a46\nSELECT group#, member FROM v$logfile ORDER BY group#;`, [/^\s+\d\s+\d+\s+50\s+1\s+CURRENT$/m, /redo01\.log$/m]),
  sql('ch11-switch', 'ALTER SYSTEM SWITCH LOGFILE;\nSELECT group#, sequence#, status FROM v$log ORDER BY group#;', [/^System altered\.$/m, /ACTIVE$/m, /CURRENT$/m]),
  sql('ch11-checkpoint', 'ALTER SYSTEM CHECKPOINT;\nSELECT group#, sequence#, status FROM v$log ORDER BY group#;', [/^System altered\.$/m, /INACTIVE$/m], { forbids: [/ ACTIVE$/m] }),
  sql('ch11-ajouter-groupe', `ALTER DATABASE ADD LOGFILE GROUP 4 ('${DATA}/redo04.log') SIZE 50M;\nSELECT group#, sequence#, members, status FROM v$log ORDER BY group#;`, [/^Database altered\.$/m, /^\s+4\s+0\s+1\s+UNUSED$/m]),
  sql('ch11-supprimer-courant', "COLUMN g NEW_VALUE g NOPRINT\nSELECT group# AS g FROM v$log WHERE status = 'CURRENT';\nSET VERIFY OFF\nALTER DATABASE DROP LOGFILE GROUP &g;", [/^ORA-01623: log \d is current log for instance ORCL \(thread 1\) - cannot drop$/m]),
  sql('ch11-exo-lire', 'SELECT group#, members FROM v$log ORDER BY group#;', [/^\s+1\s+1$/m]),
  sql('ch11-exo-membres', `ALTER DATABASE ADD LOGFILE MEMBER '${RECOVERY}/redo01b.log' TO GROUP 1;\nALTER DATABASE ADD LOGFILE MEMBER '${RECOVERY}/redo02b.log' TO GROUP 2;\nALTER DATABASE ADD LOGFILE MEMBER '${RECOVERY}/redo03b.log' TO GROUP 3;\nALTER DATABASE ADD LOGFILE MEMBER '${RECOVERY}/redo04b.log' TO GROUP 4;`, [/^Database altered\.$/m], NO_REFUSAL),
  sql('ch11-exo-verifier', `SELECT group#, members FROM v$log ORDER BY group#;\n${WIDE_PAGE}\nCOLUMN member FORMAT a56\nSELECT group#, member FROM v$logfile ORDER BY group#, member;`, [/^\s+4\s+2$/m, /redo04b\.log$/m]),
];

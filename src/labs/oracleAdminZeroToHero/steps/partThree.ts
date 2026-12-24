import type { TutorialStep } from '@/labs/tutorial/engine';
import { oracleStepBuilders } from '@/labs/tutorial/oracleSteps';
import { HOSTS } from '../plan';

const { oracle, sql } = oracleStepBuilders(HOSTS.oracle.device);

const ORA = HOSTS.oracle.device;
const WIDE_PAGE = 'SET LINESIZE 100 PAGESIZE 50';
const NO_REFUSAL = { forbids: [/ORA-\d|SP2-\d/] };
const READS_ONLY = { shows: [/SELECT|consistent gets|physical reads/] };
const plan = (query: string): string => `SET LINESIZE 110 PAGESIZE 50\nEXPLAIN PLAN FOR ${query};\nSELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);`;
const STATS_PAGE = `${WIDE_PAGE}\nCOLUMN table_name FORMAT a14\nCOLUMN column_name FORMAT a12`;
const measure = (query: string): string => `SET AUTOTRACE TRACEONLY STATISTICS\n${query}`;

export const PART_THREE_STEPS: readonly TutorialStep[] = [

  sql('ch17-table', "ALTER DATABASE DATAFILE '/u01/app/oracle/oradata/ORCL/hotel01.dbf'\n  AUTOEXTEND ON NEXT 10M MAXSIZE 500M;\nCREATE TABLE hotel.sejours (\n  sejour_id  NUMBER CONSTRAINT sejours_pk PRIMARY KEY,\n  client_id  NUMBER NOT NULL,\n  chambre_id NUMBER NOT NULL,\n  arrivee    DATE NOT NULL,\n  nuits      NUMBER,\n  pays       VARCHAR2(20),\n  remarque   VARCHAR2(80)\n);\nINSERT INTO hotel.sejours\nSELECT LEVEL, MOD(LEVEL * 7919, 5000) + 1, 101 + MOD(LEVEL, 8), DATE '2016-01-01' + MOD(LEVEL, 3600), 1 + MOD(LEVEL, 7),\n       DECODE(MOD(LEVEL, 10), 0, 'Italie', 1, 'Belgique', 'France'), RPAD('x', 60, 'x')\nFROM dual CONNECT BY LEVEL <= 60000;\nCOMMIT;\nEXEC DBMS_STATS.GATHER_TABLE_STATS('HOTEL', 'SEJOURS')", [/^60000 rows created\.$/m, /^PL\/SQL procedure successfully completed\.$/m], NO_REFUSAL),
  sql('ch17-sans-index', plan('SELECT * FROM hotel.sejours WHERE client_id = 1234'), [/TABLE ACCESS FULL\| SEJOURS/, /1 - filter\("CLIENT_ID"=1234\)/]),
  sql('ch17-lectures-avant', measure('SELECT * FROM hotel.sejours WHERE client_id = 1234;'), [/consistent gets/], READS_ONLY),
  sql('ch17-index', 'CREATE INDEX hotel.sejours_client ON hotel.sejours (client_id);', [/^Index created\.$/m]),
  sql('ch17-avec-index', plan('SELECT * FROM hotel.sejours WHERE client_id = 1234'), [/TABLE ACCESS BY INDEX ROWID BATCHED\| SEJOURS/, /INDEX RANGE SCAN\s+\| SEJOURS_CLIENT/, /2 - access\("CLIENT_ID"=1234\)/]),
  sql('ch17-lectures-apres', measure('SELECT * FROM hotel.sejours WHERE client_id = 1234;'), [/consistent gets/], READS_ONLY),
  sql('ch17-unique', plan('SELECT * FROM hotel.sejours WHERE sejour_id = 42'), [/INDEX UNIQUE SCAN\s+\| SEJOURS_PK/]),
  sql('ch17-pays', `CREATE INDEX hotel.sejours_pays ON hotel.sejours (pays);\n${plan("SELECT * FROM hotel.sejours WHERE pays = 'France'")}`, [/TABLE ACCESS FULL\| SEJOURS/]),
  sql('ch17-fonction', `CREATE INDEX hotel.sejours_arrivee ON hotel.sejours (arrivee);\n${plan("SELECT * FROM hotel.sejours WHERE TRUNC(arrivee) = DATE '2020-05-01'")}`, [/TABLE ACCESS FULL\| SEJOURS/, /TRUNC\(INTERNAL_FUNCTION\("ARRIVEE"\)\)/]),
  sql('ch17-intervalle', plan("SELECT * FROM hotel.sejours\n  WHERE arrivee >= DATE '2020-05-01' AND arrivee < DATE '2020-05-02'"), [/INDEX RANGE SCAN\s+\| SEJOURS_ARRIVEE/]),
  sql('ch17-compter', plan('SELECT COUNT(*) FROM hotel.sejours WHERE client_id = 1234'), [/SORT AGGREGATE/, /INDEX RANGE SCAN\s*\| SEJOURS_CLIENT/], { forbids: [/TABLE ACCESS/] }),
  sql('ch17-composite', `CREATE INDEX hotel.sejours_client_date ON hotel.sejours (client_id, arrivee);\n${plan('SELECT arrivee FROM hotel.sejours WHERE client_id = 1234 ORDER BY arrivee')}`, [/INDEX RANGE SCAN\s*\| SEJOURS_CLIENT_DATE/], { forbids: [/SORT ORDER BY/, /TABLE ACCESS/] }),
  sql('ch17-inventaire', `${WIDE_PAGE}\nCOLUMN index_name FORMAT a20\nCOLUMN uniqueness FORMAT a10\nSELECT index_name, uniqueness, distinct_keys, leaf_blocks, status, visibility\nFROM dba_indexes WHERE owner = 'HOTEL' AND table_name = 'SEJOURS' ORDER BY index_name;`, [/^SEJOURS_CLIENT\s+NONUNIQUE\s+5000/m, /^SEJOURS_PK\s+UNIQUE\s+60000/m]),
  sql('ch17-invisible', `ALTER INDEX hotel.sejours_client INVISIBLE;\n${plan('SELECT * FROM hotel.sejours WHERE client_id = 1234')}`, [/INDEX RANGE SCAN\s+\| SEJOURS_CLIENT_DATE/]),
  sql('ch17-menage', 'DROP INDEX hotel.sejours_client;\nDROP INDEX hotel.sejours_pays;', [/^Index dropped\.$/m], NO_REFUSAL),
  sql('ch17-exo-plan', plan("SELECT * FROM hotel.sejours WHERE chambre_id = 103 AND arrivee = DATE '2024-07-14'"), [/SEJOURS_ARRIVEE|TABLE ACCESS FULL/]),
  sql('ch17-exo-nom', `CREATE INDEX hotel.clients_nom ON hotel.clients (UPPER(nom));\nBEGIN\n  DBMS_STATS.GATHER_TABLE_STATS('HOTEL', 'CLIENTS');\nEND;\n/\n${WIDE_PAGE}\nCOLUMN index_name FORMAT a16\nCOLUMN index_type FORMAT a24\nCOLUMN column_expression FORMAT a16\nSELECT i.index_name, i.index_type, e.column_expression\nFROM dba_indexes i JOIN dba_ind_expressions e ON e.index_owner = i.owner AND e.index_name = i.index_name\nWHERE i.owner = 'HOTEL' AND i.table_name = 'CLIENTS';`, [/^CLIENTS_NOM\s+FUNCTION-BASED NORMAL\s+UPPER\("NOM"\)$/m]),

  sql('ch18-table', "CREATE TABLE hotel.dossiers (\n  dossier_id NUMBER CONSTRAINT dossiers_pk PRIMARY KEY,\n  client_id  NUMBER NOT NULL,\n  etat       VARCHAR2(10),\n  remarque   VARCHAR2(80)\n);\nINSERT INTO hotel.dossiers\nSELECT LEVEL, MOD(LEVEL * 7919, 5000) + 1, CASE WHEN LEVEL <= 30 THEN 'LITIGE' ELSE 'CLOS' END, RPAD('x', 60, 'x')\nFROM dual CONNECT BY LEVEL <= 60000;\nCOMMIT;\nCREATE INDEX hotel.dossiers_etat ON hotel.dossiers (etat);", [/^60000 rows created\.$/m, /^Index created\.$/m], NO_REFUSAL),
  sql('ch18-vide', `${STATS_PAGE}\nSELECT table_name, num_rows, blocks, last_analyzed, stale_stats\nFROM dba_tab_statistics WHERE owner = 'HOTEL' AND table_name = 'DOSSIERS';`, [/^DOSSIERS\s*$/m]),
  sql('ch18-sondage', plan("SELECT * FROM hotel.dossiers WHERE etat = 'LITIGE'"), [/dynamic statistics used: dynamic sampling \(level=2\)/, /INDEX RANGE SCAN\s+\| DOSSIERS_ETAT/]),
  sql('ch18-collecte', `BEGIN\n  DBMS_STATS.GATHER_TABLE_STATS('HOTEL', 'DOSSIERS', method_opt => 'FOR ALL COLUMNS SIZE 1');\nEND;\n/\n${STATS_PAGE}\nSELECT table_name, num_rows, blocks, stale_stats\nFROM dba_tab_statistics WHERE owner = 'HOTEL' AND table_name = 'DOSSIERS';\nSELECT column_name, num_distinct, num_nulls, histogram, num_buckets\nFROM dba_tab_col_statistics WHERE owner = 'HOTEL' AND table_name = 'DOSSIERS' ORDER BY column_name;`, [/^DOSSIERS\s+60000\s+\d+ NO$/m, /^ETAT\s+2\s+0 NONE\s+1$/m]),
  sql('ch18-trompe', plan("SELECT * FROM hotel.dossiers WHERE etat = 'LITIGE'"), [/TABLE ACCESS FULL\| DOSSIERS \| 30000/]),
  sql('ch18-histogramme', `BEGIN\n  DBMS_STATS.GATHER_TABLE_STATS('HOTEL', 'DOSSIERS', method_opt => 'FOR COLUMNS etat SIZE 254');\nEND;\n/\n${STATS_PAGE}\nSELECT column_name, num_distinct, histogram, num_buckets\nFROM dba_tab_col_statistics WHERE owner = 'HOTEL' AND table_name = 'DOSSIERS' AND column_name = 'ETAT';`, [/^ETAT\s+2 FREQUENCY\s+2$/m]),
  sql('ch18-juste', plan("SELECT * FROM hotel.dossiers WHERE etat = 'LITIGE'"), [/INDEX RANGE SCAN\s+\| DOSSIERS_ETAT/]),
  sql('ch18-perimees', `INSERT INTO hotel.dossiers\nSELECT 60000 + LEVEL, 1, 'CLOS', 'reprise' FROM dual CONNECT BY LEVEL <= 10000;\nCOMMIT;\nEXEC DBMS_STATS.FLUSH_DATABASE_MONITORING_INFO\n${STATS_PAGE}\nSELECT inserts, updates, deletes FROM dba_tab_modifications\nWHERE table_owner = 'HOTEL' AND table_name = 'DOSSIERS';\nSELECT num_rows, stale_stats FROM dba_tab_statistics\nWHERE owner = 'HOTEL' AND table_name = 'DOSSIERS';`, [/^\s+10000\s+0\s+0$/m, /^\s+60000 YES$/m]),
  sql('ch18-rafraichir', "EXEC DBMS_STATS.GATHER_TABLE_STATS('HOTEL', 'DOSSIERS')\nSELECT num_rows, stale_stats FROM dba_tab_statistics\nWHERE owner = 'HOTEL' AND table_name = 'DOSSIERS';", [/^\s+70000 NO$/m]),
  sql('ch18-verrouiller', "EXEC DBMS_STATS.LOCK_TABLE_STATS('HOTEL', 'DOSSIERS')\nEXEC DBMS_STATS.GATHER_TABLE_STATS('HOTEL', 'DOSSIERS')\nEXEC DBMS_STATS.UNLOCK_TABLE_STATS('HOTEL', 'DOSSIERS')", [/ORA-20005: object statistics are locked \(stattype = ALL\)/]),
  sql('ch18-verite', "SELECT COUNT(*) FROM hotel.dossiers WHERE etat = 'LITIGE';", [/^\s+30$/m]),
  sql('ch18-exo', `${STATS_PAGE}\nSELECT table_name, num_rows, last_analyzed, stale_stats FROM dba_tab_statistics\nWHERE owner = 'HOTEL' AND (stale_stats = 'YES' OR last_analyzed IS NULL) ORDER BY table_name;\nEXEC DBMS_STATS.GATHER_SCHEMA_STATS('HOTEL', options => 'GATHER AUTO')\nSELECT COUNT(*) AS restantes FROM dba_tab_statistics\nWHERE owner = 'HOTEL' AND (stale_stats = 'YES' OR last_analyzed IS NULL);`, [/^\s+0$/m]),

  sql('ch19-reglages', `${WIDE_PAGE}\nCOLUMN name FORMAT a32\nCOLUMN value FORMAT a20\nSELECT name, value FROM v$parameter\nWHERE name IN ('control_management_pack_access', 'statistics_level') ORDER BY name;\nCOLUMN snap_interval FORMAT a20\nCOLUMN retention FORMAT a20\nSELECT snap_interval, retention FROM dba_hist_wr_control;`, [/^control_management_pack_access\s+DIAGNOSTIC\+TUNING$/m, /^\+00000 01:00:00\.0\s+\+00008 00:00:00\.0$/m]),
  sql('ch19-cumul', `${WIDE_PAGE}\nSELECT name, value FROM v$sysstat WHERE name = 'session logical reads';`, [/^session logical reads\s+\d+$/m]),
  sql('ch19-photo-un', 'EXEC DBMS_WORKLOAD_REPOSITORY.CREATE_SNAPSHOT', [/^PL\/SQL procedure successfully completed\.$/m], NO_REFUSAL),
  sql('ch19-charge', 'DECLARE\n  nuitees NUMBER;\nBEGIN\n  FOR passage IN 1 .. 100 LOOP\n    SELECT SUM(nuits) INTO nuitees FROM hotel.sejours WHERE chambre_id = 101 + MOD(passage, 8);\n  END LOOP;\nEND;\n/', [/^PL\/SQL procedure successfully completed\.$/m], NO_REFUSAL),
  sql('ch19-photo-deux', "EXEC DBMS_WORKLOAD_REPOSITORY.CREATE_SNAPSHOT\nSELECT * FROM (\n  SELECT snap_id, TO_CHAR(end_interval_time, 'DD/MM/YYYY HH24:MI') AS prise_le\n  FROM dba_hist_snapshot ORDER BY snap_id DESC\n) WHERE ROWNUM <= 2;", [/^\s+\d+ \d\d\/\d\d\/\d{4} \d\d:\d\d$/m], { capture: { SNAP: /^\s+(\d+) \d\d\/\d\d\/\d{4}/m } }),
  sql('ch19-difference', "SELECT snap_id, value AS compteur, value - LAG(value) OVER (ORDER BY snap_id) AS pendant\nFROM dba_hist_sysstat\nWHERE stat_name = 'session logical reads' AND snap_id >= $SNAP - 1 ORDER BY snap_id;", [/^\s+\d+\s+\d+\s+\d{5,}$/m]),
  sql('ch19-coupables', `${WIDE_PAGE}\nCOLUMN debut FORMAT a48\nSELECT * FROM (\n  SELECT q.sql_id, q.executions_delta AS fois, q.buffer_gets_delta AS blocs, TO_CHAR(SUBSTR(t.sql_text, 1, 48)) AS debut\n  FROM dba_hist_sqlstat q JOIN dba_hist_sqltext t ON t.dbid = q.dbid AND t.sql_id = q.sql_id\n  WHERE q.snap_id = $SNAP AND t.command_type = 3 ORDER BY q.buffer_gets_delta DESC\n) WHERE ROWNUM <= 5;`, [/^\w{13}\s+100\s+\d{5,} SELECT SUM\(NUITS\) FROM HOTEL\.SEJOURS/m], { capture: { SQLID: /^(\w{13})\s+100\s/m } }),
  sql('ch19-vsql', `${WIDE_PAGE}\nSELECT executions AS fois, buffer_gets AS blocs, ROUND(buffer_gets / executions) AS par_fois, rows_processed AS lignes\nFROM v$sql WHERE sql_id = '$SQLID';`, [/^\s+100\s+\d+\s+\d{3}\s+100$/m]),
  sql('ch19-garder', `EXEC DBMS_WORKLOAD_REPOSITORY.MODIFY_SNAPSHOT_SETTINGS(retention => 43200, interval => 30)\n${WIDE_PAGE}\nCOLUMN snap_interval FORMAT a20\nCOLUMN retention FORMAT a20\nSELECT snap_interval, retention FROM dba_hist_wr_control;`, [/^\+00000 00:30:00\.0\s+\+00030 00:00:00\.0$/m]),
  sql('ch19-exo-reference', `EXEC DBMS_WORKLOAD_REPOSITORY.CREATE_BASELINE($SNAP - 1, $SNAP, 'journee_normale')\nCOLUMN baseline_name FORMAT a24\nSELECT baseline_name, start_snap_id, end_snap_id FROM dba_hist_baseline\nWHERE baseline_name <> 'SYSTEM_MOVING_WINDOW';`, [/^journee_normale\s+\d+\s+\d+$/m]),

  oracle('ch20-dossier', ORA, 'mkdir -m 700 /u01/app/oracle/exports\nls -ld /u01/app/oracle/exports', [/^drwx------ .* oracle oinstall .*exports$/m]),
  sql('ch20-directory', "CREATE DIRECTORY hotel_exports AS '/u01/app/oracle/exports';\nGRANT READ, WRITE ON DIRECTORY hotel_exports TO hotel;", [/^Directory created\.$/m, /^Grant succeeded\.$/m]),
  oracle('ch20-estimer', ORA, 'expdp hotel/hotel directory=hotel_exports estimate_only=yes nologfile=yes', [/^Total estimation using BLOCKS method: /m, /successfully completed/], { shows: [/^\.  estimated|^Total|successfully completed/] }),
  oracle('ch20-exporter', ORA, 'expdp hotel/hotel directory=hotel_exports dumpfile=hotel.dmp logfile=hotel_exp.log', [/^\. \. exported "HOTEL"\."CLIENTS"\s+\S+ KB\s+6 rows$/m, /successfully completed/]),
  oracle('ch20-fichiers', ORA, 'ls -lh /u01/app/oracle/exports', [/hotel\.dmp$/m, /hotel_exp\.log$/m]),
  sql('ch20-accident', 'SELECT COUNT(*) FROM hotel.factures;\nDROP TABLE hotel.factures PURGE;\nSELECT COUNT(*) FROM hotel.factures;', [/^Table dropped\.$/m, /ORA-00942/]),
  oracle('ch20-importer', ORA, 'impdp hotel/hotel directory=hotel_exports dumpfile=hotel.dmp logfile=hotel_imp.log tables=factures', [/^\. \. imported "HOTEL"\."FACTURES"\s+\S+ KB\s+5 rows$/m, /successfully completed/]),
  sql('ch20-retour', 'SELECT COUNT(*) FROM hotel.factures;', [/^\s+5$/m]),
  oracle('ch20-existe', ORA, 'impdp hotel/hotel directory=hotel_exports dumpfile=hotel.dmp nologfile=yes tables=clients', [/ORA-39151/]),
  oracle('ch20-sqlfile', ORA, "impdp hotel/hotel directory=hotel_exports dumpfile=hotel.dmp nologfile=yes sqlfile=hotel.sql\ngrep -c 'CREATE TABLE' /u01/app/oracle/exports/hotel.sql", [/successfully completed/, /^\d+$/m], { shows: [/^Job|^\d+$/] }),
  sql('ch20-compte-ecole', 'CREATE USER ecole IDENTIFIED BY ardoise DEFAULT TABLESPACE hotel_data\n  QUOTA UNLIMITED ON hotel_data;\nGRANT CREATE SESSION, CREATE TABLE TO ecole;', [/^User created\.$/m, /^Grant succeeded\.$/m], NO_REFUSAL),
  oracle('ch20-copier', ORA, "impdp tom/tom directory=hotel_exports dumpfile=hotel.dmp logfile=ecole_imp.log remap_schema=hotel:ecole tables=hotel.chambres,hotel.sejours", [/^\. \. imported "ECOLE"\."CHAMBRES"/m]),
  sql('ch20-verifier', 'SELECT table_name FROM dba_tables WHERE owner = \'ECOLE\' ORDER BY table_name;\nSELECT COUNT(*) FROM ecole.sejours;', [/^CHAMBRES$/m, /^\s+60000$/m]),
  oracle('ch20-curieux', ORA, "strings /u01/app/oracle/exports/hotel.dmp | grep -c 'Anne Dupin'", [/^[1-9]\d*$/m]),
  oracle('ch20-menage', ORA, 'rm /u01/app/oracle/exports/hotel.dmp /u01/app/oracle/exports/hotel.sql\nls /u01/app/oracle/exports', [/hotel_exp\.log/, /ecole_imp\.log/], { forbids: [/hotel\.dmp$/m, /cannot/] }),
  oracle('ch20-exo', ORA, `cat > /home/oracle/semaine.par <<'FIN'\ndirectory=hotel_exports\ndumpfile=semaine.dmp\nlogfile=semaine.log\ntables=clients,reservations\nquery=reservations:"WHERE arrivee >= DATE '2026-12-28'"\nFIN\nexpdp hotel/hotel parfile=/home/oracle/semaine.par`, [/^\. \. exported "HOTEL"\."RESERVATIONS"\s+\S+ KB\s+[1-7] rows$/m, /successfully completed/]),
];

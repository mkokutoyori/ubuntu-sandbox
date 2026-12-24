import type { TutorialStep } from '@/labs/tutorial/engine';
import { oracleStepBuilders } from '@/labs/tutorial/oracleSteps';
import { HOSTS } from '../plan';

const { sql } = oracleStepBuilders(HOSTS.oracle.device);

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
];

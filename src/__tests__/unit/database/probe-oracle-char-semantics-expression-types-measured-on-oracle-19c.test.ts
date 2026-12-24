/*
 * Probe - the length semantics of a computed column whose operands are declared in characters (VARCHAR2(5 CHAR), CHAR(3 CHAR)),
 * measured on Oracle Database 19c Enterprise Edition 19.3.0.0.0 (container `o19c`, image doctorkirk/oracle-19c:19.3, AL32UTF8),
 * the release the simulator announces. Every expected line is a line of the captures t19l.out, t19m.out and t19n.out, read back
 * through USER_TAB_COLUMNS as name, type, DATA_LENGTH, CHAR_LENGTH and CHAR_USED, and the display through the SQL*Plus client.
 * The rules the captures show: a function that keeps its argument's length keeps its unit (UPPER, INITCAP, TRIM, REVERSE,
 * TRANSLATE, TO_CHAR, SUBSTR counted in characters); LPAD, RPAD, REPLACE, SOUNDEX and CAST give bytes; ||, CONCAT, NVL, NVL2,
 * COALESCE and GREATEST count in characters when one operand is in characters and no non-constant text operand is in bytes (a
 * literal, a number or a date does not decide, and counts its bytes as characters); CASE and DECODE take the unit of their first
 * branch, a set operator that of its last; a CASE whose conditions are constant, and a DECODE of constants, are folded to the branch
 * they select. DATA_LENGTH is the characters times 4, at most 4000 (2000 for CHAR).
 * Discriminated against the typer as it stood when the CHAR length semantics were merged into it (it counted every length in bytes,
 * took the left branch's unit nowhere, folded no constant condition, and TO_CLOB was typed but not evaluated, so a view reading it
 * over a non-empty table failed with ORA-00904): 82 of the 93 cases fall. Pass either way, 11: V5C and C3C (a column keeps its
 * declared type, witness), UP_V and LO_C (UPPER and LOWER already returned their argument's type), LP_V and CAST_V (byte results,
 * witnesses of the byte rule), MAX_V (MAX keeps its argument's type), CASE_BB (two byte columns, witness), CASE_C3, CASE_V and VMU8
 * (identical or single branches keep their type).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { OracleDatabase } from '@/database/oracle/OracleDatabase';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const TABLE = [
  'CREATE TABLE wc (v5c VARCHAR2(5 CHAR), c3c CHAR(3 CHAR), v5b VARCHAR2(5 BYTE), v10 VARCHAR2(10), n NUMBER, d DATE, v4c VARCHAR2(4 CHAR))',
  "INSERT INTO wc (v5c, c3c, v5b, v10) VALUES ('abc', 'ab', 'xy', 'hello')",
  'COMMIT',
];

const SHAPE = "column_name || ' ' || data_type || ' ' || data_length || ' ' || char_length || ' ' || NVL(char_used, '-')";

interface MeasuredView {
  readonly name: string;
  readonly select: string;
  readonly expected: readonly string[];
}

const VIEWS: readonly MeasuredView[] = [
  {
    name: 'VC',
    select: `SELECT v5c, c3c, UPPER(v5c) up_v, LOWER(c3c) lo_c, INITCAP(v5c) ic_v,
      v5c || 'x' cat_vx, c3c || c3c cat_cc, v5c || v5b cat_vb, v10 || v5c cat_bv,
      SUBSTR(v5c, 1, 2) sub_v, SUBSTR(v5c, 2) sub_v2, LPAD(v5c, 3) lp_v,
      TRIM(v5c) tr_v, RTRIM(c3c) rt_c, REPLACE(v5c, 'a', 'bb') rep_v, REVERSE(v5c) rev_v,
      NVL(v5c, 'x') nvl_v, NVL(v5c, v10) nvl_vb, NVL(v10, v5c) nvl_bv,
      CASE WHEN 1=1 THEN v5c ELSE 'abcdefg' END case_v, CASE WHEN 1=1 THEN v5c ELSE v10 END case_vb,
      DECODE(1, 1, v5c, 'z') dec_v, COALESCE(v5c, v5b) coal_v,
      TO_CHAR(v5c) tc_v, CAST(v5c AS VARCHAR2(8)) cast_v, TRANSLATE(v5c, 'a', 'b') trn_v,
      GREATEST(v5c, 'a') gr_v, MAX(v5c) OVER () max_v, REGEXP_SUBSTR(v5c, 'a') rx_v FROM wc`,
    expected: [
      'V5C VARCHAR2 20 5 C', 'C3C CHAR 12 3 C', 'UP_V VARCHAR2 20 5 C', 'LO_C CHAR 12 3 C', 'IC_V VARCHAR2 20 5 C',
      'CAT_VX VARCHAR2 24 6 C', 'CAT_CC CHAR 24 6 C', 'CAT_VB VARCHAR2 25 25 B', 'CAT_BV VARCHAR2 30 30 B',
      'SUB_V VARCHAR2 8 2 C', 'SUB_V2 VARCHAR2 16 4 C', 'LP_V VARCHAR2 12 12 B',
      'TR_V VARCHAR2 20 5 C', 'RT_C VARCHAR2 12 3 C', 'REP_V VARCHAR2 40 40 B', 'REV_V VARCHAR2 20 5 C',
      'NVL_V VARCHAR2 20 5 C', 'NVL_VB VARCHAR2 20 20 B', 'NVL_BV VARCHAR2 20 20 B',
      'CASE_V VARCHAR2 20 5 C', 'CASE_VB VARCHAR2 20 5 C', 'DEC_V VARCHAR2 20 5 C', 'COAL_V VARCHAR2 20 20 B',
      'TC_V VARCHAR2 20 5 C', 'CAST_V VARCHAR2 8 8 B', 'TRN_V VARCHAR2 20 5 C',
      'GR_V VARCHAR2 20 5 C', 'MAX_V VARCHAR2 20 5 C', 'RX_V VARCHAR2 20 5 C',
    ],
  },
  {
    name: 'VM',
    select: `SELECT n || v5c cat_nv, v5c || n cat_vn, v5c || d cat_vd, v5c || v5c cat_vv, c3c || 'ab' cat_cl, 'ab' || v5c cat_lv,
      v5c || UPPER('xy') cat_vf, CONCAT(v5c, 'x') cnc_vl, CONCAT(v5c, v5b) cnc_vb, v5c || v4c cat_cc2,
      CASE WHEN 1=1 THEN v10 ELSE v5c END case_bv, CASE WHEN 1=1 THEN 'abcdefg' ELSE v5c END case_lv,
      CASE WHEN 1=1 THEN v5c ELSE v4c END case_cc, CASE WHEN 1=1 THEN v4c ELSE v5c END case_cc2,
      CASE WHEN 1=1 THEN v5b ELSE v10 END case_bb,
      NVL(v5c, v4c) nvl_cc, NVL(v4c, v5c) nvl_cc2, NVL('abcdefg', v5c) nvl_lv, NVL(v5c, 'abcdefghijklmnopqrstuvwxyz') nvl_vl,
      COALESCE(v5c, v4c) coal_cc, DECODE(1, 1, v5c, v10) dec_vb, DECODE(1, 1, v10, v5c) dec_bv,
      GREATEST(v5c, v10) gr_vb, NVL2(v5c, v4c, v5c) n2_cc,
      LPAD(v5c, 3, 'x') lp_v3, RPAD(v5c, 7) rp_v, LTRIM(v5c, 'a') lt_v, REGEXP_REPLACE(v5c, 'a', 'b') rr_v,
      UPPER(v5b) up_b, SUBSTR(c3c, 2) sub_c, TO_CHAR(c3c) tc_c, CAST(v5c AS CHAR(3 CHAR)) cast_cc, INITCAP(c3c) ic_c,
      SOUNDEX(v5c) sx_v, TO_CLOB(v5c) tcl_v FROM wc`,
    expected: [
      'CAT_NV VARCHAR2 180 45 C', 'CAT_VN VARCHAR2 180 45 C', 'CAT_VD VARCHAR2 92 23 C', 'CAT_VV VARCHAR2 40 10 C',
      'CAT_CL CHAR 20 5 C', 'CAT_LV VARCHAR2 28 7 C', 'CAT_VF VARCHAR2 28 7 C', 'CNC_VL VARCHAR2 24 6 C', 'CNC_VB VARCHAR2 25 25 B',
      'CAT_CC2 VARCHAR2 36 9 C', 'CASE_BV VARCHAR2 10 10 B', 'CASE_LV CHAR 7 7 B', 'CASE_CC VARCHAR2 20 5 C', 'CASE_CC2 VARCHAR2 16 4 C',
      'CASE_BB VARCHAR2 5 5 B', 'NVL_CC VARCHAR2 20 5 C', 'NVL_CC2 VARCHAR2 20 5 C', 'NVL_LV VARCHAR2 28 7 C', 'NVL_VL VARCHAR2 104 26 C',
      'COAL_CC VARCHAR2 20 5 C', 'DEC_VB VARCHAR2 20 5 C', 'DEC_BV VARCHAR2 10 10 B', 'GR_VB VARCHAR2 20 20 B', 'N2_CC VARCHAR2 20 5 C',
      'LP_V3 VARCHAR2 12 12 B', 'RP_V VARCHAR2 28 28 B', 'LT_V VARCHAR2 20 5 C', 'RR_V VARCHAR2 4000 4000 C',
      'UP_B VARCHAR2 5 5 B', 'SUB_C VARCHAR2 8 2 C', 'TC_C CHAR 12 3 C', 'CAST_CC CHAR 12 3 C', 'IC_C VARCHAR2 12 3 C',
      'SX_V VARCHAR2 4 4 B', 'TCL_V CLOB 32765 0 -',
    ],
  },
  {
    name: 'VN2',
    select: `SELECT CASE WHEN v10 = 'x' THEN v5c ELSE 'abcdefg' END case_vl, CASE WHEN v10 = 'x' THEN 'abcdefg' ELSE v5c END case_lv,
      CASE WHEN v10 = 'x' THEN v5c ELSE v10 END case_vb, CASE WHEN v10 = 'x' THEN v10 ELSE v5c END case_bv,
      CASE WHEN v10 = 'x' THEN v5c ELSE v4c END case_cc, CASE WHEN v10 = 'x' THEN v4c ELSE v5c END case_cc2,
      CASE WHEN v10 = 'x' THEN v5b ELSE v10 END case_bb, CASE WHEN v10 = 'x' THEN c3c ELSE c3c END case_c3,
      CASE WHEN v10 = 'x' THEN c3c ELSE 'abc' END case_c3l, CASE WHEN v10 = 'x' THEN v5c END case_v,
      DECODE(v10, 'x', v5c, 'z') dec_vl, DECODE(v10, 'x', v5c, v10) dec_vb, DECODE(v10, 'x', v10, v5c) dec_bv, DECODE(v10, 'x', v5c, v4c) dec_cc,
      DECODE(v10, 'x', 'abcdefg', v5c) dec_lv, DECODE(v10, 'x', c3c, c3c) dec_c3 FROM wc`,
    expected: [
      'CASE_VL VARCHAR2 28 7 C', 'CASE_LV VARCHAR2 20 20 B', 'CASE_VB VARCHAR2 40 10 C', 'CASE_BV VARCHAR2 20 20 B',
      'CASE_CC VARCHAR2 20 5 C', 'CASE_CC2 VARCHAR2 20 5 C', 'CASE_BB VARCHAR2 10 10 B', 'CASE_C3 CHAR 12 3 C',
      'CASE_C3L VARCHAR2 12 3 C', 'CASE_V VARCHAR2 20 5 C',
      'DEC_VL VARCHAR2 20 5 C', 'DEC_VB VARCHAR2 40 10 C', 'DEC_BV VARCHAR2 20 20 B', 'DEC_CC VARCHAR2 20 5 C',
      'DEC_LV VARCHAR2 20 20 B', 'DEC_C3 VARCHAR2 12 3 C',
    ],
  },
];

const SET_VIEWS: readonly (readonly [string, string, string])[] = [
  ['VCU', 'SELECT v5c FROM wc UNION ALL SELECT v10 FROM wc', 'V5C VARCHAR2 20 20 B'],
  ['VCU2', 'SELECT v10 FROM wc UNION ALL SELECT v5c FROM wc', 'V10 VARCHAR2 40 10 C'],
  ['VCU3', 'SELECT v5c FROM wc UNION ALL SELECT c3c FROM wc', 'V5C VARCHAR2 20 5 C'],
  ['VMU1', "SELECT v5c x FROM wc UNION ALL SELECT 'abcdefghij' FROM dual", 'X VARCHAR2 20 20 B'],
  ['VMU2', "SELECT 'abcdefghij' x FROM dual UNION ALL SELECT v5c FROM wc", 'X VARCHAR2 40 10 C'],
  ['VMU3', 'SELECT v5c x FROM wc UNION ALL SELECT v4c FROM wc', 'X VARCHAR2 20 5 C'],
  ['VMU4', 'SELECT v4c x FROM wc UNION ALL SELECT v5c FROM wc', 'X VARCHAR2 20 5 C'],
  ['VMU5', 'SELECT v5b x FROM wc UNION ALL SELECT v10 FROM wc UNION ALL SELECT v5c FROM wc', 'X VARCHAR2 40 10 C'],
  ['VMU6', 'SELECT v5c x FROM wc UNION ALL SELECT v10 FROM wc UNION ALL SELECT v4c FROM wc', 'X VARCHAR2 40 10 C'],
  ['VMU7', 'SELECT v5c x FROM wc UNION SELECT v10 FROM wc', 'X VARCHAR2 20 20 B'],
  ['VMU8', 'SELECT c3c x FROM wc UNION ALL SELECT c3c FROM wc', 'X CHAR 12 3 C'],
  ['VCL', "SELECT CAST('ab' AS VARCHAR2(4 CHAR)) castc FROM dual", 'CASTC VARCHAR2 16 4 C'],
];

const DISPLAY = ['V5C   UPPER C3C SU', '----- ----- --- --'];

let db: OracleDatabase;
let executor: ReturnType<OracleDatabase['connectAsSysdba']>['executor'];

function rowsOf(sql: string): string[] {
  return db.executeSql(executor, sql).rows.map(row => String(row[0]));
}

function created(sql: string): void {
  try {
    db.executeSql(executor, sql);
  } catch {
    return;
  }
}

beforeAll(() => {
  resetAllOracleInstances();
  db = new OracleDatabase();
  db.instance.startup();
  executor = db.connectAsSysdba().executor;
  for (const statement of TABLE) db.executeSql(executor, statement);
  for (const view of VIEWS) created(`CREATE OR REPLACE VIEW ${view.name.toLowerCase()} AS ${view.select}`);
  for (const [name, select] of SET_VIEWS) created(`CREATE OR REPLACE VIEW ${name.toLowerCase()} AS ${select}`);
});

describe('a column computed from operands declared in characters keeps or loses that unit as Oracle 19c does', () => {
  for (const view of VIEWS) {
    describe(view.name, () => {
      let columns: Map<string, string>;
      beforeAll(() => {
        columns = new Map(rowsOf(`SELECT ${SHAPE} FROM user_tab_columns WHERE table_name = '${view.name}' ORDER BY column_id`).map(line => [line.split(' ')[0], line]));
      });
      for (const line of view.expected) {
        it(line, () => {
          expect(columns.get(line.split(' ')[0])).toBe(line);
        });
      }
    });
  }
});

describe('a set operator takes the unit of its last branch', () => {
  for (const [name, , expected] of SET_VIEWS) {
    it(`${name}: ${expected}`, () => {
      expect(rowsOf(`SELECT ${SHAPE} FROM user_tab_columns WHERE table_name = '${name}' ORDER BY column_id`)).toEqual([expected]);
    });
  }
});

describe('SQL*Plus sizes a column declared in characters on its characters', () => {
  it('SELECT v5c, UPPER(v5c), c3c, SUBSTR(v5c, 1, 2) FROM wc', () => {
    resetAllOracleInstances();
    const shell = SqlPlusSubShell.create(new LinuxServer('linux-server', 'db', 100, 100), ['system/oracle']).subShell;
    for (const statement of TABLE) shell.processLine(`${statement};`);
    const output = shell.processLine('SELECT v5c, UPPER(v5c), c3c, SUBSTR(v5c, 1, 2) FROM wc;').output.map(line => line.trimEnd());
    const header = output.findIndex(line => line.startsWith('V5C'));
    expect(output.slice(header, header + 2)).toEqual(DISPLAY);
  });
});

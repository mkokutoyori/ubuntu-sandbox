/*
 * Probe - the declared type of the statistical and ordered-set aggregates, measured on Oracle Database 19c Enterprise Edition
 * 19.3.0.0.0 (container `o19c`, image doctorkirk/oracle-19c:19.3, AL32UTF8), the release the simulator announces. Every expected
 * line is a line of the capture t19o.out, read back through USER_TAB_COLUMNS as name, type, DATA_LENGTH, precision and scale.
 * VAR_*, STDDEV_*, COVAR_*, CORR and REGR_* take the numeric type of their arguments (BINARY_DOUBLE when one is), REGR_COUNT and
 * APPROX_COUNT_DISTINCT are NUMBER, STATS_MODE, PERCENTILE_CONT and PERCENTILE_DISC take the type of their argument or of their
 * ordered expression, a NUMBER losing its precision and scale (NUMBER(5,2) gives NUMBER).
 * Discriminated against the typer without these rules (every one fell to VARCHAR2(4000)): the 27 aggregate cases fall. The WITNESS,
 * a view of the same table reading NM and HD as declared, passes either way and proves the lab reads USER_TAB_COLUMNS.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { OracleDatabase } from '@/database/oracle/OracleDatabase';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const TABLE = 'CREATE TABLE ws (id NUMBER, nm VARCHAR2(10), sal NUMBER, n52 NUMBER(5,2), bd BINARY_DOUBLE, hd DATE)';

const VIEW = `CREATE OR REPLACE VIEW vs2 AS SELECT
  var_pop(sal) vp, var_samp(sal) vs, stddev_pop(sal) sp, stddev_samp(sal) ss, var_pop(bd) vp_bd, stddev_pop(n52) sp_52,
  covar_pop(sal, id) cp, covar_samp(sal, id) cs, corr(sal, id) co, corr(bd, id) co_bd, regr_slope(sal, id) rs, regr_intercept(sal, id) ri,
  regr_count(sal, id) rc, regr_r2(sal, id) r2, regr_avgx(sal, id) rax, regr_sxx(sal, id) rsx,
  approx_count_distinct(nm) acd, stats_mode(nm) sm_nm, stats_mode(n52) sm_52, stats_mode(hd) sm_hd,
  percentile_cont(0.5) within group (order by sal) pc, percentile_cont(0.5) within group (order by n52) pc_52, percentile_cont(0.5) within group (order by bd) pc_bd,
  percentile_disc(0.5) within group (order by n52) pd_52, percentile_disc(0.5) within group (order by nm) pd_nm, percentile_disc(0.5) within group (order by hd) pd_hd,
  percentile_cont(0.5) within group (order by hd) pc_hd
  FROM ws`;

const SHAPE = "column_name || ' ' || data_type || ' ' || data_length || ' ' || NVL(TO_CHAR(data_precision), '-') || ' ' || NVL(TO_CHAR(data_scale), '-')";

const EXPECTED = [
  'VP NUMBER 22 - -', 'VS NUMBER 22 - -', 'SP NUMBER 22 - -', 'SS NUMBER 22 - -', 'VP_BD BINARY_DOUBLE 8 - -', 'SP_52 NUMBER 22 - -',
  'CP NUMBER 22 - -', 'CS NUMBER 22 - -', 'CO NUMBER 22 - -', 'CO_BD BINARY_DOUBLE 8 - -', 'RS NUMBER 22 - -', 'RI NUMBER 22 - -',
  'RC NUMBER 22 - -', 'R2 NUMBER 22 - -', 'RAX NUMBER 22 - -', 'RSX NUMBER 22 - -',
  'ACD NUMBER 22 - -', 'SM_NM VARCHAR2 10 - -', 'SM_52 NUMBER 22 - -', 'SM_HD DATE 7 - -',
  'PC NUMBER 22 - -', 'PC_52 NUMBER 22 - -', 'PC_BD BINARY_DOUBLE 8 - -',
  'PD_52 NUMBER 22 - -', 'PD_NM VARCHAR2 10 - -', 'PD_HD DATE 7 - -', 'PC_HD DATE 7 - -',
];

let columns: Map<string, string>;
let witness: string[];

beforeAll(() => {
  resetAllOracleInstances();
  const db = new OracleDatabase();
  db.instance.startup();
  const executor = db.connectAsSysdba().executor;
  db.executeSql(executor, TABLE);
  db.executeSql(executor, VIEW);
  db.executeSql(executor, 'CREATE OR REPLACE VIEW vs0 AS SELECT nm, hd FROM ws');
  witness = db.executeSql(executor, `SELECT ${SHAPE} FROM user_tab_columns WHERE table_name = 'VS0' ORDER BY column_id`).rows.map(row => String(row[0]));
  const rows = db.executeSql(executor, `SELECT ${SHAPE} FROM user_tab_columns WHERE table_name = 'VS2' ORDER BY column_id`).rows;
  columns = new Map(rows.map(row => String(row[0])).map(line => [line.split(' ')[0], line]));
});

describe('a statistical or ordered-set aggregate has the type Oracle 19c gives it', () => {
  it('witness: a column read by a view keeps its declared type', () => {
    expect(witness).toEqual(['NM VARCHAR2 10 - -', 'HD DATE 7 - -']);
  });
  for (const line of EXPECTED) {
    it(line, () => {
      expect(columns.get(line.split(' ')[0])).toBe(line);
    });
  }
});

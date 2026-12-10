/*
 * Probe - the declared type of a SELECT expression and the number-to-text conversion, measured on Oracle Database 19c Enterprise Edition
 * 19.3.0.0.0 (container `o19c`, image doctorkirk/oracle-19c:19.3, non-CDB ORCL, AL32UTF8, NLS_LANG unset), the release the simulator
 * announces. Every expected line is a line of the captures t19.out, t19b.out, t19c.out, t19e.out, t19f.out, t19g.out, t19i.out, t19j.out and t19k.out.
 * A view column's type is read back through USER_TAB_COLUMNS, a display through the SQL*Plus client, a conversion through SELECT.
 * Before the fix, an expression in a SELECT list was typed VARCHAR2(4000) unless it was a literal or a date (expressionTextType,
 * temporalTypeOf, inferGroupedColumnType), so a view kept 4000 for UPPER(v20) and SQL*Plus sized every computed column on its data;
 * a set operator kept the left branch's type; TO_CHAR(number), || and the string functions converted with String(), so 0.5 read
 * '0.5' and 1e40 read '1e+40'; the V, TM, TM9 and TME number models raised ORA-01481, L/C/U printed '$' with no width, EEEE had one
 * blank too few and kept zeros under FM; UID was refused outside DUAL and REVERSE was unknown; CREATE VIEW ran its query and failed
 * on a data error (ORA-01722) where Oracle creates the view.
 * Discriminated with git stash of src/database: 267 of the 284 cases fall before the fix, 159 of them because CREATE VIEW of VX,
 * VN, VZ and VGX failed outright (a data error in CAST, UID, a TM model, REVERSE). Pass either way, 17: in VG, CNT, SUM_N, AVG_N and
 * CNT_D (inferGroupedColumnType typed COUNT, SUM and AVG as NUMBER), MIN_V20 and MAX_D (it copied the column of MIN and MAX) and
 * LISTAGG_FN (its old default, VARCHAR2(4000), is LISTAGG's measured type); VU3 (both branches are NUMBER); the three columns of
 * VTI (the old temporalTypeOf kept TIMESTAMP + INTERVAL a TIMESTAMP; they guard the new typing, which first made it a DATE); the
 * refusals of TMX and 9.9V9 (the old model refused every T and V); and four WITNESSES that the labs are sound: the plain models
 * 999.99, FM999, 0000, $999 and 9,999, and the client displays of COUNT(*)/MAX(N), 'x y z' and LEVEL/ROWNUM, sized on their data.
 * Not in the probe, recorded in TODO.md: ROWID, ORA_HASH, TO_NCHAR and NLS_UPPER (missing), the national types (NVARCHAR2 lengths
 * in characters), the metadata of an INTERVAL (ts - ts has data_length 24 and DAY(9)), '' typed CHAR(0) (the parser folds it to
 * NULL), and the conversions of 1/3, 2/3 and the 40-digit integers, which a double cannot carry.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { OracleDatabase } from '@/database/oracle/OracleDatabase';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const TABLE = [
  'CREATE TABLE w (v1 VARCHAR2(1), v4 VARCHAR2(4), v20 VARCHAR2(20), v100 VARCHAR2(100), c2 CHAR(2), n NUMBER, n52 NUMBER(5,2), d DATE, ts TIMESTAMP, tz TIMESTAMP WITH TIME ZONE, iym INTERVAL YEAR TO MONTH, ids INTERVAL DAY TO SECOND, r RAW(8), bf BINARY_FLOAT, bd BINARY_DOUBLE, fl FLOAT)',
  "INSERT INTO w (v1, v4, v20, v100, c2, n, n52, d, ts, tz, iym, ids, r, bf, bd, fl) VALUES ('a', 'abcd', 'twenty chars exactly', 'x', 'ab', 1, 123.45, DATE '2026-12-03', TIMESTAMP '2026-12-03 10:11:12.123456', TIMESTAMP '2026-12-03 10:11:12 +01:00', INTERVAL '1-2' YEAR TO MONTH, INTERVAL '3 04:05:06' DAY TO SECOND, HEXTORAW('DEADBEEF'), 1.5, 2.5, 1.5)",
  "INSERT INTO w (v1, n) VALUES ('b', -7)",
  'COMMIT',
];

const LONG = "column_name || ' ' || data_type || ' ' || data_length || ' ' || NVL(TO_CHAR(data_precision), '-') || ' ' || NVL(TO_CHAR(data_scale), '-') || ' ' || char_length || ' ' || NVL(char_used, '-')";
const SHORT = "column_name || ' ' || data_type || ' ' || data_length || ' ' || char_length";

interface MeasuredView {
  readonly name: string;
  readonly select: string;
  readonly shape: string;
  readonly expected: readonly string[];
}

const VIEWS: readonly MeasuredView[] = [
  {
    name: 'VX',
    shape: LONG,
    select: `SELECT 'ab' lit_ab, 'abcdef' lit_6, 1 lit_num, 1.5 lit_dec, NULL lit_null,
      v4 || v20 cat_cols, v4 || 'xyz' cat_lit, CONCAT(v4, v20) concat_fn, UPPER(v20) upper_v20, LOWER(c2) lower_c2, INITCAP(v4) initcap_v4,
      SUBSTR(v20, 1, 3) substr_const, SUBSTR(v20, 2) substr_from, SUBSTR(v20, n, 3) substr_var, TRIM(v20) trim_v20, LTRIM(v20) ltrim_v20, RTRIM(c2) rtrim_c2,
      LPAD(v4, 10) lpad_10, RPAD(v4, 10, '*') rpad_10, LPAD(v4, n) lpad_var, REPLACE(v20, 'a', 'bb') replace_v20, TRANSLATE(v20, 'ab', 'cd') translate_v20,
      TO_CHAR(n) tochar_n, TO_CHAR(n52) tochar_n52, TO_CHAR(n, '999.99') tochar_n_fmt, TO_CHAR(d) tochar_d, TO_CHAR(d, 'YYYY-MM-DD') tochar_d_fmt, TO_CHAR(d, 'DD/MM/YYYY HH24:MI:SS') tochar_d_fmt2, TO_CHAR(v20) tochar_v20,
      NVL(v4, v20) nvl_v4_v20, NVL(v20, 'x') nvl_v20_lit, NVL(n, 0) nvl_n, NVL2(v4, v20, 'z') nvl2_fn, COALESCE(v4, v20) coalesce_fn,
      DECODE(v1, 'a', v20, v4) decode_fn, DECODE(v1, 'a', 'yes', 'no') decode_lit, DECODE(v1, 'a', 1, 2) decode_num,
      CASE WHEN v1 = 'a' THEN 'abc' ELSE 'de' END case_lit, CASE WHEN v1 = 'a' THEN v4 ELSE v20 END case_col, CASE v1 WHEN 'a' THEN 1 ELSE 2 END case_num,
      USER user_fn, SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') sysctx, UID uid_fn, n + 1 plus, n * 2 times, n52 + 1 plus52, -n neg,
      ROUND(n52) round_n, ROUND(n52, 1) round_n1, TRUNC(n52) trunc_n, MOD(n, 3) mod_fn, ABS(n) abs_fn, POWER(n, 2) power_fn, SQRT(n) sqrt_fn,
      LENGTH(v20) length_fn, INSTR(v20, 'a') instr_fn, ASCII(v1) ascii_fn, TO_NUMBER('12') tonumber, TO_DATE('2026-01-01', 'YYYY-MM-DD') todate,
      SYSDATE sysdate_fn, SYSTIMESTAMP systs, CURRENT_DATE curdate, TRUNC(d) trunc_d, ADD_MONTHS(d, 1) add_months_fn, LAST_DAY(d) last_day_fn,
      d + 1 d_plus, d - d d_minus, MONTHS_BETWEEN(d, d) months_between_fn, EXTRACT(YEAR FROM d) extract_fn,
      CAST(n AS VARCHAR2(30)) cast_v30, CAST(v20 AS CHAR(5)) cast_c5, CAST(v4 AS NUMBER) cast_num,
      CHR(65) chr_fn, RAWTOHEX(r) rawtohex_fn, HEXTORAW('AB') hextoraw_fn, GREATEST(v4, v20) greatest_fn, LEAST(n, 2) least_fn,
      REGEXP_SUBSTR(v20, '[a-z]+') regexp_substr_fn, REGEXP_REPLACE(v20, 'a', 'b') regexp_replace_fn, SOUNDEX(v20) soundex_fn, DUMP(v4) dump_fn,
      ROWNUM rownum_fn, SYS_GUID() sysguid_fn, LENGTHB(v20) lengthb_fn, TO_CLOB(v20) toclob_fn FROM w`,
    expected: [
      'LIT_AB CHAR 2 - - 2 B', 'LIT_6 CHAR 6 - - 6 B', 'LIT_NUM NUMBER 22 - - 0 -', 'LIT_DEC NUMBER 22 - - 0 -', 'LIT_NULL VARCHAR2 0 - - 0 B',
      'CAT_COLS VARCHAR2 24 - - 24 B', 'CAT_LIT VARCHAR2 7 - - 7 B', 'CONCAT_FN VARCHAR2 24 - - 24 B', 'UPPER_V20 VARCHAR2 20 - - 20 B',
      'LOWER_C2 CHAR 2 - - 2 B', 'INITCAP_V4 VARCHAR2 4 - - 4 B', 'SUBSTR_CONST VARCHAR2 12 - - 12 B', 'SUBSTR_FROM VARCHAR2 76 - - 76 B',
      'SUBSTR_VAR VARCHAR2 12 - - 12 B', 'TRIM_V20 VARCHAR2 20 - - 20 B', 'LTRIM_V20 VARCHAR2 20 - - 20 B', 'RTRIM_C2 VARCHAR2 2 - - 2 B',
      'LPAD_10 VARCHAR2 40 - - 40 B', 'RPAD_10 VARCHAR2 40 - - 40 B', 'LPAD_VAR VARCHAR2 4000 - - 4000 B', 'REPLACE_V20 VARCHAR2 40 - - 40 B',
      'TRANSLATE_V20 VARCHAR2 80 - - 80 B', 'TOCHAR_N VARCHAR2 40 - - 40 B', 'TOCHAR_N52 VARCHAR2 40 - - 40 B', 'TOCHAR_N_FMT VARCHAR2 7 - - 7 B',
      'TOCHAR_D VARCHAR2 18 - - 18 B', 'TOCHAR_D_FMT VARCHAR2 10 - - 10 B', 'TOCHAR_D_FMT2 VARCHAR2 19 - - 19 B', 'TOCHAR_V20 VARCHAR2 20 - - 20 B',
      'NVL_V4_V20 VARCHAR2 20 - - 20 B', 'NVL_V20_LIT VARCHAR2 20 - - 20 B', 'NVL_N NUMBER 22 - - 0 -', 'NVL2_FN VARCHAR2 20 - - 20 B',
      'COALESCE_FN VARCHAR2 20 - - 20 B', 'DECODE_FN VARCHAR2 20 - - 20 B', 'DECODE_LIT VARCHAR2 3 - - 3 B', 'DECODE_NUM NUMBER 22 - - 0 -',
      'CASE_LIT VARCHAR2 3 - - 3 B', 'CASE_COL VARCHAR2 20 - - 20 B', 'CASE_NUM NUMBER 22 - - 0 -', 'USER_FN VARCHAR2 128 - - 128 B',
      'SYSCTX VARCHAR2 256 - - 256 B', 'UID_FN NUMBER 22 - - 0 -', 'PLUS NUMBER 22 - - 0 -', 'TIMES NUMBER 22 - - 0 -', 'PLUS52 NUMBER 22 - - 0 -',
      'NEG NUMBER 22 - - 0 -', 'ROUND_N NUMBER 22 - - 0 -', 'ROUND_N1 NUMBER 22 - - 0 -', 'TRUNC_N NUMBER 22 - - 0 -', 'MOD_FN NUMBER 22 - - 0 -',
      'ABS_FN NUMBER 22 - - 0 -', 'POWER_FN NUMBER 22 - - 0 -', 'SQRT_FN NUMBER 22 - - 0 -', 'LENGTH_FN NUMBER 22 - - 0 -', 'INSTR_FN NUMBER 22 - - 0 -',
      'ASCII_FN NUMBER 22 - - 0 -', 'TONUMBER NUMBER 22 - - 0 -', 'TODATE DATE 7 - - 0 -', 'SYSDATE_FN DATE 7 - - 0 -',
      'SYSTS TIMESTAMP(6) WITH TIME ZONE 13 - 6 0 -', 'CURDATE DATE 7 - - 0 -', 'TRUNC_D DATE 7 - - 0 -', 'ADD_MONTHS_FN DATE 7 - - 0 -',
      'LAST_DAY_FN DATE 7 - - 0 -', 'D_PLUS DATE 7 - - 0 -', 'D_MINUS NUMBER 22 - 0 0 -', 'MONTHS_BETWEEN_FN NUMBER 22 - - 0 -',
      'EXTRACT_FN NUMBER 22 - - 0 -', 'CAST_V30 VARCHAR2 30 - - 30 B', 'CAST_C5 CHAR 5 - - 5 B', 'CAST_NUM NUMBER 22 - - 0 -', 'CHR_FN VARCHAR2 1 - - 1 B',
      'RAWTOHEX_FN VARCHAR2 16 - - 16 B', 'HEXTORAW_FN RAW 1 - - 0 -', 'GREATEST_FN VARCHAR2 20 - - 20 B', 'LEAST_FN NUMBER 22 - - 0 -',
      'REGEXP_SUBSTR_FN VARCHAR2 80 - - 80 B', 'REGEXP_REPLACE_FN VARCHAR2 4000 - - 4000 B', 'SOUNDEX_FN VARCHAR2 4 - - 4 B',
      'DUMP_FN VARCHAR2 4000 - - 4000 B', 'ROWNUM_FN NUMBER 22 - - 0 -', 'SYSGUID_FN RAW 16 - - 0 -', 'LENGTHB_FN NUMBER 22 - - 0 -',
      'TOCLOB_FN CLOB 32765 - - 0 -',
    ],
  },
  {
    name: 'VG',
    shape: LONG,
    select: "SELECT COUNT(*) cnt, SUM(n) sum_n, AVG(n52) avg_n, MIN(v20) min_v20, MAX(n52) max_n52, MAX(d) max_d, LISTAGG(v4, ',') WITHIN GROUP (ORDER BY v4) listagg_fn, COUNT(DISTINCT v1) cnt_d FROM w",
    expected: [
      'CNT NUMBER 22 - - 0 -', 'SUM_N NUMBER 22 - - 0 -', 'AVG_N NUMBER 22 - - 0 -', 'MIN_V20 VARCHAR2 20 - - 20 B', 'MAX_N52 NUMBER 22 - - 0 -',
      'MAX_D DATE 7 - - 0 -', 'LISTAGG_FN VARCHAR2 4000 - - 4000 B', 'CNT_D NUMBER 22 - - 0 -',
    ],
  },
  {
    name: 'VW',
    shape: LONG,
    select: 'SELECT ROW_NUMBER() OVER (ORDER BY n) rn, RANK() OVER (ORDER BY n) rk, LAG(v20) OVER (ORDER BY n) lag_v20, SUM(n) OVER () sum_over FROM w',
    expected: ['RN NUMBER 22 - - 0 -', 'RK NUMBER 22 - - 0 -', 'LAG_V20 VARCHAR2 20 - - 20 B', 'SUM_OVER NUMBER 22 - - 0 -'],
  },
  {
    name: 'VY',
    shape: SHORT,
    select: `SELECT SUBSTR(v4, 1, 10) s_v4_10, SUBSTR(v4, 1, 2) s_v4_2, SUBSTR(v20, n) s_v20_var, SUBSTR(v20, 1, n) s_v20_lenvar, SUBSTR(c2, 1, 1) s_c2,
      REPLACE(v20, 'a', 'bbb') r_3, REPLACE(v20, 'ab', 'c') r_shrink, REPLACE(v20, 'a') r_2args, REPLACE(v20, v4, v20) r_var,
      LPAD(v4, 2) lpad_2, RPAD(v20, 30) rpad_30, LPAD(n, 5) lpad_num,
      TO_CHAR(d, 'AM') f_am, TO_CHAR(d, 'MONTH') f_month, TO_CHAR(d, 'DAY') f_day, TO_CHAR(d, 'DY') f_dy, TO_CHAR(d, 'Q') f_q, TO_CHAR(d, '"Le "DD') f_lit,
      TO_CHAR(ts) f_ts, TO_CHAR(ts, 'HH24:MI:SS.FF3') f_ff3, TO_CHAR(ts, 'FF') f_ff, TO_CHAR(d, 'fmDD Month YYYY') f_fm, TO_CHAR(d, 'J') f_j, TO_CHAR(d, 'WW IW W D DDD') f_weeks,
      TO_CHAR(n, 'FM999') n_fm, TO_CHAR(n, '$9,999.00') n_money, TO_CHAR(n, '0000') n_zero, TO_CHAR(n, '99.9EEEE') n_eeee,
      v4 || n cat_num, v4 || d cat_date, UPPER(n) upper_num, LENGTH(v4) || 'x' cat_len, TRIM(n) trim_num,
      INITCAP(c2) initcap_c2, NVL(c2, v4) nvl_char_first, NVL(v1, 'abc') nvl_v1, COALESCE(n, n52) coalesce_num FROM w`,
    expected: [
      'S_V4_10 VARCHAR2 16 16', 'S_V4_2 VARCHAR2 8 8', 'S_V20_VAR VARCHAR2 80 80', 'S_V20_LENVAR VARCHAR2 80 80', 'S_C2 VARCHAR2 4 4',
      'R_3 VARCHAR2 60 60', 'R_SHRINK VARCHAR2 20 20', 'R_2ARGS VARCHAR2 20 20', 'R_VAR VARCHAR2 400 400', 'LPAD_2 VARCHAR2 8 8',
      'RPAD_30 VARCHAR2 120 120', 'LPAD_NUM VARCHAR2 20 20', 'F_AM VARCHAR2 2 2', 'F_MONTH VARCHAR2 36 36', 'F_DAY VARCHAR2 36 36',
      'F_DY VARCHAR2 12 12', 'F_Q VARCHAR2 1 1', 'F_LIT VARCHAR2 5 5', 'F_TS VARCHAR2 40 40', 'F_FF3 VARCHAR2 12 12', 'F_FF VARCHAR2 9 9',
      'F_FM VARCHAR2 44 44', 'F_J VARCHAR2 7 7', 'F_WEEKS VARCHAR2 13 13', 'N_FM VARCHAR2 4 4', 'N_MONEY VARCHAR2 10 10', 'N_ZERO VARCHAR2 5 5',
      'N_EEEE VARCHAR2 9 9', 'CAT_NUM VARCHAR2 44 44', 'CAT_DATE VARCHAR2 22 22', 'UPPER_NUM VARCHAR2 40 40', 'CAT_LEN VARCHAR2 41 41',
      'TRIM_NUM VARCHAR2 40 40', 'INITCAP_C2 VARCHAR2 2 2', 'NVL_CHAR_FIRST VARCHAR2 4 4', 'NVL_V1 VARCHAR2 3 3', 'COALESCE_NUM NUMBER 22 0',
    ],
  },
  {
    name: 'VN',
    shape: SHORT,
    select: `SELECT TO_CHAR(n, 'S999') s_lead, TO_CHAR(n, '999S') s_trail, TO_CHAR(n, '999MI') mi, TO_CHAR(n, '999PR') pr, TO_CHAR(n, 'B999') b,
      TO_CHAR(n, 'L999') l, TO_CHAR(n, 'C999') c, TO_CHAR(n, 'U999') u, TO_CHAR(n, 'XXXX') x4, TO_CHAR(n, 'FMXX') fmx2, TO_CHAR(n, '9G999D99') gd,
      TO_CHAR(n, '9,999') comma, TO_CHAR(n, 'RN') rn, TO_CHAR(n, 'FMRN') fmrn, TO_CHAR(n, 'TM') tm, TO_CHAR(n, 'TM9') tm9, TO_CHAR(n, 'TME') tme,
      TO_CHAR(n, '999V99') v, TO_CHAR(n, '.99') pt, TO_CHAR(n, '$999') dollar, TO_CHAR(n, '9.99EEEE') eeee, TO_CHAR(1.5) lit_num, TO_CHAR(n, '0999') zero4 FROM w`,
    expected: [
      'S_LEAD VARCHAR2 4 4', 'S_TRAIL VARCHAR2 4 4', 'MI VARCHAR2 4 4', 'PR VARCHAR2 5 5', 'B VARCHAR2 4 4', 'L VARCHAR2 14 14', 'C VARCHAR2 11 11',
      'U VARCHAR2 14 14', 'X4 VARCHAR2 5 5', 'FMX2 VARCHAR2 3 3', 'GD VARCHAR2 9 9', 'COMMA VARCHAR2 6 6', 'RN VARCHAR2 15 15', 'FMRN VARCHAR2 15 15',
      'TM VARCHAR2 64 64', 'TM9 VARCHAR2 64 64', 'TME VARCHAR2 64 64', 'V VARCHAR2 6 6', 'PT VARCHAR2 4 4', 'DOLLAR VARCHAR2 5 5', 'EEEE VARCHAR2 10 10',
      'LIT_NUM VARCHAR2 3 3', 'ZERO4 VARCHAR2 5 5',
    ],
  },
  {
    name: 'VZ',
    shape: LONG,
    select: `SELECT 'ab' || 'cd' lit_cat, UPPER('ab') upper_lit, SUBSTR('abcdef', 2, 3) substr_lit, TRIM('  ab ') trim_lit, RTRIM('ab  ') rtrim_lit, REPLACE('abc', 'b', 'xx') replace_lit,
      CONCAT(v4, NULL) concat_null, NVL(NULL, 'x') nvl_null, DECODE(v1, 'a', NULL, 'xyz') decode_null, CASE WHEN v1 = 'a' THEN NULL ELSE 'xy' END case_null, COALESCE(NULL, v4) coalesce_null,
      CASE WHEN v1 = 'a' THEN c2 ELSE 'xyz' END case_char, NVL(c2, 'x') nvl_c2, TO_CHAR(ts) tochar_ts, TO_CHAR(tz) tochar_tz, TO_CHAR(iym) tochar_iym, TO_CHAR(ids) tochar_ids, TO_CHAR(bd) tochar_bd, TO_CHAR(fl) tochar_fl,
      UPPER(v100) upper_v100, v100 || v100 || v100 || v100 || v100 || v100 || v100 || v100 || v100 || v100 cat_1000,
      SUBSTRB(v20, 1, 3) substrb_fn, INITCAP(v20) initcap_v20, LOWER(c2) lower_c2, UPPER(c2) upper_c2, TRIM(c2) trim_c2, LTRIM(c2) ltrim_c2, REVERSE(v4) reverse_fn,
      ts + 1 ts_plus, SYSTIMESTAMP - 1 systs_minus, LOCALTIMESTAMP lts, CURRENT_TIMESTAMP cts, CAST(d AS TIMESTAMP) cast_ts, TRUNC(SYSDATE, 'MM') trunc_mm, ROUND(d) round_d, NEXT_DAY(d, 'MONDAY') next_day_fn,
      NULLIF(v4, v20) nullif_fn, NANVL(bd, 0) nanvl_fn, bd + 1 bd_plus, bf + 1 bf_plus, n + bd n_bd, ABS(bf) abs_bf, VSIZE(v20) vsize_fn FROM w`,
    expected: [
      'LIT_CAT CHAR 4 - - 4 B', 'UPPER_LIT CHAR 2 - - 2 B', 'SUBSTR_LIT VARCHAR2 3 - - 3 B', 'TRIM_LIT VARCHAR2 2 - - 2 B', 'RTRIM_LIT VARCHAR2 2 - - 2 B',
      'REPLACE_LIT VARCHAR2 4 - - 4 B', 'CONCAT_NULL VARCHAR2 4 - - 4 B', 'NVL_NULL VARCHAR2 1 - - 1 B', 'DECODE_NULL VARCHAR2 3 - - 3 B',
      'CASE_NULL CHAR 2 - - 2 B', 'COALESCE_NULL VARCHAR2 4 - - 4 B', 'CASE_CHAR VARCHAR2 3 - - 3 B', 'NVL_C2 VARCHAR2 2 - - 2 B',
      'TOCHAR_TS VARCHAR2 40 - - 40 B', 'TOCHAR_TZ VARCHAR2 73 - - 73 B', 'TOCHAR_IYM VARCHAR2 7 - - 7 B', 'TOCHAR_IDS VARCHAR2 20 - - 20 B',
      'TOCHAR_BD VARCHAR2 40 - - 40 B', 'TOCHAR_FL VARCHAR2 40 - - 40 B', 'UPPER_V100 VARCHAR2 100 - - 100 B', 'CAT_1000 VARCHAR2 1000 - - 1000 B',
      'SUBSTRB_FN VARCHAR2 3 - - 3 B', 'INITCAP_V20 VARCHAR2 20 - - 20 B', 'LOWER_C2 CHAR 2 - - 2 B', 'UPPER_C2 CHAR 2 - - 2 B',
      'TRIM_C2 VARCHAR2 2 - - 2 B', 'LTRIM_C2 VARCHAR2 2 - - 2 B', 'REVERSE_FN VARCHAR2 4 - - 4 B', 'TS_PLUS DATE 7 - - 0 -',
      'SYSTS_MINUS DATE 7 - - 0 -', 'LTS TIMESTAMP(6) 11 - 6 0 -', 'CTS TIMESTAMP(6) WITH TIME ZONE 13 - 6 0 -', 'CAST_TS TIMESTAMP(6) 11 - 6 0 -',
      'TRUNC_MM DATE 7 - - 0 -', 'ROUND_D DATE 7 - - 0 -', 'NEXT_DAY_FN DATE 7 - - 0 -', 'NULLIF_FN VARCHAR2 4 - - 4 B',
      'NANVL_FN BINARY_DOUBLE 8 - - 0 -', 'BD_PLUS BINARY_DOUBLE 8 - - 0 -', 'BF_PLUS BINARY_FLOAT 4 - - 0 -', 'N_BD BINARY_DOUBLE 8 - - 0 -',
      'ABS_BF BINARY_FLOAT 4 - - 0 -', 'VSIZE_FN NUMBER 22 - - 0 -',
    ],
  },
  {
    name: 'VQ',
    shape: SHORT,
    select: `SELECT CASE WHEN v1 = 'a' THEN 'ab' ELSE 'cd' END case_same, CASE WHEN v1 = 'a' THEN c2 ELSE c2 END case_c2, CASE WHEN v1 = 'a' THEN 'ab' END case_noelse,
      DECODE(v1, 'a', 'xy', 'zw') decode_same, DECODE(v1, 'a', c2) decode_c2, NVL(c2, c2) nvl_c2c2, c2 || c2 cat_c2, c2 || 'x' cat_c2_lit, 'x' || v4 cat_lit_v4,
      COALESCE(c2, c2) coalesce_c2, GREATEST(c2, 'x') greatest_c2, NVL2(v1, 'ab', 'cd') nvl2_same, NVL2(v1, c2, NULL) nvl2_c2,
      SUBSTR(v4 || 'abc', 2) substr_expr, SUBSTR('abcdef', n) substr_lit_var, LPAD('ab', 5) lpad_lit, UPPER(v4 || 'x') upper_expr,
      TO_CHAR(SYSDATE) tochar_sysdate, TO_CHAR(1) tochar_lit, 'a' || 1 cat_lit_num, LENGTH('abc') || 'x' cat_len_lit, TRIM(v4) || 'ab' cat_trim,
      SUBSTR(v20, -3) substr_neg, SUBSTR(v20, -3, 2) substr_neg_len, SUBSTR(v20, 0, 5) substr_zero, SUBSTR(v20, 25) substr_past FROM w`,
    expected: [
      'CASE_SAME CHAR 2 2', 'CASE_C2 CHAR 2 2', 'CASE_NOELSE CHAR 2 2', 'DECODE_SAME VARCHAR2 2 2', 'DECODE_C2 VARCHAR2 2 2', 'NVL_C2C2 VARCHAR2 2 2',
      'CAT_C2 CHAR 4 4', 'CAT_C2_LIT CHAR 3 3', 'CAT_LIT_V4 VARCHAR2 5 5', 'COALESCE_C2 CHAR 2 2', 'GREATEST_C2 VARCHAR2 2 2', 'NVL2_SAME VARCHAR2 2 2',
      'NVL2_C2 VARCHAR2 2 2', 'SUBSTR_EXPR VARCHAR2 24 24', 'SUBSTR_LIT_VAR VARCHAR2 24 24', 'LPAD_LIT VARCHAR2 5 5', 'UPPER_EXPR VARCHAR2 5 5',
      'TOCHAR_SYSDATE VARCHAR2 18 18', 'TOCHAR_LIT VARCHAR2 1 1', 'CAT_LIT_NUM VARCHAR2 2 2', 'CAT_LEN_LIT VARCHAR2 2 2', 'CAT_TRIM VARCHAR2 6 6',
      'SUBSTR_NEG VARCHAR2 12 12', 'SUBSTR_NEG_LEN VARCHAR2 8 8', 'SUBSTR_ZERO VARCHAR2 20 20', 'SUBSTR_PAST VARCHAR2 0 0',
    ],
  },
  {
    name: 'VV',
    shape: "column_name || ' ' || data_type || ' ' || data_length",
    select: "SELECT TO_CHAR(n, '9EEEE') e1, TO_CHAR(n, '999EEEE') e3, TO_CHAR(n, 'S9.9EEEE') es, TO_CHAR(n, 'FM9.9EEEE') efm FROM w",
    expected: ['E1 VARCHAR2 7', 'E3 VARCHAR2 7', 'ES VARCHAR2 9', 'EFM VARCHAR2 9'],
  },
  {
    name: 'VGX',
    shape: "column_name || ' ' || data_type || ' ' || data_length",
    select: "SELECT UPPER(n) un, REVERSE(v4) rv, UID u, TO_CHAR(0.5) t5, '' || 0.5 c5, TO_CHAR(n, 'L999') tl, TO_CHAR(n, 'TME') tme, TO_CHAR(n, '999V99') tv FROM w",
    expected: ['UN VARCHAR2 40', 'RV VARCHAR2 4', 'U NUMBER 22', 'T5 VARCHAR2 2', 'C5 VARCHAR2 2', 'TL VARCHAR2 14', 'TME VARCHAR2 64', 'TV VARCHAR2 6'],
  },
  {
    name: 'VTI',
    shape: "column_name || ' ' || data_type || ' ' || data_length || ' ' || NVL(TO_CHAR(data_precision), '-') || ' ' || NVL(TO_CHAR(data_scale), '-')",
    select: "SELECT TIMESTAMP '2024-03-05 10:00:00' + INTERVAL '1' HOUR a, DATE '2024-03-05' + INTERVAL '1' HOUR b, TIMESTAMP '2024-03-05 10:00:00' t FROM dual",
    expected: ['A TIMESTAMP(9) 11 - 9', 'B DATE 7 - -', 'T TIMESTAMP(9) 11 - 9'],
  },
];

const SET_VIEWS: readonly string[] = [
  'CREATE OR REPLACE VIEW vu AS SELECT v4 u FROM w UNION SELECT v20 FROM w',
  'CREATE OR REPLACE VIEW vu2 AS SELECT c2 u FROM w UNION ALL SELECT v4 FROM w',
  'CREATE OR REPLACE VIEW vu3 AS SELECT n u FROM w UNION SELECT n52 FROM w',
  "CREATE OR REPLACE VIEW vs AS SELECT (SELECT MAX(v20) FROM w) sub_max, (SELECT v4 FROM w WHERE v1 = 'a') sub_v4 FROM dual",
];

const SET_EXPECTED: readonly string[] = ['VS SUB_MAX VARCHAR2 20 - -', 'VS SUB_V4 VARCHAR2 4 - -', 'VU U VARCHAR2 20 - -', 'VU2 U VARCHAR2 4 - -', 'VU3 U NUMBER 22 - -'];

const NUMBER_TEXTS: readonly (readonly [string, string])[] = [
  ['0.5', '[.5][.5][5E-01]'],
  ['-0.5', '[-.5][-.5][-5E-01]'],
  ['1e21', '[1000000000000000000000][1000000000000000000000][1E+21]'],
  ['1e39', '[1000000000000000000000000000000000000000][1000000000000000000000000000000000000000][1E+39]'],
  ['1e40', '[1.0000000000000000000000000000000000E+40][1.0000000000000000000000000000000000E+40][1E+40]'],
  ['1e41', '[1.0000000000000000000000000000000000E+41][1.0000000000000000000000000000000000E+41][1E+41]'],
  ['1.5e-10', '[.00000000015][.00000000015][1.5E-10]'],
  ['1e-39', '[.000000000000000000000000000000000000001][.000000000000000000000000000000000000001][1E-39]'],
  ['1.23e-38', '[1.2300000000000000000000000000000000E-38][1.2300000000000000000000000000000000E-38][1.23E-38]'],
  ['12345.678', '[12345.678][12345.678][1.2345678E+04]'],
  ['100', '[100][100][1E+02]'],
  ['-7', '[-7][-7][-7E+00]'],
];

const TEXT_MINIMUM: readonly (readonly [string, string])[] = [
  ['1', '[1][1][1E+00][1E+00][1][1]'],
  ['-12.5', '[-12.5][-12.5][-1.25E+01][-1.25E+01][-12.5][-12.5]'],
  ['0.00001234', '[.00001234][.00001234][1.234E-05][1.234E-05][.00001234][.00001234]'],
  ['0', '[0][0][0E+00][0E+00][0][0]'],
  ['1e-130', '[1E-130][1E-130][1E-130][1E-130][1E-130][1.000000000000000000000000000000000E-130]'],
];

const FORMATTED: readonly (readonly [string, string])[] = [
  ["'[' || TO_CHAR(1, 'L999') || '][' || TO_CHAR(1, 'C999') || '][' || TO_CHAR(1, 'U999') || '][' || TO_CHAR(-1, 'L999') || '][' || TO_CHAR(1, 'FML999') || ']'", '[            $1][       USD1][            $1][           -$1][$1]'],
  ["'[' || TO_CHAR(0, '999V99') || '][' || TO_CHAR(1.005, '9V99') || '][' || TO_CHAR(1000, '99V9') || '][' || TO_CHAR(5, 'FM999V99') || ']'", '[    00][ 101][####][500]'],
  ["'[' || TO_CHAR(1, '999V99') || '][' || TO_CHAR(1.234, '9V99') || '][' || TO_CHAR(-12, '99V9') || '][' || TO_CHAR(1, '9EEEE') || '][' || TO_CHAR(12345, '9.99EEEE') || '][' || TO_CHAR(1, 'FM9.99EEEE') || ']'", '[   100][ 123][-120][  1E+00][  1.23E+04][1.E+00]'],
  ["'[' || TO_CHAR(-12345, '9.99EEEE') || '][' || TO_CHAR(1, 'S9.9EEEE') || '][' || TO_CHAR(1, '999EEEE') || '][' || TO_CHAR(12345, 'FM9.99EEEE') || '][' || TO_CHAR(1.5, 'FM9.99EEEE') || '][' || TO_CHAR(0, '9.9EEEE') || ']'", '[ -1.23E+04][ +1.0E+00][  1E+00][1.23E+04][1.5E+00][   .0E+00]'],
  ["'[' || TO_CHAR(1, '999.99') || '][' || TO_CHAR(1, 'FM999') || '][' || TO_CHAR(1, '0000') || '][' || TO_CHAR(1, '$999') || '][' || TO_CHAR(1, '9,999') || ']'", '[   1.00][1][ 0001][   $1][     1]'],
];

const CONVERSIONS: readonly (readonly [string, string])[] = [
  ["TO_CHAR(0.5) || '|' || ('' || 0.5) || '|' || LENGTH(0.5) || '|' || UPPER(0.5) || '|' || CONCAT('x', 0.5)", '.5|.5|2|.5|x.5'],
];

const CLIENT_SETUP = ['SET FEEDBACK OFF', 'SET LINESIZE 200', 'SET PAGESIZE 14', ...TABLE.map(statement => `${statement};`)];

const DISPLAYS: readonly (readonly [string, readonly string[]])[] = [
  ["SELECT v4 || 'x', 1 + 1, LOWER( v4 ), 'a b', n*2 FROM w WHERE v1 = 'a';", ["V4||'        1+1 LOWE 'AB        N*2", '----- ---------- ---- --- ----------', 'abcdx          2 abcd a b          2']],
  ["SELECT  upper(v4)  ,  substr( v20 , 1 , 3 ) FROM w WHERE v1 = 'a';", ['UPPE SUBSTR(V20,1', '---- ------------', 'ABCD twe']],
  ['SELECT count(*), max(n) FROM w;', ['  COUNT(*)     MAX(N)', '---------- ----------', '         2          1']],
  ["SELECT 'x y z' FROM dual;", ["'XYZ'", '-----', 'x y z']],
  ["SELECT TO_CHAR(d, 'Month') FROM w WHERE v1 = 'a';", ["TO_CHAR(D,'MONTH')", '------------------------------------', 'December']],
  ["SELECT TO_CHAR(n, '999.99'), LPAD(v4, 10), v4 || v20 FROM w WHERE v1 = 'a';", ['TO_CHAR LPAD(V4,10)                              V4||V20', '------- ---------------------------------------- ------------------------', '   1.00       abcd                               abcdtwenty chars exactly']],
  ["SELECT TO_CHAR(n), TO_CHAR(n, '999.99'), 'abc' || n FROM w WHERE v1 = 'a';", ['TO_CHAR(N)                               TO_CHAR \'ABC\'||N', '---------------------------------------- ------- -------------------------------------------', '1                                           1.00 abc1']],
  ["SELECT USER, SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') sc FROM dual;", ['USER', '-'.repeat(128), 'SC', '-'.repeat(200), 'SYSTEM', 'SYSTEM']],
  ['SELECT LEVEL lv, ROWNUM FROM dual CONNECT BY LEVEL <= 2;', ['        LV     ROWNUM', '---------- ----------', '         1          1', '         2          2']],
];

let db: OracleDatabase;
let executor: ReturnType<OracleDatabase['connectAsSysdba']>['executor'];

function rowsOf(sql: string): string[] {
  return db.executeSql(executor, sql).rows.map(row => String(row[0]));
}

function errorOf(sql: string): string {
  try {
    db.executeSql(executor, sql);
    return 'no error';
  } catch (failure) {
    return (failure as Error).message;
  }
}

beforeAll(() => {
  resetAllOracleInstances();
  db = new OracleDatabase();
  db.instance.startup();
  executor = db.connectAsSysdba().executor;
  for (const statement of TABLE) db.executeSql(executor, statement);
});

describe('the declared type of a view column is the type of its expression', () => {
  for (const view of VIEWS) {
    describe(view.name, () => {
      let columns: Map<string, string>;
      beforeAll(() => {
        db.executeSql(executor, `CREATE OR REPLACE VIEW ${view.name} AS ${view.select}`);
        columns = new Map(rowsOf(`SELECT ${view.shape} FROM user_tab_columns WHERE table_name = '${view.name}' ORDER BY column_id`).map(line => [line.split(' ')[0], line]));
      });
      for (const line of view.expected) {
        it(line, () => {
          expect(columns.get(line.split(' ')[0])).toBe(line);
        });
      }
    });
  }
});

describe('a set operator and a scalar subquery give the common type of their branches', () => {
  let lines: string[];
  beforeAll(() => {
    for (const statement of SET_VIEWS) db.executeSql(executor, statement);
    lines = rowsOf("SELECT table_name || ' ' || column_name || ' ' || data_type || ' ' || data_length || ' ' || NVL(TO_CHAR(data_precision), '-') || ' ' || NVL(TO_CHAR(data_scale), '-') FROM user_tab_columns WHERE table_name IN ('VU', 'VU2', 'VU3', 'VS') ORDER BY table_name, column_id");
  });
  for (const line of SET_EXPECTED) {
    it(line, () => {
      expect(lines).toContain(line);
    });
  }
});

describe('a number converts to text as Oracle writes it', () => {
  for (const [value, expected] of NUMBER_TEXTS) {
    it(`TO_CHAR(${value}), '' || ${value} and TME`, () => {
      expect(rowsOf(`SELECT '[' || TO_CHAR(x) || '][' || x || '][' || TO_CHAR(x, 'TME') || ']' FROM (SELECT ${value} x FROM dual)`)).toEqual([expected]);
    });
  }
  for (const [value, expected] of TEXT_MINIMUM) {
    it(`TM, TM9, TME, tme, FMTM and TO_CHAR of ${value}`, () => {
      expect(rowsOf(`SELECT '[' || TO_CHAR(x, 'TM') || '][' || TO_CHAR(x, 'TM9') || '][' || TO_CHAR(x, 'TME') || '][' || TO_CHAR(x, 'tme') || '][' || TO_CHAR(x, 'FMTM') || '][' || TO_CHAR(x) || ']' FROM (SELECT ${value} x FROM dual)`)).toEqual([expected]);
    });
  }
  for (const [expression, expected] of FORMATTED) {
    it(expected, () => {
      expect(rowsOf(`SELECT ${expression} FROM dual`)).toEqual([expected]);
    });
  }
  for (const [expression, expected] of CONVERSIONS) {
    it(`the string functions read ${expected}`, () => {
      expect(rowsOf(`SELECT ${expression} FROM dual`)).toEqual([expected]);
    });
  }
  it('TMX is not a number format model', () => {
    expect(errorOf("SELECT TO_CHAR(1, 'TMX') FROM dual")).toBe('ORA-01481: invalid number format model');
  });
  it('V after a decimal point is not a number format model', () => {
    expect(errorOf("SELECT TO_CHAR(1, '9.9V9') FROM dual")).toBe('ORA-01481: invalid number format model');
  });
});

describe('UID, REVERSE and a view whose rows would fail', () => {
  it('UID is a pseudo-column of any query', () => {
    expect(errorOf("SELECT UID FROM w WHERE v1 = 'a'")).toBe('no error');
  });
  it('REVERSE turns a string around', () => {
    expect(rowsOf("SELECT REVERSE(v4) FROM w WHERE v1 = 'a'")).toEqual(['dcba']);
  });
  it('CREATE VIEW does not run its query', () => {
    expect(errorOf('CREATE OR REPLACE VIEW vcast AS SELECT CAST(v4 AS NUMBER) c FROM w')).toBe('no error');
  });
  it('the query runs when the view is read', () => {
    expect(errorOf('SELECT c FROM vcast')).toMatch(/^ORA-01722: unable to convert string value containing 'a' to a number:/);
  });
});

describe('SQL*Plus sizes a computed column on its declared type', () => {
  let output: Map<string, string[]>;
  beforeAll(() => {
    resetAllOracleInstances();
    const shell = SqlPlusSubShell.create(new LinuxServer('linux-server', 'db', 100, 100), ['system/oracle']).subShell;
    for (const line of CLIENT_SETUP) shell.processLine(line);
    output = new Map(DISPLAYS.map(([query]) => [query, shell.processLine(query).output.map(line => line.trimEnd()).filter(line => line !== '')]));
  });
  for (const [query, expected] of DISPLAYS) {
    it(query, () => {
      expect(output.get(query)).toEqual(expected);
    });
  }
});

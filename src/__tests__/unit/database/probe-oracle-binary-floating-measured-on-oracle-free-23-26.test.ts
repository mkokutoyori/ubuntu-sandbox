/**
 * BINARY_DOUBLE and BINARY_FLOAT, measured on 11 December 2026 against Oracle Free 23.26.4 (gvenzl/oracle-free, SQL*Plus
 * 23.26.4.0.0, `sqlplus -s system/...@localhost/FREEPDB1 @script` with `exit` on standard input). Each expected transcript is
 * the real one with its tabs expanded to spaces (the real client starts with SET TAB ON, the simulator with OFF: a terminal
 * shows the same columns) and the 23ai-only `Help: https://docs.oracle.com/error-help/...` lines removed; the comparison
 * ignores trailing blank lines. ORA-01722 and ORA-00923 keep the wording the simulator already prints.
 *
 * What the real database does: `1.5d` / `2.5f` are typed literals read greedily (`1from` is `1f` followed by `rom`);
 * SQL*Plus prints a binary floating value in NUMWIDTH as a mantissa of at most 17 (double) or 9 (float) significant digits,
 * rounded to what the width leaves (`#` below eight columns), trailing zeros dropped down to one, and a three-digit exponent;
 * zero is `0`, the infinities `Inf` / `-Inf`, NaN `Nan`; TO_CHAR and concatenation write the full 17 or 9 digits; DUMP gives
 * Typ=101/100 and the IEEE 754 bytes with the sign bit flipped (all bits for a negative); a division by zero is IEEE;
 * TO_BINARY_DOUBLE reads INF, INFINITY and NaN; NaN sorts last and equals itself; IS [NOT] NAN / INFINITE; a NUMBER
 * compared with a BINARY_FLOAT is converted to BINARY_FLOAT; ROUND and TRUNC without a place count keep the type and ROUND
 * rounds half to even, with one they return a NUMBER; NaN to NUMBER is ORA-03087 and an infinity ORA-01426; a literal out of
 * range is ORA-01426; a BINARY_FLOAT column, variable or expression holds single precision.
 *
 * The simulator read `1.5d` as `1.5` aliased `D`, printed every binary floating value as a NUMBER, had neither
 * TO_BINARY_DOUBLE nor the constants nor IS NAN, wrote DUMP as Typ=2, failed a division by zero and kept double precision.
 *
 * Discriminated with `git stash`: 18 of 20 cases fail before the change. Pass either way, WITNESSES built in the same lab: a
 * NUMBER and the aliases `1 d` / `2 f` (the space keeps them aliases), and a NUMBER divided by zero (ORA-01476 still raised).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;

beforeEach(() => {
  server = new LinuxServer('linux-server', 'DB');
});

const transcript = async (script: string): Promise<string> => {
  server.writeTextFile('/tmp/probe.sql', `${script}\n`);
  return String(await server.executeCommand('echo exit | sqlplus -s / as sysdba @/tmp/probe.sql')).replace(/\s+$/, '');
};

describe('BINARY_DOUBLE and BINARY_FLOAT as Oracle Free 23.26 prints them', () => {
  it("a BINARY_DOUBLE and a BINARY_FLOAT column print in NUMWIDTH as a shortest mantissa and a three-digit exponent", async () => {
    expect(await transcript("create table bd (d binary_double, f binary_float, n number);\ninsert into bd values (1.5, 2.5, 3);\ninsert into bd values (123456789, 0.1, 0);\ninsert into bd values (1/3, 1/3, 1/3);\ninsert into bd values (0, 0, null);\nset feedback off\nselect * from bd;\nselect d + 1, f * 2, d + n from bd;\ndrop table bd;")).toBe("\nTable created.\n\n\n1 row created.\n\n\n1 row created.\n\n\n1 row created.\n\n\n1 row created.\n\n\n         D          F          N\n---------- ---------- ----------\n  1.5E+000   2.5E+000          3\n1.235E+008   1.0E-001          0\n3.333E-001 3.333E-001 .333333333\n         0          0\n\n       D+1        F*2        D+N\n---------- ---------- ----------\n  2.5E+000   5.0E+000   4.5E+000\n1.235E+008   2.0E-001 1.235E+008\n1.333E+000 6.667E-001 6.667E-001\n  1.0E+000          0");
  });

  it("the literals 1.5d and 2.5f are typed, and the heading keeps their suffix", async () => {
    expect(await transcript("select 1.5d, 2.5f, 3d, 3f from dual;\nselect 1.5D a, 2.5F b, 1.d c, .5d e, 1e2f f from dual;")).toBe("\n      1.5D       2.5F         3D         3F\n---------- ---------- ---------- ----------\n  1.5E+000   2.5E+000   3.0E+000   3.0E+000\n\n\n         A          B          C          E          F\n---------- ---------- ---------- ---------- ----------\n  1.5E+000   2.5E+000   1.0E+000   5.0E-001   1.0E+002");
  });

  it("the suffix is read greedily, as the real lexer does", async () => {
    expect(await transcript("select 1dfrom dual;\nselect 2ffrom dual;\nselect 1from dual;")).toBe("\n        1D\n----------\n  1.0E+000\n\n\n        2F\n----------\n  2.0E+000\n\nselect 1from dual\n             *\nERROR at line 1:\nORA-00923: FROM keyword not found where expected");
  });

  it("a NUMBER keeps its own display, and a space before d or f makes an alias", async () => {
    expect(await transcript("select 1 d, 2 f, 1/3 n from dual;")).toBe("\n         D          F          N\n---------- ---------- ----------\n         1          2 .333333333");
  });

  it("below eight columns nothing fits and the field is filled with #", async () => {
    expect(await transcript("set numwidth 8\nselect 1.5d a, 1/3d b, -1.5d c, 123d e, -1/3d g from dual;\nset numwidth 7\nselect 1.5d a from dual;")).toBe("\n       A        B        C        E        G\n-------- -------- -------- -------- --------\n1.5E+000 3.3E-001 ######## 1.2E+002 ########\n\n\n      A\n-------\n#######");
  });

  it("the mantissa takes what NUMWIDTH leaves, up to 17 significant digits for a double and 9 for a float", async () => {
    expect(await transcript("set numwidth 9\nselect 1/3d b, -1/3d g from dual;\nset numwidth 15\nselect 0.1f b, 0.1d c, 1/3d e from dual;\nset numwidth 30\nselect 1/3d a, 0.1d b, 0.1f c, 2/3f e from dual;")).toBe("\n        B         G\n--------- ---------\n3.33E-001 -3.3E-001\n\n\n              B               C               E\n--------------- --------------- ---------------\n1.00000001E-001        1.0E-001 3.33333333E-001\n\n\n                             A                              B\n------------------------------ ------------------------------\n                             C                              E\n------------------------------ ------------------------------\n       3.3333333333333331E-001        1.0000000000000001E-001\n               1.00000001E-001                6.66666687E-001");
  });

  it("zero, the infinities and NaN", async () => {
    expect(await transcript("select 0d a, -0d b, binary_double_infinity c, -binary_double_infinity e, binary_double_nan f, binary_float_infinity g from dual;\nselect 1/0d a, 0/0d b, -1/0f c from dual;")).toBe("\n         A          B          C          E          F          G\n---------- ---------- ---------- ---------- ---------- ----------\n         0          0        Inf       -Inf        Nan        Inf\n\n\n         A          B          C\n---------- ---------- ----------\n       Inf        Nan       -Inf");
  });

  it("a NUMBER divided by zero still fails", async () => {
    expect(await transcript("select 1/0 from dual;")).toBe("select 1/0 from dual\n        *\nERROR at line 1:\nORA-01476: divisor is equal to zero");
  });

  it("TO_CHAR and concatenation write 17 or 9 significant digits", async () => {
    expect(await transcript("select to_char(1.5d) a, to_char(0.1f) b, to_char(1/3d) c, to_char(123d) e, 'x'||2.5d f from dual;\nselect to_char(binary_double_nan) b, to_char(-binary_double_infinity) c, to_char(0d) e, to_char(2/3f) g from dual;\nselect to_char(1.5d, '9.99') a from dual;")).toBe("\nA        B               C                       E         F\n-------- --------------- ----------------------- --------- ---------\n1.5E+000 1.00000001E-001 3.3333333333333331E-001 1.23E+002 x2.5E+000\n\n\nB   C    E G\n--- ---- - ---------------\nNan -Inf 0 6.66666687E-001\n\n\nA\n-----\n 1.50");
  });

  it("DUMP shows the IEEE 754 bytes in Oracle's sortable order", async () => {
    expect(await transcript("select dump(1.5d) a, dump(-1.5d) b from dual;\nselect dump(2.5f) c, dump(0d) e, dump(-0d) f from dual;\nselect dump(binary_double_nan) a, dump(binary_float_infinity) b from dual;\nselect dump(binary_float_nan) a, dump(-2.5f) b from dual;")).toBe("\nA                                  B\n---------------------------------- -------------------------------------------\nTyp=101 Len=8: 191,248,0,0,0,0,0,0 Typ=101 Len=8: 64,7,255,255,255,255,255,255\n\n\nC                         E\n------------------------- --------------------------------\nF\n--------------------------------\nTyp=100 Len=4: 192,32,0,0 Typ=101 Len=8: 128,0,0,0,0,0,0,0\nTyp=101 Len=8: 128,0,0,0,0,0,0,0\n\n\n\nA                                  B\n---------------------------------- --------------------------\nTyp=101 Len=8: 255,248,0,0,0,0,0,0 Typ=100 Len=4: 255,128,0,0\n\n\nA                          B\n-------------------------- -----------------------------\nTyp=100 Len=4: 255,192,0,0 Typ=100 Len=4: 63,223,255,255");
  });

  it("TO_BINARY_DOUBLE and TO_BINARY_FLOAT read numbers, INF, INFINITY and NaN", async () => {
    expect(await transcript("select to_binary_double('1.5'), to_binary_float(2) from dual;\nselect to_binary_double('-inf') a, to_binary_double('NaN') b, to_binary_float('1e39') c, to_binary_double('') e from dual;\nselect to_binary_double('1.5d') from dual;")).toBe("\nTO_BINARY_DOUBLE('1.5') TO_BINARY_FLOAT(2)\n----------------------- ------------------\n               1.5E+000           2.0E+000\n\n\n         A          B          C          E\n---------- ---------- ---------- ----------\n      -Inf        Nan        Inf\n\nselect to_binary_double('1.5d') from dual\n                        *\nERROR at line 1:\nORA-01722: unable to convert string value containing 'd' to a number:\nORA-03302: (ORA-01722 details) invalid string value: 1.5d");
  });

  it("NaN sorts last and equals itself; IS NAN and IS INFINITE test the class", async () => {
    expect(await transcript("create table bn (d binary_double);\nset feedback off\ninsert into bn values ('2.5');\ninsert into bn values (binary_double_nan);\ninsert into bn values (binary_double_infinity);\ninsert into bn values (-binary_double_infinity);\ninsert into bn values (-1);\nselect d from bn order by d;\nselect count(*) from bn where d is nan;\nselect count(*) from bn where d is not infinite;\nselect count(*) from bn where d = binary_double_nan;\nselect nanvl(d, -9) from bn;\nselect max(d), min(d) from bn;\ndrop table bn;")).toBe("\nTable created.\n\n\n         D\n----------\n      -Inf\n -1.0E+000\n  2.5E+000\n       Inf\n       Nan\n\n  COUNT(*)\n----------\n         1\n\n  COUNT(*)\n----------\n         3\n\n  COUNT(*)\n----------\n         1\n\nNANVL(D,-9)\n-----------\n   2.5E+000\n  -9.0E+000\n        Inf\n       -Inf\n  -1.0E+000\n\n    MAX(D)     MIN(D)\n---------- ----------\n       Nan       -Inf");
  });

  it("a NUMBER compared with a BINARY_FLOAT is converted to BINARY_FLOAT first", async () => {
    expect(await transcript("create table bf (f binary_float);\nset feedback off\ninsert into bf values (0.1);\nselect count(*) from bf where f = 0.1;\nselect count(*) from bf where f = 0.1f;\nselect 1 from dual where 0.1f = 0.1;\ndrop table bf;")).toBe("\nTable created.\n\n\n  COUNT(*)\n----------\n         1\n\n  COUNT(*)\n----------\n         1\n\n         1\n----------\n         1");
  });

  it("ROUND and TRUNC keep the binary type without a place count, and round half to even; with one they return a NUMBER", async () => {
    expect(await transcript("select round(2.5d) a, round(3.5d) b, round(-2.5d) c, round(0.5d) e, round(2.5f) f from dual;\nselect round(1.25d, 1) a, trunc(1.75d) b, trunc(1.75d, 1) c, trunc(-1.75f) e from dual;")).toBe("\n         A          B          C          E          F\n---------- ---------- ---------- ---------- ----------\n  2.0E+000   4.0E+000  -2.0E+000          0   2.0E+000\n\n\n         A          B          C          E\n---------- ---------- ---------- ----------\n       1.3   1.0E+000        1.7  -1.0E+000");
  });

  it("NaN and the infinities do not convert to NUMBER", async () => {
    expect(await transcript("select cast(binary_double_nan as number) from dual;\nselect cast(binary_double_infinity as number) from dual;\nselect to_number(binary_double_nan) from dual;\nselect to_number(1.5d) a, cast(1/3 as binary_float) b from dual;\ncreate table bn2 (n number);\ninsert into bn2 values (binary_double_nan);\ndrop table bn2;")).toBe("select cast(binary_double_nan as number) from dual\n            *\nERROR at line 1:\nORA-03087: unable to convert BINARY_FLOAT or BINARY_DOUBLE NaN (Not a Number)\nvalue to NUMBER\n\n\nselect cast(binary_double_infinity as number) from dual\n            *\nERROR at line 1:\nORA-01426: numeric overflow\n\n\nselect to_number(binary_double_nan) from dual\n       *\nERROR at line 1:\nORA-03087: unable to convert BINARY_FLOAT or BINARY_DOUBLE NaN (Not a Number)\nvalue to NUMBER\n\n\n\n         A          B\n---------- ----------\n       1.5 3.333E-001\n\n\nTable created.\n\ninsert into bn2 values (binary_double_nan)\n                        *\nERROR at line 1:\nORA-03087: unable to convert BINARY_FLOAT or BINARY_DOUBLE NaN (Not a Number)\nvalue to NUMBER\n\n\n\nTable dropped.");
  });

  it("a literal out of range overflows", async () => {
    expect(await transcript("select 1e400d from dual;\nselect 1e39f from dual;")).toBe("select 1e400d from dual\n       *\nERROR at line 1:\nORA-01426: numeric overflow\n\n\nselect 1e39f from dual\n       *\nERROR at line 1:\nORA-01426: numeric overflow");
  });

  it("a bind variable declared BINARY_DOUBLE or BINARY_FLOAT prints like one", async () => {
    expect(await transcript("variable x binary_double\nvariable y binary_float\nexec :x := 1.5; :y := 1/3;\nprint x\nprint y\nselect :x, :y from dual;")).toBe("\nPL/SQL procedure successfully completed.\n\n\n         X\n----------\n  1.5E+000\n\n\n         Y\n----------\n3.333E-001\n\n\n        :X         :Y\n---------- ----------\n  1.5E+000 3.333E-001");
  });

  it("SET NUMFORMAT and COLUMN FORMAT apply to a binary floating column", async () => {
    expect(await transcript("set numformat 999.99\nselect 1.5d a, 2.5f b from dual;\nset numformat \"\"\ncolumn a format 999.999\nselect 1.5d a, 2.5f b from dual;")).toBe("\n      A       B\n------- -------\n   1.50    2.50\n\n\n       A          B\n-------- ----------\n   1.500   2.5E+000");
  });

  it("a PL/SQL block accepts the literals and a BINARY_FLOAT variable keeps single precision", async () => {
    expect(await transcript("variable z binary_double\ndeclare\n  x binary_double := 1.5d;\n  y binary_float := 1/3;\nbegin\n  :z := x * 2 + y;\nend;\n/\nset numwidth 20\nprint z")).toBe("\nPL/SQL procedure successfully completed.\n\n\n                   Z\n--------------------\n3.3333333432674E+000");
  });

  it("the declared length of TO_CHAR and of a concatenation", async () => {
    expect(await transcript("create table bd2 (d binary_double, f binary_float);\ninsert into bd2 values (1.5, 0.1);\ncreate view vbd2 as select to_char(d) c1, to_char(f) c2, d||'x' c3 from bd2;\ndesc vbd2\nset feedback off\nselect * from vbd2;\ndrop view vbd2;\ndrop table bd2;")).toBe("\nTable created.\n\n\n1 row created.\n\n\nView created.\n\n Name                                      Null?    Type\n ----------------------------------------- -------- ----------------------------\n C1                                                 VARCHAR2(40)\n C2                                                 VARCHAR2(40)\n C3                                                 VARCHAR2(41)\n\n\nC1\n----------------------------------------\nC2\n----------------------------------------\nC3\n-----------------------------------------\n1.5E+000\n1.00000001E-001\n1.5E+000x");
  });
});

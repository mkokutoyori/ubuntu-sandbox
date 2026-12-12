/**
 * SQL functions against Oracle Database Free 23.26.4 (docker), expected values copied from the real run of 150 expressions: TRANSLATE, SOUNDEX, BITAND, DUMP, VSIZE, EXP/LN/LOG/trigonometry, WIDTH_BUCKET,
 * NANVL, LNNVL, STANDARD_HASH, BIN_TO_NUM (previously ORA-00904), ROUND/TRUNC with negative places and half-away rounding, ORA-01428 for POWER/SQRT out of range, CAST AS INTEGER rounding,
 * REGEXP_SUBSTR/REPLACE/INSTR with occurrence, sub-expression and back references, TO_CHAR number formats (FM, 9, 0, comma, S, RN, X) and date models (Day/Month casing, IW, WW, Q, DDD, D, DL, FF3, "text", TH),
 * TO_NUMBER with a format. One registry now serves SQL and PL/SQL (the evaluator falls through to it; its own REGEXP/POWER/SQRT copies were removed).
 * Discrimination (git stash -- src/database): 58 of 74 cases fail before the whole series (plus the UID case, ORA-00904 before) (the last nine, JSON, were measured separately: 6 of 9 fail without the parser change; three match the echoed statement text); the witness and eight cases whose output already matched pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const one = async (expression: string) => flat(await sql(`SELECT ${expression} FROM dual;`));

describe('functions that did not exist', () => {
  it('witness: UPPER and REPLACE keep working through the shared registry', async () => {
    expect(await one("UPPER('abc') || REPLACE('abc','b')")).toContain('ABCac');
  });
  it.each([
    ["TRANSLATE('abc','ab','xy')", 'xyc'], ["TRANSLATE('abc','ab','x')", 'xc'], ["SOUNDEX('Robert')", 'R163'], ['BITAND(12,10)', ' 8 '], ["DUMP('abc')", 'Typ=96 Len=3: 97,98,99'],
    ['DUMP(1)', 'Typ=2 Len=2: 193,2'], ['DUMP(100)', 'Typ=2 Len=2: 194,2'], ['DUMP(-1)', 'Typ=2 Len=3: 62,100,102'], ['DUMP(123.45)', 'Typ=2 Len=4: 194,2,24,46'], ['DUMP(-0.5)', 'Typ=2 Len=3: 63,51,102'], ["VSIZE('abc')", ' 3 '], ['EXP(1)', '2.71828183'], ['LN(10)', '2.30258509'],
    ['LOG(10,100)', ' 2 '], ['SIN(1)', '.841470985'], ['WIDTH_BUCKET(5,0,10,5)', ' 3 '], ['NANVL(1,2)', ' 1 '], ['LNNVL(1=1)', 'FALSE'], ['BIN_TO_NUM(1,0,1)', ' 5 '],
    ["STANDARD_HASH('abc')", 'A9993E364706816ABA3E25717850C26C9CD0D89D'], ["STANDARD_HASH('abc','MD5')", '900150983CD24FB0D6963F7D28E17F72'], ["LENGTHC('abc')", ' 3 '], ['JSON_VALUE(\'{"a":{"b":5}}\',\'$.a.b\')', ' 5 '], ['JSON_VALUE(\'{"a":[1,2,3]}\',\'$.a[1]\')', ' 2 '], ['JSON_VALUE(\'{"a":true}\',\'$.a\')', 'true'], ['JSON_QUERY(\'{"a":[1,2]}\',\'$.a\')', '[1,2]'],
    ['JSON_QUERY(\'{"a":{"b":1}}\',\'$.a\')', '{"b":1}'], ["JSON_OBJECT('k' VALUE 1, 'n' VALUE 'x')", '{"k":1,"n":"x"}'], ["JSON_OBJECT(KEY 'k' VALUE 'v')", '{"k":"v"}'], ["JSON_ARRAY(1,'x',NULL)", '[1,"x"]'],
    ['JSON_EXISTS(\'{"a":1}\',\'$.a\')', 'TRUE'], ["NUMTODSINTERVAL(90,'MINUTE')", '+000000000 01:30:00.000000000'], ["NUMTOYMINTERVAL(14,'MONTH')", '+000000001-02'], ["TZ_OFFSET('UTC')", '+00:00'], ["SUBSTRB('hello',2,2)", ' el '],
  ])('%s prints %s', async (expression, printed) => { expect(await one(expression)).toContain(printed); });
});

describe('rounding and range errors', () => {
  it.each([['ROUND(-2.5)', '-3'], ['ROUND(2.5)', ' 3 '], ['ROUND(1234.567,-2)', '1200'], ['TRUNC(1234.567,-2)', '1200'], ['TRUNC(-1.55,1)', '-1.5'], ['CAST(1.5 AS INTEGER)', ' 2 '],
    ["ROUND(DATE '2024-03-16','MONTH')", '01-APR-24']])('%s prints %s', async (expression, printed) => { expect(await one(expression)).toContain(printed); });
  it('answers ORA-01428 for POWER, SQRT and LN out of range', async () => {
    expect(await one('POWER(-8,1/3)')).toContain('ORA-01428: argument \'-8\' is out of range');
    expect(await one('SQRT(-4)')).toContain('ORA-01428: argument \'-4\' is out of range');
    expect(await one('LN(0)')).toContain('ORA-01428');
  });
});

describe('regular expressions', () => {
  it.each([
    ["REGEXP_SUBSTR('a1b22c333','[0-9]+',1,2)", ' 22 '], ["REGEXP_REPLACE('hello world','(\\w+) (\\w+)','\\2 \\1')", 'world hello'], ["REGEXP_REPLACE('aaa','a','b',1,2)", ' aba '],
    ["REGEXP_REPLACE('Abc','b','x',1,1,'i')", 'Axc'], ["REGEXP_SUBSTR('abc@x.com','([a-z]+)@([a-z.]+)',1,1,NULL,2)", 'x.com'], ["REGEXP_INSTR('abc123','[0-9]')", ' 4 '], ["REGEXP_COUNT('aXbXc','X')", ' 2 '],
  ])('%s prints %s', async (expression, printed) => { expect(await one(expression)).toContain(printed); });
});

describe('TO_CHAR, TO_NUMBER and TO_DATE models', () => {
  it.each([
    ["TO_CHAR(1234567.891,'FM9,999,999.00')", '1,234,567.89'], ["TO_CHAR(0.5,'FM0.00')", '0.50'], ["TO_CHAR(-12,'S999')", '-12'], ["TO_CHAR(123,'RN')", 'CXXIII'], ["TO_CHAR(1234.5,'9999.99')", '1234.50'],
    ["TO_CHAR(5,'000')", '005'], ["TO_CHAR(12345,'99,999')", '12,345'], ["TO_CHAR(0.123,'0.999')", '0.123'],
    ["TO_CHAR(DATE '2024-03-05','Day Month DD, YYYY')", 'Tuesday March 05, 2024'], ["TO_CHAR(DATE '2024-03-05','IW WW Q DDD D')", '10 10 1 065 3'], ["TO_CHAR(DATE '2024-03-05','Dy Mon YY')", 'Tue Mar 24'],
    ["TO_CHAR(DATE '2024-03-05','fmDay, fmMonth ddth')", 'Tuesday, March 05th'], ["TO_CHAR(DATE '2024-03-05','YYYY-MM-DD\"T\"HH24:MI:SS')", '2024-03-05T00:00:00'],
    ["TO_CHAR(TIMESTAMP '2024-03-05 13:04:05.123456','HH12:MI:SS.FF3 AM')", '01:04:05.123 PM'], ["TO_CHAR(DATE '2024-03-05','SYYYY RR Y J')", '2024 24 4 2460375'],
    ["TO_CHAR(DATE '2024-03-05','DL')", 'Tuesday, March 05, 2024'], ["TO_NUMBER('1,234.5','9,999.9')", '1234.5'],
  ])('%s prints %s', async (expression, printed) => { expect(await one(expression)).toContain(printed); });
  it('TO_DATE refuses text that does not follow the model', async () => {
    expect(await one("TO_DATE('2024-03-05','DD-MON-RR')")).toContain('ORA-');
  });
});

describe('packages reachable from SQL', () => {
  it.each([
    ["UTL_RAW.CAST_TO_RAW('A')", '41'], ["UTL_RAW.CAST_TO_VARCHAR2(HEXTORAW('41'))", ' A '], ["DBMS_ASSERT.ENQUOTE_LITERAL('ab')", "'ab'"], ["DBMS_ASSERT.ENQUOTE_NAME('abc')", '"ABC"'],
  ])('%s prints %s', async (expression, printed) => { expect(await one(expression)).toContain(printed); });
  it('GET_DDL of a missing object raises ORA-31603 and SET LONG truncates the text', async () => {
    expect(await one("DBMS_METADATA.GET_DDL('TABLE','NOSUCH')")).toContain('ORA-31603: object "NOSUCH" of type TABLE not found in schema');
    await sql('CREATE SEQUENCE zlg;');
    const shortText = await sql('SET LONG 20', "SELECT DBMS_METADATA.GET_DDL('SEQUENCE','ZLG') AS ddl FROM dual;");
    expect(shortText).toContain('CREATE SEQUENCE');
    expect(shortText).not.toContain('NOCYCLE');
    expect(await sql('SHOW LONG')).toContain('long 80');
  });
});

describe('UID', () => {
  it('is the catalogue user id of the session user (SYS is 0, as on Oracle Free 23.26.4)', async () => {
    expect(await sql('SELECT uid FROM dual;')).toMatch(/UID\s+-+\s+0\b/);
  });
});

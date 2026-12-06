/**
 * What a query prints, against Oracle Database Free 23.26.4 (docker), values copied from the real run: a NUMBER is rounded to fit the 10 characters of NUMWIDTH (.333333333, 123456789, 1.2346E+10, .3 for 0.1+0.2),
 * the result of ADD_MONTHS / LAST_DAY / NEXT_DAY / TRUNC / TO_DATE / DATE arithmetic is a DATE shown with NLS_DATE_FORMAT (29-FEB-24), and TIMESTAMP columns, literals and SYSTIMESTAMP print with
 * NLS_TIMESTAMP_FORMAT (05-MAR-24 10.11.12.123456 AM, +02:00 for WITH TIME ZONE) instead of the internal ISO text; a timestamp literal keeps its fraction and its offset when stored.
 * Discrimination (git stash -- src/database): 28 of 41 cases fail before the whole series (3 of them are the timestamp subtraction); the witness and the ten cases whose output already matched pass either way.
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

describe('numbers fit NUMWIDTH 10', () => {
  it('witness: an integer that fits is printed whole', async () => { expect(await one('1000000000')).toContain('1000000000'); });
  it.each([
    ['1/3', '.333333333'], ['2/3', '.666666667'], ['100/3', '33.3333333'], ['12345.6789012', '12345.6789'], ['123456789.12', '123456789'], ['1234567890.5', '1234567891'],
    ['12345678901', '1.2346E+10'], ['0.000012345678', '.000012346'], ['0.0000012345678', '1.2346E-06'], ['-1/3', '-.33333333'], ['-123456789.5', '-123456790'],
    ['9999999999.5', '1.0000E+10'], ['0.99999999999', ' 1 '], ['3.14159265358979', '3.14159265'], ['1e-10', '1.0000E-10'], ['12345678.95', '12345679'], ['0.1+0.2', '.3'],
  ])('prints %s as %s', async (expression, printed) => { expect(await one(expression)).toContain(printed); });
});

describe('dates and timestamps', () => {
  it.each([
    ["ADD_MONTHS(DATE '2024-01-31', 1)", '29-FEB-24'], ["LAST_DAY(DATE '2024-02-10')", '29-FEB-24'], ["NEXT_DAY(DATE '2024-03-05', 'FRIDAY')", '08-MAR-24'],
    ["TRUNC(DATE '2024-03-15', 'MM')", '01-MAR-24'], ["TRUNC(DATE '2024-03-15', 'IW')", '11-MAR-24'], ["DATE '2024-03-05' + 1.5", '06-MAR-24'], ["TO_DATE('05-MAR-24', 'DD-MON-RR')", '05-MAR-24'],
  ])('prints %s as a DATE', async (expression, printed) => { expect(await one(expression)).toContain(printed); });
  it('prints a timestamp literal and TO_TIMESTAMP with nine fractional digits', async () => {
    expect(await one("TO_TIMESTAMP('2024-03-05 10:11:12', 'YYYY-MM-DD HH24:MI:SS')")).toContain('05-MAR-24 10.11.12.000000000 AM');
    expect(await one("TIMESTAMP '2024-03-05 10:00:00' + INTERVAL '1' HOUR")).toContain('05-MAR-24 11.00.00');
  });
  it('prints TIMESTAMP columns with their precision and offset', async () => {
    await sql('CREATE TABLE zd1 (a TIMESTAMP, b TIMESTAMP(3), c TIMESTAMP WITH TIME ZONE, d DATE);',
      "INSERT INTO zd1 VALUES (TIMESTAMP '2024-03-05 10:11:12.123456', TIMESTAMP '2024-03-05 10:11:12.123456', TIMESTAMP '2024-03-05 10:11:12.5 +02:00', DATE '2024-03-05');");
    const out = flat(await sql('SELECT * FROM zd1;'));
    expect(out).toContain('05-MAR-24 10.11.12.123456 AM 05-MAR-24 10.11.12.123 AM 05-MAR-24 10.11.12.500000 AM +02:00 05-MAR-24');
  });
  it('prints SYSTIMESTAMP with its offset and LOCALTIMESTAMP without', async () => {
    expect(await one('SYSTIMESTAMP')).toMatch(/\d{2}-[A-Z]{3}-\d{2} \d{2}\.\d{2}\.\d{2}\.\d{6} [AP]M \+00:00/);
    expect(await one('LOCALTIMESTAMP')).toMatch(/\d{2}-[A-Z]{3}-\d{2} \d{2}\.\d{2}\.\d{2}\.\d{6} [AP]M\s*$|[AP]M \d+ row/);
  });
});

describe('predicates in an aggregate query', () => {
  it('prints a comparison beside an aggregate as TRUE / FALSE', async () => {
    expect(flat(await sql('SELECT COUNT(*) > 0 AS has_rows FROM dba_users;'))).toContain('TRUE');
    expect(flat(await sql('SELECT COUNT(*) < 0 AS neg FROM dba_users;'))).toContain('FALSE');
  });
});

describe('timestamp subtraction', () => {
  it.each([
    ["TIMESTAMP '2024-03-05 10:00:00' - TIMESTAMP '2024-03-04 08:30:00'", '+000000001 01:30:00.000000000'],
    ["TIMESTAMP '2024-03-04 08:30:00.5' - TIMESTAMP '2024-03-05 10:00:00'", '-000000001 01:29:59.500000000'],
    ['SYSTIMESTAMP - SYSTIMESTAMP', '+000000000 00:00:00.000000'],
    ["DATE '2024-03-05' - DATE '2024-03-01'", ' 4 '],
  ])('%s prints %s', async (expression, printed) => { expect(await one(expression)).toContain(printed); });
});

describe('DATE and INTERVAL arithmetic', () => {
  it.each([
    ["DATE '2024-03-05' + INTERVAL '1' MONTH", '05-APR-24'], ["DATE '2024-03-05' - INTERVAL '2' YEAR", '05-MAR-22'], ["DATE '2024-03-05' + INTERVAL '1-2' YEAR TO MONTH", '05-MAY-25'],
    ["INTERVAL '1' MONTH + DATE '2024-03-05'", '05-APR-24'], ["DATE '2024-03-05' + INTERVAL '2' DAY", '07-MAR-24'],
  ])('%s prints %s', async (expression, printed) => { expect(await one(expression)).toContain(printed); });
  it('refuses a month shift that lands on a day the month does not have', async () => {
    expect(await one("DATE '2024-01-31' + INTERVAL '1' MONTH")).toContain('ORA-01839');
  });
});

describe('quoted column aliases keep their case', () => {
  it('prints "abc" and "Mixed Case" as written and an unquoted alias upper-cased', async () => {
    const out = flat(await sql('SELECT 1 "abc", 2 Def, 3 "Mixed Case", COUNT(*) c FROM dual;'));
    expect(out).toContain('abc DEF Mixed Case C');
  });
  it('lets a later query use the quoted alias', async () => {
    expect(flat(await sql('SELECT "d" FROM (SELECT dummy "d" FROM dual);'))).toMatch(/\bd\b -+ X/);
  });
});

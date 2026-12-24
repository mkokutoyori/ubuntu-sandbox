/**
 * What NLS_NUMERIC_CHARACTERS, NLS_CURRENCY, NLS_ISO_CURRENCY and NLS_DATE_LANGUAGE do to a query, against Oracle Database Free 23.26.4 (docker, batteries b77 and b80): the decimal and group characters of TO_CHAR / TO_NUMBER with the G and D
 * elements (the literal . and , of a model stay literal), of an unformatted number (TO_CHAR(n), n || '', the SQL*Plus display of a NUMBER), the L / U / C currency elements (NLS_CURRENCY, NLS_DUAL_CURRENCY, the ISO code of the NLS_ISO_CURRENCY territory),
 * the third argument of TO_CHAR / TO_NUMBER ('nls_numeric_characters=...', 'nls_date_language=...', ORA-12702 for anything else), and the names of days, months and meridians in the session's date language (Day, Dy, Month, Mon, AM, AD in capitalised,
 * upper and lower case; the FM-less padding to the longest name of the language; a DATE column shown with DD-MON-YYYY). The name tables come from setting each of the 85 languages on the container.
 * Not closed (TODO.md): the dotted meridian (A.M.) and its case variants in a non-English language, TO_DATE with a BC date (ORA-01856 on the real box, a garbled year here), the column width of a date format whose names are longer than the English ones, the marker position of ORA-12702 in a number TO_CHAR, TO_DATE reading localised names,
 * the SQL*Plus COLUMN FORMAT masks, the CONCAT function (only the || operator follows the locale), characters the container's client charset prints as `?`.
 * Discrimination (git stash -- src/database): 13 of 15 cases fail before; the witness (the default locale) and the English day names pass either way.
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

const sql = (...lines: string[]) => server.executeCommand(`NLS_LANG=AMERICAN_AMERICA.AL32UTF8 sqlplus -s / as sysdba <<'EOF'\nset pagesize 0 linesize 150\n${lines.join('\n')}\nEXIT\nEOF`);
const last = (out: string) => out.split('\n').map(line => line.trimEnd()).filter(line => line.trim() !== '' && !/selected\.$/.test(line) && !/^(Session|Disconnected)/.test(line)).pop() ?? '';

describe('NLS_NUMERIC_CHARACTERS and the currencies', () => {
  it('witness: the default locale', async () => {
    expect(last(await sql("select to_char(1234567.891,'9G999G999D99') || '|' || to_char(1234.5) from dual;"))).toBe(' 1,234,567.89|1234.5');
  });
  it('G and D follow the session, the literal , and . do not', async () => {
    const out = await sql("alter session set nls_numeric_characters=',.';", "select to_char(1234567.891,'9G999G999D99') || '|' || to_char(1234.5,'9,999.99') from dual;");
    expect(last(out)).toBe(' 1.234.567,89| 1,234.50');
  });
  it('an unformatted number and a concatenation use the decimal character', async () => {
    const out = await sql("alter session set nls_numeric_characters=',.';", "select to_char(1234.5) || '|' || (1234.5 || '') from dual;");
    expect(last(out)).toBe('1234,5|1234,5');
  });
  it('SQL*Plus shows a NUMBER with the decimal character', async () => {
    expect(last(await sql("alter session set nls_numeric_characters=', ';", 'select 1234.5 from dual;'))).toBe('    1234,5');
  });
  it('TO_NUMBER reads G and D, refuses the other decimal character without a model', async () => {
    const out = await sql("alter session set nls_numeric_characters=',.';", "select to_number('1.234,5','9G999D9') from dual;", "select to_number('1234.5') from dual;");
    expect(out).toContain('1234,5');
    expect(out).toContain('ORA-01722');
  });
  it('L, U and C take the currency, the dual currency and the ISO code of the territory', async () => {
    const out = await sql("alter session set nls_currency='EUR';", "alter session set nls_iso_currency='GERMANY';", "select to_char(1234.5,'L9999D9') || '|' || to_char(1234.5,'C9999') from dual;");
    expect(last(out).replace(/\s+/g, '')).toBe('EUR1234.5|EUR1235');
  });
  it('the third argument of TO_CHAR sets the characters and the currency for one call', async () => {
    expect(last(await sql("select to_char(1234.5,'9G999D99','nls_numeric_characters=''xy''') from dual;"))).toBe(' 1y234x50');
    expect(last(await sql("select to_char(1234.5,'L9999','nls_currency=''Fr''') from dual;")).trim()).toBe('Fr1235');
  });
  it('an unknown NLS parameter string is ORA-12702', async () => {
    expect(await sql("select to_char(1234.5,'9G999D99','nls_foo=bogus') from dual;")).toContain('ORA-12702: invalid NLS parameter string used in SQL function');
    expect(await sql("select to_char(date '2024-03-05','Day','nls_date_language=bogus') from dual;")).toContain('ORA-12702');
  });
});

describe('NLS_DATE_LANGUAGE', () => {
  it('English day names', async () => {
    expect(last(await sql("select to_char(date '2024-03-05','Day-Mon') from dual;"))).toBe('Tuesday  -Mar');
  });
  it('French names, abbreviations and padding to the longest name', async () => {
    const out = await sql("alter session set nls_date_language=french;", "select to_char(date '2024-03-05','Day Month Dy Mon DAY MONTH') from dual;");
    expect(last(out)).toBe('Mardi    Mars      Mar. Mars  MARDI    MARS');
  });
  it('the fill mode drops the padding', async () => {
    const out = await sql("alter session set nls_date_language=french;", "select to_char(date '2024-03-05','fmDay Month day month') from dual;");
    expect(last(out)).toBe('Mardi Mars mardi mars');
  });
  it('a DATE column follows the language', async () => {
    const out = await sql("alter session set nls_date_language=french;", "alter session set nls_date_format='DD-Mon-YYYY';", "select date '2024-12-25' from dual;");
    expect(last(out)).toBe('25-Déc. -2024');
  });
  it('the third argument of TO_CHAR names the language for one call', async () => {
    expect(last(await sql("select to_char(date '2024-03-05','fmDay','NLS_DATE_LANGUAGE = SPANISH') from dual;"))).toBe('Martes');
    expect(last(await sql("select to_char(date '2024-03-05','fmMonth','nls_date_language=german') from dual;"))).toBe('März');
  });
  it('non-Latin names', async () => {
    const out = await sql("alter session set nls_date_language=russian;", "select to_char(date '2024-03-05','fmDay fmMonth') from dual;");
    expect(last(out)).toBe('Вторник Март');
  });
  it('the AD marker of a language', async () => {
    const out = await sql("alter session set nls_date_language=french;", "select to_char(date '2024-03-05','AD') from dual;");
    expect(last(out)).toBe('APR.J.-C.');
  });
});

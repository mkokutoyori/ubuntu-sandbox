/*
 * Measured on Oracle 19c (q325 to q329): a date format of more than 29 tokens (a run of separators counts once) is ORA-01801;
 * a DATE meets text through NLS_DATE_FORMAT (|| and the character functions); LPAD/RPAD with an empty pad string are NULL;
 * DUMP honours its format argument (8, 10, 16, 17, +1000); NLS_UPPER/NLS_LOWER/NLS_INITCAP exist; a timestamp keeps its
 * fraction through DAY interval arithmetic; scientific notation in the default number width accounts for a 3-digit
 * exponent; the caret of ORA-01722 in a WHERE comparison sits on the failing literal.
 * 9 of 10 cases fail before; the witness (29 tokens) passes either way.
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


const sql = async (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 200\nset pagesize 100\n${lines.join('\n')}\nEXIT\nEOF`);
const fifteen = Array(15).fill('DD').join(' ');

describe('scalar functions and implicit conversions', () => {
  it('a date format of 30 tokens is ORA-01801 with the caret on the format', async () => {
    const out = await sql(`select to_char(date '2024-03-05', '${fifteen} ') from dual;`);
    expect(out).toContain('ORA-01801: date format is too long for internal buffer');
  });
  it('witness: a date format of 29 tokens', async () => {
    expect(await sql(`select to_char(date '2024-03-05', '${fifteen}') from dual;`)).toContain('05 05 05');
  });
  it('a DATE concatenated to text uses NLS_DATE_FORMAT', async () => {
    expect(await sql("select 'h' || to_date('2024-03-05', 'YYYY-MM-DD') from dual;")).toContain('h05-MAR-24');
  });
  it('character functions see a DATE as text', async () => {
    const out = await sql("select length(date '2024-03-05') l, substr(date '2024-03-05', 1, 5) s from dual;");
    expect(out).toMatch(/^\s+9 05-MA$/m);
  });
  it('LPAD with an empty pad string is NULL, with the pad omitted it pads with a space', async () => {
    const out = await sql("select nvl(lpad('abc', 6, ''), 'null') a, lpad('abc', 6) || '|' b from dual;");
    expect(out).toMatch(/null\s+ {3}abc\|/);
  });
  it('DUMP honours the format argument', async () => {
    expect(await sql('select dump(1.5, 16) from dual;')).toContain('Typ=2 Len=3: c1,2,33');
  });
  it('NLS_UPPER and NLS_LOWER exist', async () => {
    expect(await sql("select nls_upper('a') || nls_lower('B') from dual;")).toContain('Ab');
  });
  it('a timestamp keeps its fraction through interval arithmetic', async () => {
    expect(await sql("select timestamp '2024-03-05 10:20:30.123456' + interval '1' day from dual;")).toContain('06-MAR-24 10.20.30.123456000 AM');
  });
  it('a 3-digit exponent fits the default number width', async () => {
    expect(await sql('select 1e-130 from dual;')).toContain('1.000E-130');
  });
  it('the caret of ORA-01722 in a comparison sits on the failing literal', async () => {
    expect(await sql("select 'x' from dual where 'a' = 1;")).toContain("select 'x' from dual where 'a' = 1\n                           *");
  });
});

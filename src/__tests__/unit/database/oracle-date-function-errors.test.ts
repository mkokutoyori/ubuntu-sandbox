/**
 * Date and number function errors against Oracle Database Free 23.26.4 (docker), b162 battery: ORA-01843 reads "An invalid month was specified."; NEXT_DAY with a bad weekday is ORA-01846 and TRUNC/ROUND with a bad
 * unit ORA-01821 (caret under the literal); DATE + DATE is ORA-00975 (caret under +); ORA-01428 points at the argument; EXTRACT(HOUR FROM DATE) is ORA-30076; CAST of a character literal to DATE follows
 * NLS_DATE_FORMAT (ORA-01861); TO_CHAR(number, fmt) of constants is typed by its model, not by its value (TM is 64 wide, FM0000 is 5).
 * Discrimination (git stash -- src/database): 9 of 10 cases fail before; the witness (TRUNC with a valid unit) passes either way.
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

const CAPTION = 'ERROR at line 1:';
const refusal = (statement: string, caret: number, message: string) => `${statement}\n${' '.repeat(caret)}*\n${CAPTION}\n${message}`;
const FORMAT = "alter session set nls_date_format='DD-MON-YYYY HH24:MI:SS';";

describe('date and number function errors', () => {
  it('WITNESS: TRUNC with a valid unit', async () => {
    expect(await sql(FORMAT, "select trunc(date '2024-03-15','MM') from dual;")).toContain('01-MAR-2024 00:00:00');
  });
  it.each([
    ["select to_date('2024-13-01','YYYY-MM-DD') from dual", 15, 'ORA-01843: An invalid month was specified.'],
    ["select next_day(date '2024-03-05','NOPE') from dual", 34, 'ORA-01846: not a valid day of the week'],
    ["select trunc(date '2024-03-15','NOPE') from dual", 31, 'ORA-01821: date format not recognized'],
    ["select date '2024-03-15' + date '2024-03-10' from dual", 25, 'ORA-00975: date + date not allowed'],
    ['select power(2,0.5), sqrt(-1) from dual', 26, 'ORA-01428: Argument -1 is out of range.'],
    ['select ln(0) from dual', 10, 'ORA-01428: Argument 0 is out of range.'],
    ["select cast('2024-03-15' as date) from dual", 12, 'ORA-01861: literal does not match format string'],
    ["select extract(hour from date '2024-03-15') from dual", 25, 'ORA-30076: invalid extract field for extract source'],
  ])('%s', async (statement, caret, message) => {
    expect(await sql(FORMAT, `${statement};`)).toContain(refusal(statement, caret, message));
  });
  it('TO_CHAR of constants is typed by its model', async () => {
    const out = await sql(FORMAT, "select to_char(12,'FM0000') from dual;", "select to_char(1e10,'TM') from dual;");
    expect(out).toContain(`TO_CH\n-----\n0012`);
    expect(out).toContain(`TO_CHAR(1E10,'TM')\n${'-'.repeat(64)}\n10000000000`);
  });
});

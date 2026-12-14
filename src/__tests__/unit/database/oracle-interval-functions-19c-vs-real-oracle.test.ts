/**
 * Interval functions and arithmetic, measured on Oracle 19c (ora19, 19.9): TO_DSINTERVAL and TO_YMINTERVAL (SQL and ISO 8601 forms,
 * ORA-01867 with the caret under the argument), interval +/- interval and interval * or / a number (the column keeps the widest
 * interval type, so a SQL*Plus heading is 75 wide), EXTRACT(HOUR|MINUTE|SECOND|DAY|YEAR|MONTH FROM interval), CAST(text AS INTERVAL
 * ...) with its precisions, the ORA-01839 caret under the operator, and `2**3` is ORA-00936 at the second star. Before the change
 * TO_*INTERVAL were ORA-00904, interval arithmetic ORA-01722, EXTRACT from an interval returned no row and CAST AS INTERVAL was ORA-00902:
 * 8 of 9 cases fail; the witness (NUMTODSINTERVAL alone) passes either way.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', ...lines);

const flat = (out: string) => out.replace(/\s+/g, ' ').trim();

describe('interval functions', () => {
  it('witness: NUMTODSINTERVAL alone', async () => {
    expect(flat(await sql("SELECT numtodsinterval(90,'MINUTE') FROM dual;"))).toContain('+000000000 01:30:00.000000000');
  });
  it('TO_DSINTERVAL reads the SQL and ISO forms', async () => {
    expect(flat(await sql("SELECT to_dsinterval('1 02:03:04') FROM dual;", "SELECT to_dsinterval('P1DT2H3M4S') FROM dual;"))).toContain('+000000001 02:03:04.000000000 +000000001 02:03:04.000000000');
  });
  it('TO_YMINTERVAL reads the SQL and ISO forms', async () => {
    expect(flat(await sql("SELECT to_yminterval('01-02') FROM dual;", "SELECT to_yminterval('P1Y2M') FROM dual;"))).toContain('+000000001-02 +000000001-02');
  });
  it('a bad interval is ORA-01867 with the caret under the argument', async () => {
    const out = await sql("SELECT to_dsinterval('x') FROM dual;");
    expect(out).toContain('ORA-01867: the interval is invalid');
    const lines = out.split('\n');
    const at = lines.findIndex(line => line.startsWith('SELECT to_dsinterval'));
    expect(lines[at + 1].indexOf('*')).toBe(lines[at].indexOf("'x'"));
  });
  it('interval arithmetic keeps the interval', async () => {
    expect(flat(await sql("SELECT numtodsinterval(1,'DAY') + numtodsinterval(1,'HOUR') FROM dual;"))).toContain('+000000001 01:00:00.000000000');
    expect(flat(await sql("SELECT numtoyminterval(1,'YEAR') * 2 FROM dual;"))).toContain('+000000002-00');
    expect(flat(await sql("SELECT numtodsinterval(5,'HOUR') / 2 FROM dual;"))).toContain('+000000000 02:30:00.000000000');
  });
  it('EXTRACT reads the fields of an interval', async () => {
    expect(flat(await sql("SELECT extract(hour FROM numtodsinterval(90,'MINUTE')), extract(minute FROM numtodsinterval(90,'MINUTE')) FROM dual;"))).toContain('1 30');
    expect(flat(await sql("SELECT extract(month FROM numtoyminterval(14,'MONTH')) FROM dual;"))).toContain('2');
  });
  it('CAST AS INTERVAL applies the declared precisions', async () => {
    expect(flat(await sql("SELECT cast('1 02:03:04' AS interval day TO second) FROM dual;"))).toContain('+01 02:03:04.000000');
    expect(flat(await sql("SELECT cast(numtodsinterval(90,'MINUTE') AS interval day(2) TO second(0)) FROM dual;"))).toContain('+00 01:30:00');
    expect(await sql("SELECT cast('x' AS interval day TO second) FROM dual;")).toContain('ORA-01867');
  });
  it('ORA-01839 puts the caret under the operator', async () => {
    const out = await sql("SELECT date '2024-01-31' + to_yminterval('00-01') FROM dual;");
    const lines = out.split('\n');
    const at = lines.findIndex(line => line.startsWith('SELECT date'));
    expect(out).toContain('ORA-01839');
    expect(lines[at + 1].indexOf('*')).toBe(lines[at].indexOf('+'));
  });
  it('2**3 is ORA-00936 at the second star', async () => {
    const out = await sql('SELECT 2**3 FROM dual;');
    const lines = out.split('\n');
    const at = lines.findIndex(line => line.startsWith('SELECT 2'));
    expect(out).toContain('ORA-00936: missing expression');
    expect(lines[at + 1].indexOf('*')).toBe(lines[at].indexOf('*') + 1);
  });
});

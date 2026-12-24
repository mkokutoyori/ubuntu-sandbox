/**
 * TO_CHAR of a zero or of a value that rounds to zero, EXTRACT(SECOND) and CAST with a length or a precision, against Oracle Database Free 23.26.4 (docker, batteries b87, b88): `to_char(0,'9')` is ` 0`, FM9.99 of 0 is `0.`, FM.99 is `.`,
 * FM9999.00 is `.00`, FM9.99 of -0.001 is `-0.`, FM9.99 of 1 is `1.` (the point stays when the fraction is stripped), EXTRACT(SECOND FROM timestamp) keeps the fraction (12.5), CAST(12 AS VARCHAR2(1)) is ORA-25137, CAST('abc' AS VARCHAR2(2)) cuts
 * to `ab`, CAST(123.456 AS NUMBER(5,1)) rounds, a number too wide for NUMBER(2) is ORA-01438, and the error marker is under the operand of the CAST.
 * `+`, `-` and `||` are one precedence level (`1 + 2 || 3 + 4` is 37, `'a' || 1 + 1` is ORA-01722 where the parser answered ORA-00923).
 * Not closed (TODO.md): ORA-01801 for CAST(SYSDATE AS VARCHAR2(3)) (a DATE value is a text in the engine), the 23ai wording of ORA-01438 / ORA-01722 under CAST, to_char of an integer above 2^53 (JavaScript number), ASCIISTR, COMPOSE, RATIO_TO_REPORT,
 * TO_BINARY_DOUBLE / TO_BINARY_FLOAT and the 1.5f / 2.5d literals.
 * Discrimination (git stash -- src/database): 8 of 10 cases fail before; the witness (a non-zero model) and the plain CAST pass either way.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset pagesize 0 linesize 200\n${lines.join('\n')}\nEXIT\nEOF`);
const bracketed = (expression: string) => `select '[' || ${expression} || ']' from dual;`;

describe('TO_CHAR of zero', () => {
  it('witness: a non-zero value with a fraction', async () => {
    expect(await sql(bracketed("to_char(0.5,'FM9.99') || '|' || to_char(0.5,'9.99')"))).toContain('[.5|  .50]');
  });
  it('zero in a model of nines', async () => {
    const out = await sql(bracketed("to_char(0,'9.99') || '|' || to_char(0,'FM9.99') || '|' || to_char(0,'FM999') || '|' || to_char(0,'9') || '|' || to_char(0.4,'FM9')"));
    expect(out).toContain('[  .00|0.|0| 0|0]');
  });
  it('zero without an integer slot or with zero slots', async () => {
    const out = await sql(bracketed("to_char(0,'FM.99') || '|' || to_char(0,'FM9999.00') || '|' || to_char(0,'FM90.99') || '|' || to_char(0,'FM999,999')"));
    expect(out).toContain('[.|.00|0.|0]');
  });
  it('the point stays when the fraction is stripped, and a tiny negative keeps its sign', async () => {
    const out = await sql(bracketed("to_char(1,'FM9.99') || '|' || to_char(0.001,'FM9.99') || '|' || to_char(-0.001,'FM9.99')"));
    expect(out).toContain('[1.|0.|-0.]');
  });
});

describe('EXTRACT(SECOND)', () => {
  it('keeps the fraction of the seconds', async () => {
    const out = await sql("select extract(second from timestamp '2024-03-05 10:11:12.5') || '|' || extract(second from timestamp '2024-03-05 10:11:12.123456') || '|' || extract(minute from timestamp '2024-03-05 10:11:12.5') from dual;");
    expect(out).toContain('12.5|12.123456|11');
  });
});

describe('CAST with a length or a precision', () => {
  it('a number that does not fit VARCHAR2(1) is ORA-25137, the error marker under the operand', async () => {
    const out = await sql('select cast(12 as varchar2(1)) from dual;');
    expect(out).toContain('ORA-25137: Data value out of range');
    expect(out).toMatch(/\n {12}\*\n/);
  });
  it('a text is cut silently, a number rounds to its scale, an overflow is ORA-01438', async () => {
    const out = await sql(bracketed("cast('abc' as varchar2(2)) || '|' || cast('abc' as char(2)) || '|' || cast(123.456 as number(5,1))"), 'select cast(123.456 as number(2)) from dual;');
    expect(out).toContain('[ab|ab|123.5]');
    expect(out).toContain('ORA-01438');
  });
  it('a plain CAST is unchanged', async () => {
    expect(await sql(bracketed("(cast('12' as number) + 1) || '|' || cast(1.5 as int)"))).toContain('[13|2]');
  });
});

describe('+, - and || share one precedence level, left to right', () => {
  it('the result of 1 + 2 || 3 + 4 is 37 and \'1\' || \'2\' + 3 is 15', async () => {
    const out = await sql('select 1 + 2 || 3 + 4 from dual;', "select '1' || '2' + 3 from dual;");
    expect(out).toMatch(/\b37\b/);
    expect(out).toMatch(/\b15\b/);
  });
  it("'a' || 1 + 1 adds to a text and is ORA-01722, not a syntax error", async () => {
    const out = await sql("select 'a' || 1 + 1 from dual;");
    expect(out).toContain('ORA-01722');
    expect(out).not.toContain('ORA-00923');
  });
});

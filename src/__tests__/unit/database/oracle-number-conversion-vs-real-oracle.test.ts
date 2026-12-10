/**
 * Number conversions and TO_CHAR number formats against Oracle Database Free 23.26.4 (docker), b108/b109/b110 batteries: a string that is not a number is ORA-01722 followed by ORA-03302, naming the first offending
 * character and the whole value, caret on the literal (the simulator printed "invalid number" with the caret at column 1); TO_CHAR(-5,'999') is '  -5', 'S999' gives '  -5' / '  +5', '999PR' gives '  <5>', hexadecimal
 * shows no leading zero unless the model starts with 0 (XXXX of 123 is '   7B', 0XXX ' 007B') and a lower case x gives lower case digits.
 * Discrimination (git stash -- src/database): 6 of 7 cases fail before; the witness (a valid TO_NUMBER) passes either way.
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
const caretLine = (out: string, echoed: string) => { const lines = out.split('\n'); return lines[lines.indexOf(echoed) + 1]; };
const shown = async (expression: string) => (await sql('SET PAGESIZE 0', 'SET FEEDBACK OFF', `SELECT '[' || ${expression} || ']' FROM dual;`)).match(/\[.*\]/)?.[0];

describe('number conversions and formats', () => {
  it('WITNESS: a valid TO_NUMBER', async () => {
    expect(await shown("TO_NUMBER('12')")).toBe('[12]');
  });
  it('TO_NUMBER of text names the first offending character and the value', async () => {
    const out = await sql("SELECT TO_NUMBER('12abc') FROM dual;");
    expect(out).toContain("ORA-01722: unable to convert string value containing 'a' to a number:\nORA-03302: (ORA-01722 details) invalid string value: 12abc");
    expect(caretLine(out, "SELECT TO_NUMBER('12abc') FROM dual")).toBe(`${' '.repeat(17)}*`);
  });
  it('the offending character of other texts', async () => {
    expect(await sql("SELECT TO_NUMBER('1,2') FROM dual;")).toContain("containing ',' to a number");
    expect(await sql("SELECT TO_NUMBER('1 2') FROM dual;")).toContain("containing '2' to a number");
    expect(await sql("SELECT TO_NUMBER('x1') FROM dual;")).toContain("containing 'x' to a number");
  });
  it('a comparison of a number with a text literal', async () => {
    const out = await sql("SELECT * FROM dual WHERE 1 = '1x';");
    expect(out).toContain("ORA-01722: unable to convert string value containing 'x' to a number:");
    expect(caretLine(out, "SELECT * FROM dual WHERE 1 = '1x'")).toBe(`${' '.repeat(29)}*`);
  });
  it("'999' and 'S999' keep the sign position", async () => {
    expect(await shown("TO_CHAR(-5, '999')")).toBe('[  -5]');
    expect(await shown("TO_CHAR(-5, 'S999')")).toBe('[  -5]');
    expect(await shown("TO_CHAR(5, 'S999')")).toBe('[  +5]');
  });
  it("'999PR' of a negative number", async () => {
    expect(await shown("TO_CHAR(-5, '999PR')")).toBe('[  <5>]');
  });
  it('hexadecimal models', async () => {
    expect(await shown("TO_CHAR(123, 'XXXX')")).toBe('[   7B]');
    expect(await shown("TO_CHAR(123, '0XXX')")).toBe('[ 007B]');
    expect(await shown("TO_CHAR(255, 'xx')")).toBe('[ ff]');
  });
});

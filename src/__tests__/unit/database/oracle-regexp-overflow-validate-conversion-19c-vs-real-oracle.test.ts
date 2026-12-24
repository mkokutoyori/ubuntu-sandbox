/*
 * Measured on Oracle 19c EE 19.9 (non-CDB ORCLCDB) with the same statements:
 * regular expression syntax errors ORA-12725..ORA-12732 positioned on the pattern,
 * ORA-01426 for results and literals beyond 9.99..E125, TO_CHAR of a RAW (ORA-00932),
 * the EEEE format without digit slots (ORA-01481), VALIDATE_CONVERSION (0/1, NULL is 1,
 * ORA-43908 for a non-convertible output type, ORA-43910 for a precision).
 * Before the fix 8 of 9 cases fail; the witness (valid pattern) passes either way.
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


describe('regexp, overflow and VALIDATE_CONVERSION against 19c', () => {
  it('a valid pattern still matches (witness)', async () => {
    expect(await sql("select regexp_instr('abc','b') x from dual;")).toContain('2');
  });
  it.each([
    ["'('", 'ORA-12725: unmatched parentheses in regular expression'],
    ["'['", 'ORA-12726: unmatched bracket in regular expression'],
    ["'a{2,1}'", 'ORA-12732: invalid interval value in regular expression'],
    ["'\\1'", 'ORA-12727: invalid back reference in regular expression'],
    ["'[[:foo:]]'", 'ORA-12729: invalid character class in regular expression'],
    ["'[b-a]'", 'ORA-12728: invalid range in regular expression'],
  ])('regexp_instr pattern %s', async (pattern, message) => {
    expect(await sql(`select regexp_instr('a',${pattern}) x from dual;`)).toContain(message);
  });
  it('to_char of a RAW, EEEE without digits and numeric overflow', async () => {
    expect(await sql("select to_char(hextoraw('61')) x from dual;")).toContain('ORA-00932: inconsistent datatypes: expected NUMBER got BINARY');
    expect(await sql("select to_char(123,'EEEE') x from dual;")).toContain('ORA-01481: invalid number format model');
    expect(await sql('select 1e125*1e125 x from dual;')).toContain('ORA-01426: numeric overflow');
    expect(await sql('select cast(1e126 as number) x from dual;')).toContain('ORA-01426: numeric overflow');
  });
  it('VALIDATE_CONVERSION answers 0, 1 and refuses unsupported targets', async () => {
    expect(await sql("select validate_conversion('x' as number) x, validate_conversion(null as number) y from dual;")).toMatch(/0\s+1/);
    expect(await sql("select validate_conversion('abc' as varchar2(2)) b from dual;")).toContain('ORA-43908: invalid output data type');
    expect(await sql("select validate_conversion('abc' as number(3)) b from dual;")).toContain('ORA-43910: precision is not supported by Validate_Conversion operator');
  });
});

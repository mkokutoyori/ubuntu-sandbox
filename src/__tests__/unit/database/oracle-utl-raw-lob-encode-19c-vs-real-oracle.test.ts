/**
 * Measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), batteries b132 and b133: UTL_RAW CONCAT, SUBSTR (negative position, ORA-06502 + ORA-06512 beyond the end), BIT_AND/OR/XOR (the longer operand's tail is appended), REVERSE, COMPARE (pad byte), CAST_TO/FROM_BINARY_INTEGER (endianness), DBMS_LOB.COMPARE, UTL_ENCODE.BASE64_ENCODE/DECODE, UTL_I18N.STRING_TO_RAW (an unknown character set answers NULL), DBMS_ASSERT.ENQUOTE_LITERAL (a lone quote is ORA-06502) and the ORA-06512 trailer of SIMPLE_SQL_NAME.
 * Discrimination (git stash -- src/database): 17 of 19 cases fail before; the two witnesses (UTL_RAW.LENGTH, DBMS_ASSERT.ENQUOTE_NAME) pass either way.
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

describe('19c UTL_RAW, DBMS_LOB.COMPARE, UTL_ENCODE, DBMS_ASSERT', () => {
  it('WITNESS: UTL_RAW.LENGTH and ENQUOTE_NAME', async () => {
    expect((await sql("select utl_raw.length(hextoraw('616263')) from dual;")).trim()).toBe('3');
    expect((await sql("select dbms_assert.enquote_name('abc') from dual;")).trim()).toBe('"ABC"');
  });

  it.each([
    ["utl_raw.concat(hextoraw('61'),hextoraw('62'))", '6162'],
    ["utl_raw.substr(hextoraw('616263'),2,1)", '62'],
    ["utl_raw.substr(hextoraw('616263'),-2)", '6263'],
    ["utl_raw.bit_and(hextoraw('0F'),hextoraw('3C'))", '0C'],
    ["utl_raw.bit_and(hextoraw('0FF0'),hextoraw('3C'))", '0CF0'],
    ["utl_raw.bit_or(hextoraw('0F'),hextoraw('F000'))", 'FF00'],
    ["utl_raw.bit_xor(hextoraw('0F'),hextoraw('FF'))", 'F0'],
    ["utl_raw.reverse(hextoraw('010203'))", '030201'],
    ["utl_raw.compare(hextoraw('0102'),hextoraw('0103'))", '2'],
    ["utl_raw.compare(hextoraw('01'),hextoraw('0100'))", '0'],
    ["utl_raw.cast_to_binary_integer(hextoraw('00000010'))", '16'],
    ["utl_raw.cast_from_binary_integer(16)", '00000010'],
    ["utl_raw.cast_from_binary_integer(1,2)", '01000000'],
    ["utl_encode.base64_encode(utl_raw.cast_to_raw('abc'))", '59574A6A'],
    ["dbms_lob.compare(to_clob('a'),to_clob('b'))", '-1'],
    ["dbms_assert.enquote_literal('ab')", "'ab'"],
  ])('%s is %s', async (expression, expected) => {
    expect((await sql(`select ${expression} from dual;`)).trim()).toBe(expected);
  });

  it('UTL_RAW.SUBSTR beyond the end raises ORA-06502 with the UTL_RAW trailer', async () => {
    const out = await sql("select utl_raw.substr(hextoraw('616263'),5) from dual;");
    expect(out).toContain('ORA-06502: PL/SQL: numeric or value error');
    expect(out).toContain('ORA-06512: at "SYS.UTL_RAW", line 380');
  });

  it('a lone quote in ENQUOTE_LITERAL is ORA-06502 and SIMPLE_SQL_NAME carries its trailer', async () => {
    expect(await sql("select dbms_assert.enquote_literal('ab''c') from dual;")).toContain('ORA-06512: at "SYS.DBMS_ASSERT", line 583');
    expect(await sql("select dbms_assert.simple_sql_name('a b') from dual;")).toContain('ORA-06512: at "SYS.DBMS_ASSERT", line 215');
  });
});

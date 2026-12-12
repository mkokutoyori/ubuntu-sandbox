/**
 * Batteries b37/b38 against Oracle Database Free 23.26.4 (docker): ALTER SESSION SET of a session-modifiable parameter (cursor_sharing, optimizer_mode, statistics_level) is read back by V$PARAMETER (ISMODIFIED MODIFIED, enumerations upper-cased)
 * and SHOW PARAMETER, statistics_level validates its value (ORA-00096), the NLS parameters V$PARAMETER lists are the 17 real ones (empty when unset, NLS_COMP BINARY, nls_nchar_conv_excp a string, no nls_characterset), SHOW PARAMETER sorts by name,
 * the spfile-set parameters have ISDEFAULT FALSE, ORA-01882 reads "time zone region not found", an ALTER SESSION on an unknown container is ERROR: ORA-65011, and SERIALIZABLE as SYS is ORA-08178.
 * Discrimination (git stash -- src/database): 8 of 9 cases fail before; the witness (ALTER SESSION SET cursor_sharing=force is accepted) passes either way.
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
const flat = (text: string) => text.replace(/\n+/g, '\n').replace(/virtual column\nexpression/, 'virtual column expression');


describe('session parameters', () => {
  it('WITNESS: ALTER SESSION SET cursor_sharing is accepted', async () => {
    expect(await sql('alter session set cursor_sharing=force;')).toContain('Session altered.');
  });
  it('V$PARAMETER reads the session value back', async () => {
    const out = await sql('alter session set cursor_sharing=force;', "select 'X'||value||'|'||ismodified||'X' from v$parameter where name='cursor_sharing';", "select 'Y'||value||'|'||ismodified||'Y' from v$system_parameter where name='cursor_sharing';");
    expect(out).toContain('XFORCE|MODIFIEDX');
    expect(out).toContain('YEXACT|FALSEY');
  });
  it('SHOW PARAMETER reads an enumeration upper-cased', async () => {
    expect(await sql('alter session set optimizer_mode=first_rows_10;', 'show parameter optimizer_mode')).toContain('FIRST_ROWS_10');
  });
  it('statistics_level is validated and stored', async () => {
    const out = await sql('alter session set statistics_level=nope;', 'alter session set statistics_level=all;', 'show parameter statistics_level');
    expect(out.replace(/\n+/g, ' ')).toContain('ORA-00096: invalid value NOPE for parameter statistics_level, must be from among ALL, TYPICAL, BASIC');
    expect(out).toMatch(/statistics_level\s+string\s+ALL/);
    expect(out).toMatch(/client_statistics_level\s+string\s+TYPICAL/);
  });
  it('the NLS parameters are the real ones', async () => {
    const out = await sql("select 'X'||count(*)||'X' from v$parameter where name like 'nls%';", "select 'Y'||nvl(value,'-')||'Y' from v$parameter where name='nls_date_format';", "select 'Z'||type||'Z' from v$parameter where name='nls_nchar_conv_excp';");
    expect(out).toContain('X17X');
    expect(out).toContain('Y-Y');
    expect(out).toContain('Z2Z');
  });
  it('SHOW PARAMETER sorts by name', async () => {
    const out = await sql('show parameter nls_');
    expect(out.indexOf('nls_language')).toBeLessThan(out.indexOf('nls_length_semantics'));
  });
  it('open_cursors is not a default', async () => {
    expect(await sql("select 'X'||isdefault||'X' from v$parameter where name='open_cursors';")).toContain('XFALSEX');
  });
  it('ORA-01882 wording and ORA-65011 header', async () => {
    const out = await sql("alter session set time_zone='Nowhere/Land';", 'alter session set container=nope;');
    expect(out).toContain('ORA-01882: time zone region not found');
    expect(out).toContain('ERROR:\nORA-65011: Pluggable database NOPE does not exist.');
  });
  it('SERIALIZABLE as SYS is ORA-08178', async () => {
    expect(await sql('alter session set isolation_level=serializable;')).toContain('ERROR:\nORA-08178: illegal SERIALIZABLE clause specified for user INTERNAL');
  });
});

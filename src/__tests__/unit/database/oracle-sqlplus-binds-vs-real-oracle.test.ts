/**
 * SQL*Plus client state against Oracle Database Free 23.26.4 (docker), one script on both sides: bind variables (VARIABLE b NUMBER; EXEC :b := 7; BEGIN :s := 'hi'; END; then PRINT b s and SELECT :b) were declared
 * and never given a value (the block failed with PLS-00103 and a query printed :B), UNDEFINE was an unknown command, SET NUMWIDTH / SHOW NUMWIDTH were refused, and DEFINE listed a value without its (CHAR) type.
 * Discrimination (git stash -- src/database): 6 of 7 cases fail before the fix; the witness (VARIABLE declares silently) passes either way.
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

describe('bind variables', () => {
  it('witness: VARIABLE declares silently and PRINT of an unset number is empty', async () => {
    expect(flat(await sql('VARIABLE b NUMBER', 'PRINT b'))).toMatch(/B -+/);
  });
  it('EXEC assigns a NUMBER bind and PRINT shows it', async () => {
    const out = flat(await sql('VARIABLE b NUMBER', 'EXEC :b := 7', 'PRINT b'));
    expect(out).toContain('PL/SQL procedure successfully completed.');
    expect(out).toMatch(/B -+ 7/);
  });
  it('a block assigns a VARCHAR2 bind', async () => {
    expect(flat(await sql('VARIABLE s VARCHAR2(10)', "BEGIN :s := 'hi'; END;", '/', 'PRINT s'))).toMatch(/S -+ hi/);
  });
  it('a query reads a bind', async () => {
    expect(flat(await sql('VARIABLE b NUMBER', 'EXEC :b := 7', 'SELECT :b + 1 AS next FROM dual;'))).toMatch(/NEXT -+ 8/);
  });
  it('an EXEC reads and updates the same bind', async () => {
    expect(flat(await sql('VARIABLE b NUMBER', 'EXEC :b := 2', 'EXEC :b := :b * 5', 'PRINT b'))).toMatch(/B -+ 10/);
  });
});

describe('substitution variables and SET', () => {
  it('lists a DEFINE with its type and UNDEFINE removes it', async () => {
    const out = flat(await sql('DEFINE x = 5', 'DEFINE x', 'UNDEFINE x', 'DEFINE x'));
    expect(out).toContain('DEFINE X = "5" (CHAR)');
    expect(out).toContain('SP2-0135: symbol x is UNDEFINED');
  });
  it('SET NUMWIDTH widens the number column and SHOW NUMWIDTH reports it', async () => {
    const out = flat(await sql('SET NUMWIDTH 15', 'SELECT 1/3 FROM dual;', 'SHOW NUMWIDTH'));
    expect(out).toContain('.33333333333333');
    expect(out).toContain('numwidth 15');
  });
});

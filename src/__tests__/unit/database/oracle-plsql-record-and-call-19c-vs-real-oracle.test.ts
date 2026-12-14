/*
 * Measured on Oracle 19c EE 19.9 (q182): assigning a string longer than the declared size to a RECORD field is
 * ORA-06502 (character string buffer too small), as it is for a scalar variable; a call statement followed by a
 * word that cannot continue it (begin p('x') end;) is PLS-00103 expecting ":= . ( % ;". The simulator accepted the
 * record assignment and printed the expression-operand list for the call. Before the fix 2 of 3 fail; the witness is
 * a record field that fits.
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



const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\nset serveroutput on\n${lines.join('\n')}\nEXIT\nEOF`);

describe('PL/SQL record fields and call statements', () => {
  it('WITNESS: a value that fits is stored in the record field', async () => {
    expect(await sql("declare type r is record (a number, b varchar2(5)); x r; begin x.b := 'ok'; dbms_output.put_line('B=' || x.b); end;", '/')).toMatch(/^B=ok$/m);
  });
  it('a too long string in a record field is ORA-06502', async () => {
    const out = await sql("declare type r is record (a number, b varchar2(5)); x r; begin x.b := 'toolong'; end;", '/');
    expect(out).toMatch(/^ORA-06502: PL\/SQL: numeric or value error: character string buffer too small$/m);
  });
  it('a call followed by END expects := . ( % ;', async () => {
    const out = await sql("begin dbms_output.put_line('x') end;", '/');
    expect(out).toMatch(/^PLS-00103: Encountered the symbol "END" when expecting one of the following:$/m);
    expect(out).toMatch(/^:= \. \( % ;$/m);
  });
});

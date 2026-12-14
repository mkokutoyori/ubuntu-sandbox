/*
 * Measured on Oracle 19c EE 19.9 (q83, q84, q85): in a handler an exception without a bound code answers SQLCODE 1 and
 * SQLERRM "User-Defined Exception"; RAISE; adds the line of the original raise to the stack (also for a stored unit);
 * raise_application_error(code, msg, TRUE) keeps the previous stack after its own. Before the fix 4 of 5 cases fail;
 * the witness is a plain raise_application_error without keep_errors.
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


const lab = (...lines: string[]) => sql('create user c##z_f identified by x quota unlimited on users;', 'grant create session, create procedure, create table, create trigger to c##z_f;', 'connect c##z_f/x', ...lines);

describe('handler SQLCODE, re-raise and keep_errors against 19c', () => {
  it('SQLCODE and SQLERRM of an unbound user exception', async () => {
    const out = await lab('set serveroutput on', 'declare e1 exception; begin begin raise e1; exception when others then dbms_output.put_line(sqlcode||":"||sqlerrm); end; end;'.replace(/"/g, "'"), '/');
    expect(out).toContain('1:User-Defined Exception');
  });
  it('re-raise lists the original line', async () => {
    const out = await lab('declare', '  e exception;', 'begin', '  begin', '    raise e;', '  exception', '    when others then', '      null;', '      raise;', '  end;', 'end;', '/');
    expect(out).toContain('ORA-06510: PL/SQL: unhandled user-defined exception\nORA-06512: at line 9\nORA-06512: at line 5');
  });
  it('re-raise in a stored procedure', async () => {
    const out = await lab('create or replace procedure r is', '  e exception;', 'begin', '  begin', '    raise e;', '  exception when others then', '    null;', '    raise;', '  end;', 'end;', '/', 'begin r; end;', '/');
    expect(out).toContain('ORA-06512: at "C##Z_F.R", line 8\nORA-06512: at "C##Z_F.R", line 5\nORA-06512: at line 1');
  });
  it('keep_errors stacks the previous error', async () => {
    const out = await lab('begin', '  begin', "    raise_application_error(-20001,'inner');", '  exception when others then', "    raise_application_error(-20002,'outer', true);", '  end;', 'end;', '/');
    expect(out).toContain('ORA-20002: outer\nORA-06512: at line 5\nORA-20001: inner\nORA-06512: at line 3');
  });
  it('plain raise_application_error (witness)', async () => {
    const out = await lab('begin', '  begin', "    raise_application_error(-20001,'inner');", '  exception when others then', "    raise_application_error(-20002,'outer');", '  end;', 'end;', '/');
    expect(out).toContain('ORA-20002: outer\nORA-06512: at line 5');
    expect(out).not.toContain('inner');
  });
});

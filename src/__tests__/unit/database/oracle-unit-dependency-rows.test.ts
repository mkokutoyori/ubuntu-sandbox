/**
 * Supplied-package and purity-stub rows of USER_DEPENDENCIES against Oracle Database Free 23.26.4 (docker), b15/b16 batteries: SYS_STUB_FOR_PURITY_ANALYSIS is listed only for a subprogram that refers to something besides STANDARD
 * (a table, a stored unit, a DBMS_/UTL_ package), an empty procedure has no row at all, and a call to DBMS_OUTPUT lists DBMS_OUTPUT and STANDARD.
 * Discrimination (git stash -- src/database): 3 of 4 cases fail before; the witness (a procedure on a table lists the table and the stub) passes either way.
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
const rows = "select 'D:' || name || ':' || referenced_name from user_dependencies where name like 'C##Z\\_%' escape '\\' order by 1;";

describe('dependency rows of subprograms', () => {
  it('WITNESS: a procedure on a table lists the table and the stub', async () => {
    const out = await sql('create table c##z_t(id number);', 'create or replace procedure c##z_p2 as begin insert into c##z_t values (1); end;', '/', rows);
    expect(out).toContain('D:C##Z_P2:C##Z_T');
    expect(out).toContain('D:C##Z_P2:SYS_STUB_FOR_PURITY_ANALYSIS');
  });
  it('an empty procedure has no row', async () => {
    expect(await sql('create or replace procedure c##z_p1 as begin null; end;', '/', rows)).not.toContain('D:C##Z_P1');
  });
  it('a function with only a type lists STANDARD and no stub', async () => {
    const out = await sql("create or replace function c##z_f2 return varchar2 is begin return 'a'; end;", '/', rows);
    expect(out).toContain('D:C##Z_F2:STANDARD');
    expect(out).not.toContain('D:C##Z_F2:SYS_STUB');
  });
  it('a call to DBMS_OUTPUT lists the package, STANDARD and the stub', async () => {
    const out = await sql("create or replace procedure c##z_p3 as begin dbms_output.put_line('x'); end;", '/', rows);
    expect(out).toContain('D:C##Z_P3:DBMS_OUTPUT');
    expect(out).toContain('D:C##Z_P3:STANDARD');
    expect(out).toContain('D:C##Z_P3:SYS_STUB_FOR_PURITY_ANALYSIS');
  });
});

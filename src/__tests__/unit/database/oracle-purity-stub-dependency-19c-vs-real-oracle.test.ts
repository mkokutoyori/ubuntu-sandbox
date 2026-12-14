/*
 * Measured on Oracle 19c EE 19.9 (q163, q165): USER_DEPENDENCIES lists SYS_STUB_FOR_PURITY_ANALYSIS
 * only for a PROCEDURE that references something other than STANDARD, a procedure or a function; a function never has it,
 * and a procedure calling only a user procedure or function has none, where the simulator added one. Before the fix
 * 1 of 2 fails; the witness is the SYS-package caller that keeps its stub row.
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

describe('purity stub dependency', () => {
  it('a procedure that calls a user procedure has no stub row', async () => {
    const out = await sql(
      'create procedure p as begin null; end;', '/',
      'create procedure p2 as begin p; end;', '/',
      "select 'N=' || count(*) from dba_dependencies where name='P2' and referenced_name='SYS_STUB_FOR_PURITY_ANALYSIS';",
      "select 'R=' || referenced_name from dba_dependencies where name='P2' and referenced_name='P';",
    );
    expect(out).toMatch(/^N=0$/m);
    expect(out).toMatch(/^R=P$/m);
  });
  it('a procedure that calls a SYS package keeps the stub row', async () => {
    const out = await sql(
      'create procedure p3 as begin dbms_output.put_line(1); end;', '/',
      "select 'N=' || count(*) from dba_dependencies where name='P3' and referenced_name='SYS_STUB_FOR_PURITY_ANALYSIS';",
    );
    expect(out).toMatch(/^N=1$/m);
  });
});

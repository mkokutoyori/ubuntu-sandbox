/**
 * A PL/SQL block reads a built-in package function written without parentheses (`n := dbms_utility.get_time`, `dbms_flashback.get_system_change_number`, `dbms_transaction.local_transaction_id`) against Oracle Database Free 23.26.4 (docker): the value is the one SQL gets from `select ... from dual`.
 * Before, the prefix was evaluated alone and the block failed with ORA-00904 "DBMS_UTILITY": invalid identifier.
 * Discrimination (git stash -- src/database): 2 of 4 cases fail before (get_time, local_transaction_id); the witness (the parenthesised call) and the flashback case pass either way (that function was already served in a block). The `exec :s := dbms_flashback...` bind form is closed by the same change.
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

const block = (body: string) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset serveroutput on\ndeclare n number; begin ${body} end;\n/\nEXIT\nEOF`);

describe('built-in package members in PL/SQL', () => {
  it('witness: dbms_utility.get_time() with parentheses', async () => {
    expect(await block("n := dbms_utility.get_time(); dbms_output.put_line(case when n > 0 then 'time' end);")).toContain('time');
  });
  it('dbms_utility.get_time', async () => {
    const out = await block("n := dbms_utility.get_time; dbms_output.put_line(case when n > 0 then 'time' end);");
    expect(out).toContain('time');
    expect(out).not.toContain('ORA-00904');
  });
  it('dbms_flashback.get_system_change_number', async () => {
    expect(await block("n := dbms_flashback.get_system_change_number; dbms_output.put_line(case when n > 0 then 'scn' end);")).toContain('scn');
  });
  it('dbms_transaction.local_transaction_id', async () => {
    const out = await block("n := dbms_transaction.local_transaction_id; dbms_output.put_line('done');");
    expect(out).toContain('done');
    expect(out).not.toContain('ORA-00904');
  });
});

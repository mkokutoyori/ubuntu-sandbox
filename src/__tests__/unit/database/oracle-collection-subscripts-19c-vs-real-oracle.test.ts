/*
 * Measured on Oracle 19c (19.9), battery q233: a nested table subscript below 1 is ORA-06532 (the simulator said ORA-06533), and a
 * fractional subscript is rounded (n(1.5) is n(2); the simulator looked up 1.5 and raised ORA-01403). 2 of 3 fail before; the witness
 * is a subscript beyond the count, which is ORA-06533 in both.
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


const sql = async (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

describe('collection subscripts vs real Oracle 19c', () => {
  const block = async (body: string) => sql('set serveroutput on', 'create type num_tab as table of number;', '/', `declare n num_tab := num_tab(1,2,3); x number; begin ${body} end;`, '/');
  it('refuses subscript 0 with ORA-06532', async () => { expect(await block('x := n(0);')).toContain('ORA-06532: Subscript outside of limit'); });
  it('rounds a fractional subscript', async () => { expect(await block('x := n(1.5); dbms_output.put_line(x);')).toMatch(/^2$/m); });
  it('refuses a subscript beyond the count with ORA-06533 (witness)', async () => { expect(await block('x := n(7);')).toContain('ORA-06533: Subscript beyond count'); });
});

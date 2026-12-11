/**
 * CURRVAL beside NEXTVAL against Oracle Database Free 23.26.4 (docker), b184 battery: in one SELECT, NEXTVAL is evaluated first whatever the order of the select list, so CURRVAL answers the NEW value
 * (`select s.currval, s.nextval from dual` after a first NEXTVAL of 5 answered 10 and 10; the simulator answered 5 and 10). The capture was taken before the real container was lost.
 * Discrimination (git stash -- src/database): 1 of 2 cases fails before; the witness (NEXTVAL then CURRVAL) passes either way.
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
const SETUP = ['create sequence c##z_s start with 5 increment by 5;', 'select c##z_s.nextval from dual;'];

describe('CURRVAL beside NEXTVAL', () => {
  it('WITNESS: NEXTVAL then CURRVAL', async () => {
    expect(flat(await sql(...SETUP, 'select c##z_s.nextval, c##z_s.currval from dual;'))).toContain('10 10');
  });
  it('CURRVAL written first still answers the new value', async () => {
    expect(flat(await sql(...SETUP, 'select c##z_s.currval, c##z_s.nextval from dual;'))).toContain('CURRVAL NEXTVAL ---------- ---------- 10 10');
  });
});

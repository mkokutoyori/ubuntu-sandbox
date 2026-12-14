/*
 * Measured on Oracle 19c (19.9, q217): USER_COLL_TYPES.COLL_TYPE reads VARYING ARRAY for a VARRAY and TABLE for a
 * nested table type. 1 of 2 cases fails before; the nested table witness passes either way.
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

describe('COLL_TYPE of a collection type', () => {
  const show = 'select type_name || \'=\' || coll_type from user_coll_types order by 1;';
  it('witness: a nested table type is TABLE', async () => {
    const out = await sql('create user u1 identified by u1;', 'grant create session, create type to u1;', 'connect u1/u1', 'create type nt as table of number;', '/', show);
    expect(out).toContain('NT=TABLE');
  });
  it('a VARRAY type is VARYING ARRAY', async () => {
    const out = await sql('create user u1 identified by u1;', 'grant create session, create type to u1;', 'connect u1/u1', 'create type va as varray(3) of varchar2(5);', '/', show);
    expect(out).toContain('VA=VARYING ARRAY');
  });
});

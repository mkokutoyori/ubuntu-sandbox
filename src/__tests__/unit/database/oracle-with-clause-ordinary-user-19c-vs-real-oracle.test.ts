/**
 * WITH measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b82: an ordinary user (CREATE SESSION only) runs a WITH query, plain or recursive, over DUAL; the simulator answered ORA-00942 because the privilege check treated the materialised CTE as a foreign object.
 * Discrimination (git stash -- src/database): 2 of 3 cases fail before; the witness (the same query as SYS) passes either way.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\n${lines.join('\n')}\nEXIT\nEOF`);

const asUser = (...lines: string[]) => sql('create user c##z_t identified by x;', 'grant create session to c##z_t;', 'connect c##z_t/x', ...lines);

describe('19c WITH as an ordinary user', () => {
  it('WITNESS: as SYS', async () => {
    expect(await sql('with r as (select 1 n from dual) select n from r;')).toContain('         1');
  });
  it('a plain WITH', async () => {
    expect(await asUser('with r as (select 7 n from dual) select n from r;')).toContain('         7');
  });
  it('a recursive WITH', async () => {
    expect(await asUser('with r (n) as (select 1 from dual union all select n+1 from r where n < 3) select * from r;')).toMatch(/\n\s+1\n\s+2\n\s+3\n/);
  });
});

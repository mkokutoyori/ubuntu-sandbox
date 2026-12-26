/**
 * Flashback query and FLASHBACK TABLE bounds against Oracle Database Free 23.26.4 (docker): an SCN below the creation of the database or above the current one is ORA-08181 (specified number is not a valid system change number), a timestamp
 * later than the host clock is ORA-08186 (invalid timestamp specified), both for `AS OF` and for `FLASHBACK TABLE ... TO`; a valid point still answers.
 * Not closed (TODO.md): DBMS_FLASHBACK.GET_SYSTEM_CHANGE_NUMBER, `VERSIONS BETWEEN SCN MINVALUE AND MAXVALUE`, ORA-01466 after ENABLE ROW MOVEMENT.
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; the witness (an `AS OF` at the current SCN) passes either way.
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
const SETUP = ['create table c##fbb (a number) enable row movement;', 'insert into c##fbb values (1);', 'commit;'];

const OWNED = ['create user c##fbu identified by "Refuge-2450" quota 5m on users;', 'create table c##fbu.t (a number) enable row movement;', 'insert into c##fbu.t values (1);', 'commit;'];

describe('flashback bounds', () => {
  it('witness: AS OF the current SCN answers', async () => {
    const out = await sql(...SETUP, 'select count(*) from c##fbb as of scn (select current_scn from v$database);');
    expect(out).not.toMatch(/ORA-0818/);
    expect(out).toMatch(/1/);
  });
  it('AS OF SCN 1 is ORA-08181', async () => {
    expect(await sql(...SETUP, 'select * from c##fbb as of scn 1;')).toContain('ORA-08181: specified number is not a valid system change number');
  });
  it('AS OF an SCN beyond the current one is ORA-08181', async () => {
    expect(await sql(...SETUP, 'select * from c##fbb as of scn 999999999999;')).toContain('ORA-08181');
  });
  it('FLASHBACK TABLE TO SCN 1 is ORA-08181', async () => {
    expect(await sql(...OWNED, 'flashback table c##fbu.t to scn 1;')).toContain('ORA-08181: specified number is not a valid system change number');
  });
  it('FLASHBACK TABLE TO a future timestamp is ORA-08186', async () => {
    expect(await sql(...OWNED, "flashback table c##fbu.t to timestamp (systimestamp + interval '1' day);")).toContain('ORA-08186: invalid timestamp specified');
  });
});

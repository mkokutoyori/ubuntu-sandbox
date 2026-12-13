/**
 * VIEW and SYNONYM status measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b75: the status is stored state. DROP TABLE makes the view and the synonym on it INVALID; an access to the synonym (even the failing one, ORA-00980) makes it VALID; re-creating the table makes it INVALID again; the view stays INVALID until it is queried.
 * Discrimination (git stash -- src/database): 2 of 5 cases fail before at the b75 commit (failing access, re-creation) and 1 more for the ORA-04063 of a view over an invalid view, which names the outer view on 19c (battery b77); the witness and the drop case pass either way because the old derivation also answered INVALID when the target was gone.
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

const status = "select object_type || ':' || status from user_objects where object_type in ('VIEW','SYNONYM') order by 1;";

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table, create synonym, create view to c##z_t;', 'connect c##z_t/x',
  'create table t (id number);', 'create synonym s1 for t;', 'create view v1 as select * from t;', ...lines);

describe('19c object status', () => {
  it('WITNESS: valid before any drop', async () => {
    const out = await lab(status);
    expect(out).toContain('SYNONYM:VALID');
    expect(out).toContain('VIEW:VALID');
  });
  it('DROP TABLE invalidates the view and the synonym', async () => {
    const out = await lab('drop table t;', status);
    expect(out).toContain('SYNONYM:INVALID');
    expect(out).toContain('VIEW:INVALID');
  });
  it('a failing access recompiles the synonym', async () => {
    const out = await lab('drop table t;', 'select * from s1;', status);
    expect(out).toContain('SYNONYM:VALID');
    expect(out).toContain('VIEW:INVALID');
  });
  it('re-creating the table invalidates them again', async () => {
    const out = await lab('drop table t;', 'select * from s1;', 'create table t (id number);', status);
    expect(out).toContain('SYNONYM:INVALID');
    expect(out).toContain('VIEW:INVALID');
  });
  it('a view over an invalid view names the outer view in ORA-04063', async () => {
    const out = await lab('create view v2 as select * from v1;', 'drop table t;', 'select * from v2;');
    expect(out).toContain('ORA-04063: view "C##Z_T.V2" has errors');
  });
});

/**
 * The status of a view against Oracle Database Free 23.26.4 (docker, batteries b108-b110): a view over existing tables is VALID in USER_OBJECTS (the simulator read the names of the base tables with a pattern that stopped at the `#` of `c##t1`
 * and reported every such view INVALID); a view created with FORCE over an unknown column is INVALID, has a USER_ERRORS row (`VIEW`, line 0, position 0, the ORA text) and `select` from it is ORA-04063 `view "OWNER.NAME" has errors` with the
 * marker under the view name; ALTER VIEW ... COMPILE that still fails keeps it INVALID, one that succeeds makes it VALID and clears the row; DROP VIEW clears the row.
 * Not closed (TODO.md): the real box also marks an unrelated valid view INVALID after a failed select from an invalid one (unexplained), TEXT_LENGTH of a view with a check option, the compile-time dependency tracking of a view on a table that is dropped and recreated.
 * The VALID state after the missing column is added is the documented behaviour of ALTER VIEW ... COMPILE, not captured on the container.
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; DROP VIEW clearing a row that was never there passes either way.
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

const SETUP = ['create table c##t1 (id number);', 'create view c##w1 as select id from c##t1;'];
const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset pagesize 0 linesize 200\n${SETUP.join('\n')}\n${lines.join('\n')}\nEXIT\nEOF`);
const tagged = (out: string, tag: string) => out.split('\n').map(line => line.trimEnd()).filter(line => line.startsWith(`${tag}:`)).map(line => line.slice(tag.length + 1));
const status = "select 's:' || object_name || ':' || status from user_objects where object_name like 'C##W%' order by 1;";

describe('the status of a view', () => {
  it('a view over existing tables is VALID', async () => {
    expect(tagged(await sql(status), 's')).toEqual(['C##W1:VALID']);
  });
  it('a FORCE view over an unknown column is INVALID and has a USER_ERRORS row', async () => {
    const out = await sql('create force view c##w2 as select zz from c##t1;', status, "select 'e:' || name || ':' || type || ':' || line || ':' || position || ':' || text from user_errors where name like 'C##W%';");
    expect(out).toContain('Warning: View created with compilation errors.');
    expect(tagged(out, 's')).toEqual(['C##W1:VALID', 'C##W2:INVALID']);
    expect(tagged(out, 'e')).toEqual(['C##W2:VIEW:0:0:ORA-00904: "ZZ": invalid identifier']);
  });
  it('select from it is ORA-04063 with the marker under the view', async () => {
    const out = await sql('create force view c##w2 as select zz from c##t1;', 'select * from c##w2;');
    expect(out).toContain('ORA-04063: view "SYS.C##W2" has errors');
    expect(out).toMatch(/\n {14}\*\nERROR at line 1:/);
  });
  it('ALTER VIEW COMPILE keeps it INVALID while the column is missing and clears it once the column exists', async () => {
    const out = await sql('create force view c##w2 as select zz from c##t1;', 'alter view c##w2 compile;', status, 'alter table c##t1 add (zz number);', 'alter view c##w2 compile;', status, "select 'e:' || count(*) from user_errors where name = 'C##W2';");
    expect(tagged(out, 's')).toEqual(['C##W1:VALID', 'C##W2:INVALID', 'C##W1:VALID', 'C##W2:VALID']);
    expect(tagged(out, 'e')).toEqual(['0']);
  });
  it('DROP VIEW clears the error row', async () => {
    const out = await sql('create force view c##w2 as select zz from c##t1;', 'drop view c##w2;', "select 'e:' || count(*) from user_errors where name = 'C##W2';");
    expect(tagged(out, 'e')).toEqual(['0']);
  });
});

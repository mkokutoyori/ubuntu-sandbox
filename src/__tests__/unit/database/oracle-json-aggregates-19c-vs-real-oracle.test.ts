// Measured against Oracle 19.9: JSON_ARRAYAGG / JSON_OBJECTAGG were ORA-00904 / ORA-00907 in the simulator,
// JSON_EXISTS in a select list was accepted (ORA-40458 on the real server), a JSON constructor given the result of
// another JSON function quoted it as a string, and an aggregate over plain FROM DUAL was not aggregated.
// 6 of 7 cases fail before the fix; the witness (JSON_EXISTS in a WHERE predicate) passes either way.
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

describe('JSON aggregates (19c)', () => {
  it('witness: JSON_EXISTS stays valid in a predicate', async () => {
    expect(await sql("select 'yes' from dual where json_exists('{\"a\":1}','$.a');")).toContain('yes');
  });
  it('JSON_ARRAYAGG collects and orders', async () => {
    const out = await sql('select json_arrayagg(level) from dual connect by level<4;', 'select json_arrayagg(level order by level desc) from dual connect by level<4;');
    expect(out).toContain('[1,2,3]');
    expect(out).toContain('[3,2,1]');
  });
  it('JSON_OBJECTAGG builds an object', async () => {
    expect(await sql("select json_objectagg(key 'k'||level value level) from dual connect by level<4;")).toContain('{"k1":1,"k2":2,"k3":3}');
  });
  it('JSON_ARRAYAGG null handling', async () => {
    const out = await sql('select json_arrayagg(cast(null as number) null on null) from dual;', 'select json_arrayagg(cast(null as number)) from dual;');
    expect(out).toContain('[null]');
    expect(out).toContain('[]');
  });
  it('JSON_EXISTS outside a predicate is refused', async () => {
    expect(await sql("select json_exists('{\"a\":1}','$.a') from dual;")).toContain('ORA-40458');
  });
  it('an aggregate over FROM DUAL aggregates', async () => {
    expect(await sql("select json_arrayagg(x) from (select 'a' x from dual union all select 'b' from dual);")).toContain('["a","b"]');
  });
  it('a JSON function result nests as JSON, not as a string', async () => {
    expect(await sql("select json_object('a' value json_arrayagg(level)) from dual connect by level<3;")).toContain('{"a":[1,2]}');
  });
});

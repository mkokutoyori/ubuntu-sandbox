/**
 * JSON generation and query clauses measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b118: the clauses after the arguments of JSON_OBJECT / JSON_ARRAY / JSON_VALUE / JSON_QUERY were skipped by the parser (a criterion stored and never evaluated). ABSENT ON NULL and NULL ON NULL, DEFAULT ... ON EMPTY, ERROR ON EMPTY / ERROR (ORA-40462, ORA-40456) and WITH WRAPPER now decide, IS [NOT] JSON exists (lax: {a:1} is JSON, 1 and 'nope' are not), and JSON_MERGEPATCH exists.
 * Discrimination (git stash -- src/database): 7 of 9 cases fail before (JSON_OBJECT default and the plain path pass either way); the default NULL ON NULL case and the plain JSON_VALUE path are the witnesses.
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

describe('JSON clauses', () => {
  it('JSON_OBJECT ABSENT ON NULL drops the null member', async () => {
    expect(await sql("select json_object('a' value 1, 'c' value null absent on null) j from dual;")).toContain('{"a":1}');
  });
  it('JSON_OBJECT keeps the null member by default', async () => {
    expect(await sql("select json_object('a' value 1, 'c' value null) j from dual;")).toContain('{"a":1,"c":null}');
  });
  it('JSON_ARRAY NULL ON NULL keeps the null', async () => {
    expect(await sql("select json_array(1, 'two', null, 3 null on null) j from dual;")).toContain('[1,"two",null,3]');
  });
  it('JSON_VALUE DEFAULT ON EMPTY', async () => {
    expect(await sql(`select json_value('{"a":"x"}', '$.b' default 'none' on empty) v from dual;`)).toMatch(/\nnone\n/);
  });
  it('JSON_VALUE ERROR ON EMPTY is ORA-40462 and ERROR ON ERROR on an array is ORA-40456', async () => {
    expect(await sql(`select json_value('{"a":1}', '$.b' error on empty) from dual;`)).toContain('ORA-40462: JSON_VALUE evaluated to no value');
    expect(await sql(`select json_value('{"a":[1]}', '$.a' error on error) from dual;`)).toContain('ORA-40456: JSON_VALUE evaluated to non-scalar value');
  });
  it('JSON_QUERY WITH WRAPPER wraps an array', async () => {
    expect(await sql(`select json_query('{"a":[1,2,3]}', '$.a' with wrapper) q from dual;`)).toContain('[[1,2,3]]');
  });
  it('IS JSON and IS NOT JSON', async () => {
    const out = await sql("select case when '{a:1}' is json then 'yes' else 'no' end a, case when '1' is json then 'yes' else 'no' end b, case when 'nope' is not json then 'yes' else 'no' end c from dual;");
    expect(out).toMatch(/yes\s+no\s+yes/);
  });
  it('JSON_MERGEPATCH', async () => {
    expect(await sql(`select json_mergepatch('{"a":1}', '{"b":2}') from dual;`)).toContain('{"a":1,"b":2}');
  });
  it('witness: a plain JSON_VALUE path', async () => {
    expect(await sql(`select json_value('{"a":{"b":[10,20,30]}}', '$.a.b[1]') v from dual;`)).toContain('20');
  });
});

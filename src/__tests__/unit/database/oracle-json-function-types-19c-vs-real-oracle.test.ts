/*
 * Measured on Oracle 19c EE 19.9 (q122, q123): JSON_VALUE, JSON_QUERY, JSON_OBJECT and JSON_ARRAY return
 * VARCHAR2(4000) even over literals (a view column has DATA_LENGTH 4000, the SQL*Plus column is as wide as the
 * line), and JSON_VALUE of a number is the text '2', not the number 2 (left aligned).
 * Before the fix 2 of 3 cases fail; the witness is LISTAGG, already 4000.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

const lab = (...lines: string[]) => sql('create user c##z_f identified by x quota unlimited on users;', 'grant create session, create view to c##z_f;', 'connect c##z_f/x', ...lines);

describe('JSON function result types against 19c', () => {
  it('LISTAGG (witness)', async () => {
    const out = await lab("create view v as select listagg('x') within group (order by 1) d from dual;", "select 'len='||data_length from user_tab_columns where table_name='V';");
    expect(out).toContain('len=4000');
  });
  it('view columns are VARCHAR2(4000)', async () => {
    const out = await lab('create view v as select json_value(\'{"a":1}\',\'$.a\') a, json_array(1,2) b, json_query(\'{"a":[1]}\',\'$.a\') c, json_object(\'k\' value 1) d from dual;', "select 'len='||count(*) from user_tab_columns where table_name='V' and data_length=4000 and data_type='VARCHAR2';");
    expect(out).toContain('len=4');
  });
  it('JSON_VALUE of a number is text', async () => {
    const out = await lab('set linesize 40', 'set pagesize 0', "select json_value('{\"a\":2}','$.a') from dual;");
    expect(out).toMatch(/\n2 *\n/);
  });
});

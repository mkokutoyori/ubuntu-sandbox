/*
 * DBMS_ASSERT.SCHEMA_NAME / SQL_OBJECT_NAME, UTL_RAW.SUBSTR column width and
 * the ORA-31603 trace of GET_DDL for a non-table, against Oracle 19c 19.9
 * (batteries q251, q252, q253). SCHEMA_NAME is case sensitive (ORA-44001 for
 * 'sys'); SQL_OBJECT_NAME raises ORA-44002. 4 of 6 cases fail before the fix;
 * the witness (SIMPLE_SQL_NAME) and the schema_name acceptance case pass either way.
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

describe('DBMS_ASSERT and friends 19c', () => {
  it('witness: simple_sql_name', async () => {
    expect(await sql("select dbms_assert.simple_sql_name('abc') from dual;")).toContain('abc');
  });
  it('schema_name accepts an existing schema', async () => {
    expect(await sql("select dbms_assert.schema_name('SYS') from dual;")).toContain('SYS');
  });
  it('schema_name is case sensitive and refuses a missing schema', async () => {
    const out = await sql("select dbms_assert.schema_name('sys') from dual;\nselect dbms_assert.schema_name('NOPE') from dual;");
    expect(out.match(/ORA-44001: invalid schema/g)?.length).toBe(2);
    expect(out).toContain('ORA-06512: at "SYS.DBMS_ASSERT", line 410');
  });
  it('sql_object_name', async () => {
    const out = await sql("select dbms_assert.sql_object_name('sys.dual') from dual;\nselect dbms_assert.sql_object_name('NOPE') from dual;");
    expect(out).toContain('sys.dual');
    expect(out).toContain('ORA-44002: invalid object name');
    expect(out).toContain('ORA-06512: at "SYS.DBMS_ASSERT", line 467');
  });
  it('utl_raw.substr column is as wide as the line', async () => {
    const out = await sql("set pagesize 10\nselect utl_raw.substr('AABBCC',2,1) from dual;");
    expect(out).toContain('-'.repeat(150));
  });
  it('get_ddl of a missing sequence has the short trace', async () => {
    const out = await sql("select dbms_metadata.get_ddl('SEQUENCE','NOPE','SYS') from dual;");
    expect(out).toContain('ORA-06512: at "SYS.DBMS_METADATA", line 6718');
    expect(out).not.toContain('line 2588');
  });
});

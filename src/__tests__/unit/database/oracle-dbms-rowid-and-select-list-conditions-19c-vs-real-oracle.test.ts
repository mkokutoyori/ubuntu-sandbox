/**
 * Measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b131: a condition (=, IS NULL, IN, BETWEEN, LIKE, NOT, EXISTS) is not an expression of a select list (ORA-00923 caret under the operator, ORA-00936 under NOT/EXISTS, ORA-00907 when parenthesised); DBMS_ROWID.ROWID_TYPE answers 0 for a restricted rowid and a null, raises ORA-01410 followed by the ORA-06512 trailer of SYS.DBMS_ROWID, ROWID_CREATE builds restricted rowids for type 0, ROWID_TO_RESTRICTED and CHARTOROWID accept the restricted format.
 * Discrimination (git stash -- src/database): 13 of 15 cases fail before; the two witnesses (CASE WHEN condition, extended ROWID_TYPE) pass either way.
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

describe('19c select-list conditions and DBMS_ROWID', () => {
  it('WITNESS: a condition inside CASE WHEN is valid', async () => {
    expect(await sql("select case when 1=1 then 'y' end from dual;")).toContain('y');
  });

  it('WITNESS: ROWID_TYPE of an extended rowid is 1', async () => {
    expect(await sql("select dbms_rowid.rowid_type(chartorowid('AAAAABAABAAAAABAAB')) from dual;")).toContain('1');
  });

  it.each([
    ['select 1=1 from dual;', 'ORA-00923'],
    ['select 1 is null from dual;', 'ORA-00923'],
    ['select 1 in (1,2) from dual;', 'ORA-00923'],
    ['select 1 between 0 and 2 from dual;', 'ORA-00923'],
    ["select 'a' like 'a' from dual;", 'ORA-00923'],
    ['select not 1=1 from dual;', 'ORA-00936'],
    ['select exists (select 1 from dual) from dual;', 'ORA-00936'],
    ['select (1=1) from dual;', 'ORA-00907'],
  ])('%s is refused with %s', async (statement, code) => {
    expect(await sql(statement)).toContain(code);
  });

  it('ROWID_TYPE of a restricted rowid is 0', async () => {
    expect((await sql("select dbms_rowid.rowid_type(chartorowid('00000001.0001.0001')) from dual;")).trim()).toBe('0');
  });

  it('ROWID_TYPE of null is 0', async () => {
    expect((await sql('select dbms_rowid.rowid_type(cast(null as rowid)) from dual;')).trim()).toBe('0');
  });

  it('ROWID_TYPE of garbage raises ORA-01410 with the ORA-06512 trailer', async () => {
    const out = await sql("select dbms_rowid.rowid_type('zz') from dual;");
    expect(out).toContain('ORA-01410: invalid ROWID');
    expect(out).toContain('ORA-06512: at "SYS.DBMS_ROWID", line 67');
  });

  it('ROWID_CREATE of type 0 is restricted', async () => {
    expect((await sql('select dbms_rowid.rowid_create(0,1,1,1,1) from dual;')).trim()).toBe('00000001.0001.0001');
  });

  it('ROWID_TO_RESTRICTED turns an extended rowid into a restricted one', async () => {
    expect((await sql("select dbms_rowid.rowid_to_restricted(chartorowid('AAAAABAABAAAAABAAB'),0) from dual;")).trim()).toBe('00000001.0001.0001');
  });
});

/*
 * Measured on Oracle 19c EE 19.9:
 * - "select u.s.currval, u.s.nextval" answers the same value twice: NEXTVAL of a statement is taken once per row
 *   whatever its position, also for the three-part name;
 * - DROP SEQUENCE schema.name on a missing sequence puts the ORA-02289 caret under the name, after the qualifier;
 * - DBA_UPDATABLE_COLUMNS lists the columns of tables (YES YES YES) as well as those of views.
 * Before the fix 3 of 4 cases fail; the witness (a plain NEXTVAL) passes either way.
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


describe('sequences and updatable columns against 19c', () => {
  it('NEXTVAL (witness)', async () => {
    expect(await sql('create sequence c##z_s start with 5;', 'select c##z_s.nextval from dual;')).toContain('5');
  });
  it('CURRVAL before NEXTVAL in one statement sees the new value', async () => {
    const out = await sql('create sequence c##z_s start with 5 increment by 3;', 'select c##z_s.nextval from dual;', 'select sys.c##z_s.currval || \'/\' || sys.c##z_s.nextval x from dual;');
    expect(out).toContain('8/8');
  });
  it('DROP SEQUENCE schema.name caret under the name', async () => {
    const statement = 'drop sequence sys.nosuch;';
    const lines = (await sql(statement)).split('\n');
    const at = lines.findIndex(line => line.startsWith('drop sequence'));
    expect(lines[at + 1].indexOf('*')).toBe(statement.indexOf('nosuch'));
  });
  it('tables appear in DBA_UPDATABLE_COLUMNS', async () => {
    const out = await sql('create table c##z_t (id number);', "select table_name||':'||column_name||':'||updatable x from dba_updatable_columns where table_name='C##Z_T';");
    expect(out).toContain('C##Z_T:ID:YES');
  });
});

/*
 * Measured on Oracle 19c (19.9, q219, q220): INSERT through a GROUP BY or HAVING view works when it names only
 * plain columns (ORA-01733 with the caret under the aggregate column otherwise, UPDATE and DELETE stay
 * ORA-01732); a view with an analytic function refuses every DML (ORA-01732); a view that selects SYSDATE or USER
 * without an alias is ORA-00998. 3 of 5 cases fail before; the witnesses (UPDATE through the GROUP BY view, and the
 * ORA-01733 caret, already placed by the old refusal path) pass either way.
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

const base = ['create table t (id number, v varchar2(5));', 'insert into t values (1, \'a\');', 'create view g as select id, count(*) c from t group by id;'];

describe('DML through views', () => {
  it('witness: UPDATE through a GROUP BY view is ORA-01732', async () => {
    expect(await sql(...base, 'update g set id = 9;')).toContain('ORA-01732');
  });
  it('INSERT of a plain column through a GROUP BY view works', async () => {
    expect(await sql(...base, 'insert into g (id) values (2);')).toContain('1 row created.');
  });
  it('INSERT of the aggregate column is ORA-01733 with the caret under it', async () => {
    expect(await sql(...base, 'insert into g (id, c) values (3, 1);')).toMatch(/values \(3, 1\)\n {19}\*\nERROR at line 1:\nORA-01733/);
  });
  it('an analytic view refuses INSERT', async () => {
    expect(await sql('create table t (id number);', 'create view w as select id, sum(id) over () s from t;', 'insert into w (id) values (8);')).toContain('ORA-01732');
  });
  it('SYSDATE without an alias in a view is ORA-00998', async () => {
    expect(await sql('create view s as select sysdate, user from dual;')).toContain('ORA-00998');
  });
});

/*
 * Measured on Oracle 19c (q350): CREATE SYNONYM … FOR t@link is accepted (TABLE_OWNER null, DB_LINK set), a SELECT through it
 * with an unknown link is ORA-02019 with the caret on the synonym name, and DESCRIBE of a synonym whose target is gone names
 * the target quoted ("OWNER"."NAME"). 3 of 4 cases fail before; the witness (a local synonym) passes either way.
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

const lab = ['create user u identified by x quota unlimited on users;', 'grant create session, create table, create synonym to u;', 'connect u/x', 'create table t (id number);'];

describe('synonyms for remote objects', () => {
  it('CREATE SYNONYM for t@link', async () => {
    const out = await sql(...lab, 'create synonym s4 for t@nolink;', "select nvl(table_owner, 'NULLOWNER') || ':' || table_name || ':' || db_link from user_synonyms;");
    expect(out).toContain('Synonym created.');
    expect(out).toContain('NULLOWNER:T:NOLINK');
  });
  it('SELECT through it with an unknown link', async () => {
    const out = await sql(...lab, 'create synonym s4 for t@nolink;', 'select * from s4;');
    expect(out).toContain('ORA-02019: connection description for remote database not found');
    const lines = out.split('\n');
    const at = lines.findIndex(line => line.startsWith('select * from s4'));
    expect(lines[at + 1].indexOf('*')).toBe(lines[at].indexOf('s4'));
  });
  it('DESCRIBE of a synonym whose target is gone', async () => {
    expect(await sql(...lab, 'create synonym s1 for t;', 'create synonym s2 for s1;', 'drop synonym s1;', 'describe s2')).toContain('ORA-04043: object "U"."S1" does not exist');
  });
  it('witness: a local synonym', async () => {
    expect(await sql(...lab, 'create synonym s1 for t;', 'describe s1')).toContain('ID');
  });
});

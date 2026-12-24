/**
 * DBA_SOURCE of a unit created with a schema-qualified name: Oracle blanks the qualifier (measured on Oracle 19c, ora19:
 * "procedure c##z_u.p1" reads "procedure" + spaces + "p1", the owner and its dot replaced by as many spaces). The simulator
 * recognised only plain word characters, so a C## owner kept its qualifier. 1 of 2 cases fail before the change; the witness
 * (a plain owner) passes either way.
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

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create procedure to c##z_t;', 'connect c##z_t/x', ...lines);

const sourceOf = async (owner: string) => {
  await sql(`create user ${owner} identified by Abc_1234;`, `create or replace procedure ${owner}.zp1 is begin null; end;`, '/');
  return sql(`select text from dba_source where owner = '${owner.toUpperCase()}' and name = 'ZP1' order by line;`);
};

describe('DBA_SOURCE blanks the owner qualifier', () => {
  it('a C## owner', async () => {
    const out = await sourceOf('c##z_t');
    expect(out).toContain(`procedure ${' '.repeat('c##z_t.'.length)}zp1`);
  });
  it('witness: a plain owner', async () => {
    const out = await sourceOf('zzu');
    expect(out).toContain(`procedure ${' '.repeat('zzu.'.length)}zp1`);
  });
});

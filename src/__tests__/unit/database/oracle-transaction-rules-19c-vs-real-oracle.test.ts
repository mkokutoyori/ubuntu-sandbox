/**
 * Battery b173 against Oracle Database 19c 19.9 (docker, non-CDB): ORA-01456 spells "insert/delete/update" with slashes and carries its caret under the table; COMMIT FORCE / ROLLBACK FORCE need the FORCE TRANSACTION
 * privilege (ORA-01031 for an ordinary user, ORA-02058 for a privileged one); FOR UPDATE OF accepts a qualified column.
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; the witness (a privileged user gets ORA-02058) passes either way.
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

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x',
  'create table t (id number, v varchar2(10));', "insert into t values (1, 'a');", 'commit;', ...lines);

describe('19c transaction rules', () => {
  it('WITNESS: a privileged user gets ORA-02058 for an unknown transaction', async () => {
    expect(await sql("commit force 'nope';")).toContain('ORA-02058: no prepared transaction found with ID nope');
  });
  it('COMMIT FORCE without the privilege is ORA-01031', async () => {
    expect(await lab("commit force 'nope';")).toContain('ORA-01031: insufficient privileges');
  });
  it('ROLLBACK FORCE without the privilege is ORA-01031', async () => {
    expect(await lab("rollback force 'nope';")).toContain('ORA-01031: insufficient privileges');
  });
  it('ORA-01456 uses slashes and sits under the table', async () => {
    const statement = "insert into t values (5, 'e')";
    expect(await lab('set transaction read only;', `${statement};`)).toContain(`${statement.replace('values', 'values')}\n${' '.repeat(statement.indexOf(' t ') + 1)}*\nERROR at line 1:\nORA-01456: may not perform insert/delete/update operation inside a READ ONLY transaction`);
  });
  it('FOR UPDATE OF accepts a qualified column', async () => {
    const out = await lab('select t.v from t for update of t.v;');
    expect(out).not.toContain('ORA-');
    expect(out).toContain('a');
  });
});

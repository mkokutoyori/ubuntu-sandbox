/**
 * Disabling a key constraint against Oracle Database Free 23.26.4 (docker), b3/b4 batteries: DISABLE of a PRIMARY KEY or UNIQUE drops the index the constraint created (USER_INDEXES) but keeps one that existed before it,
 * USER_CONSTRAINTS.INDEX_NAME is empty while the constraint is disabled, and ENABLE recreates the dropped index under the same name.
 * Discrimination (git stash -- src/database): 2 of 4 cases fail before (the drop and the empty INDEX_NAME); the witness (index and INDEX_NAME while enabled) and the enable/pre-existing-index case (non-regression) pass either way.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const indexes = "select index_name from user_indexes where table_name = 'C##Z_U';";
const constraintIndex = "select 'X' || nvl(index_name, '-') || 'X' from user_constraints where constraint_name = 'C##Z_PK';";
const setup = ['create table c##z_u(id number constraint c##z_pk primary key);'];

describe('disabling a key constraint', () => {
  it('WITNESS: the constraint index exists and is named while enabled', async () => {
    const out = await sql(...setup, indexes, constraintIndex);
    expect(out).toContain('XC##Z_PKX');
  });
  it('DISABLE drops the index it created', async () => {
    expect(await sql(...setup, 'alter table c##z_u disable constraint c##z_pk;', indexes)).toContain('no rows selected');
  });
  it('INDEX_NAME is empty while disabled', async () => {
    expect(await sql(...setup, 'alter table c##z_u disable constraint c##z_pk;', constraintIndex)).toContain('X-X');
  });
  it('ENABLE recreates the index, a pre-existing one survives the disable', async () => {
    const out = await sql(...setup, 'alter table c##z_u disable constraint c##z_pk;', 'alter table c##z_u enable constraint c##z_pk;', indexes,
      'create table c##z_t(id number);', 'create unique index c##z_i on c##z_t(id);', 'alter table c##z_t add constraint c##z_k primary key (id);', 'alter table c##z_t disable constraint c##z_k;',
      "select index_name from user_indexes where table_name = 'C##Z_T';");
    expect(out).toMatch(/INDEX_NAME\s+-+\s+C##Z_PK\s/);
    expect(out).toMatch(/INDEX_NAME\s+-+\s+C##Z_I\s/);
  });
});

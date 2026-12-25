/*
 * Remeasured on 19.3 (container ora19, 25 December 2026) as the owner of the table and as SYS: ALTER TABLE ... MOVE leaves a deferred segment unallocated
 * (USER_SEGMENTS stays empty), so SHRINK SPACE without row movement succeeds; once a row was inserted it is ORA-10636. The former case (q316) said the
 * opposite. 1 of 4 cases falls before the engine change; the others are witnesses.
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

const owner = ['create user u identified by x quota unlimited on users;', 'grant create session, create table to u;', 'connect u/x'];

describe('SHRINK SPACE after MOVE', () => {
  it('MOVE of a table that never had a row allocates no segment, so SHRINK SPACE needs no row movement', async () => {
    const out = await sql(...owner, 'create table t (id number);', 'alter table t move;', "select 'segments='||count(*) from user_segments;", 'alter table t shrink space;');
    expect(out).toContain('segments=0');
    expect(out).not.toContain('ORA-10636');
  });
  it('witness: a table that has a segment needs row movement', async () => {
    expect(await sql(...owner, 'create table t (id number);', 'insert into t values (1);', 'alter table t move;', 'alter table t shrink space;')).toContain('ORA-10636: ROW MOVEMENT is not enabled');
  });
  it('witness: row movement enabled', async () => {
    expect(await sql(...owner, 'create table t (id number);', 'alter table t move;', 'alter table t enable row movement;', 'alter table t shrink space;')).not.toContain('ORA-10636');
  });
  it('witness: deferred segment, empty table', async () => {
    expect(await sql(...owner, 'create table t (id number);', 'alter table t shrink space;')).not.toContain('ORA-10636');
  });
});

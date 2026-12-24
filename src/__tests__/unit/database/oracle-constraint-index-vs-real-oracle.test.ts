/**
 * The index behind a PRIMARY KEY / UNIQUE constraint against Oracle Database Free 23.26.4 (docker, battery b105): ALTER TABLE ... ADD PRIMARY KEY (a, b) reuses an existing index on exactly those columns instead of creating one named after the constraint,
 * the constraint then does not own that index, DROP CONSTRAINT keeps it; DROP CONSTRAINT drops the index the constraint created; `KEEP INDEX` and `DROP INDEX` choose explicitly (also on DROP PRIMARY KEY and DROP UNIQUE (...)).
 * Not closed (TODO.md): an index that only starts with the constraint's columns is reusable on the real box, the simulator reuses exact matches; ALTER INDEX ... MONITORING USAGE, USER_SEGMENTS of the user's own objects are listed from the segment model (the real box adds the SYS-owned ones when the
 * session is SYS), the LOB segment names and SECUREFILE flag of a CLOB column.
 * Discrimination (git stash -- src/database): 3 of 7 cases fail before; the witness, the drop of a created index and KEEP INDEX pass either way (before the change the statement was refused and the index stayed, which looks the same).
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

const SETUP = 'create table c##i (a number, b varchar2(10), c date);';
const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset pagesize 0 linesize 200\n${SETUP}\n${lines.join('\n')}\nEXIT\nEOF`);
const indexes = "select 'i:' || index_name || ':' || uniqueness from user_indexes where table_name = 'C##I' order by index_name;";
const tagged = (out: string) => out.split('\n').map(line => line.trimEnd()).filter(line => line.startsWith('i:')).map(line => line.slice(2));

describe('the index of a key constraint', () => {
  it('witness: a PRIMARY KEY with no existing index creates one named after the constraint', async () => {
    expect(tagged(await sql('alter table c##i add constraint c_pk primary key (a, b);', indexes))).toEqual(['C_PK:UNIQUE']);
  });
  it('an existing index on the same columns is reused', async () => {
    expect(tagged(await sql('create unique index c##i_u2 on c##i (a, b);', 'alter table c##i add constraint c_pk primary key (a, b);', indexes))).toEqual(['C##I_U2:UNIQUE']);
  });
  it('a non-unique index is reused by a UNIQUE constraint', async () => {
    expect(tagged(await sql('create index c##i_n on c##i (c);', 'alter table c##i add constraint c_u unique (c);', indexes))).toEqual(['C##I_N:NONUNIQUE']);
  });
  it('DROP CONSTRAINT keeps a reused index', async () => {
    expect(tagged(await sql('create unique index c##i_u2 on c##i (a, b);', 'alter table c##i add constraint c_pk primary key (a, b);', 'alter table c##i drop constraint c_pk;', indexes))).toEqual(['C##I_U2:UNIQUE']);
  });
  it('DROP CONSTRAINT drops the index it created', async () => {
    expect(tagged(await sql('alter table c##i add constraint c_pk primary key (a, b);', 'alter table c##i drop constraint c_pk;', indexes))).toEqual([]);
  });
  it('KEEP INDEX keeps the index of the constraint', async () => {
    expect(tagged(await sql('alter table c##i add constraint c_pk primary key (a, b);', 'alter table c##i drop constraint c_pk keep index;', indexes))).toEqual(['C_PK:UNIQUE']);
  });
  it('DROP INDEX drops a reused index', async () => {
    expect(tagged(await sql('create unique index c##i_u2 on c##i (a, b);', 'alter table c##i add constraint c_pk primary key (a, b);', 'alter table c##i drop primary key drop index;', indexes))).toEqual([]);
  });
});

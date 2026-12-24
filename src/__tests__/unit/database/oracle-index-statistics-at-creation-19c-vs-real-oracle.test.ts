/*
 * Measured on Oracle 19c EE 19.9 (q99, q100): the index created by a PRIMARY KEY / UNIQUE constraint carries
 * statistics at creation like a CREATE INDEX does (NUM_ROWS, DISTINCT_KEYS, BLEVEL, LEAF_BLOCKS), and a bitmap
 * index counts its key entries: NUM_ROWS, SAMPLE_SIZE and CLUSTERING_FACTOR equal the number of distinct keys.
 * Before the fix 2 of 3 cases fail; the witness is the statistics of a plain index.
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


const lab = (...lines: string[]) => sql('create user c##z_f identified by x quota unlimited on users;', 'grant create session, create procedure, create table, create trigger to c##z_f;', 'connect c##z_f/x', ...lines);

const indexes = (...lines: string[]) => lab('create table t (a number, d number);', 'insert into t select level, mod(level,3) from dual connect by level<=50;', ...lines);

describe('index statistics at creation against 19c', () => {
  it('plain index (witness)', async () => {
    const out = await indexes('create index i1 on t(a);', "select num_rows||':'||distinct_keys from user_indexes where index_name='I1';");
    expect(out).toContain('50:50');
  });
  it('constraint index', async () => {
    const out = await indexes('alter table t add constraint pk primary key (a);', "select num_rows||':'||distinct_keys||':'||leaf_blocks from user_indexes where index_name='PK';");
    expect(out).toContain('50:50:1');
  });
  it('bitmap index', async () => {
    const out = await indexes('create bitmap index i3 on t(d);', "select num_rows||':'||sample_size||':'||clustering_factor from user_indexes where index_name='I3';");
    expect(out).toContain('3:3:3');
  });
});

/**
 * Index statistics against Oracle Database Free 23.26.4 (docker), b171/b172 batteries: CREATE INDEX and ALTER INDEX ... REBUILD compute the statistics of the index (NUM_ROWS, DISTINCT_KEYS, LAST_ANALYZED,
 * GLOBAL_STATS YES) while the table keeps none; an insert afterwards does not move them until the next rebuild; the index of a constraint created with the table has none. The exact LEAF_BLOCKS and
 * CLUSTERING_FACTOR of the simulator are a heuristic and are not pinned.
 * Discrimination (git stash -- src/database): 2 of 3 cases fail before; the witness (the constraint index has no statistics) passes either way.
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
const flat = (text: string) => text.replace(/\s+/g, ' ');

const FILL = ['create table z_t (id number, a varchar2(10), b number);', "insert into z_t select level, 'x'||level, mod(level,3) from dual connect by level <= 1000;", 'create index z_i1 on z_t(a);', 'create index z_i3 on z_t(b);'];
const LINE = 'SET PAGESIZE 100 LINESIZE 200';

describe('index statistics', () => {
  it('CREATE INDEX computes the index statistics, the table keeps none', async () => {
    const out = await sql(LINE, ...FILL, "select index_name, distinct_keys, num_rows, global_stats, user_stats from user_indexes where table_name = 'Z_T' order by 1;", "select num_rows from user_tables where table_name = 'Z_T';");
    expect(flat(out)).toMatch(/Z_I1 1000 1000 YES NO Z_I3 3 1000 YES NO/);
    expect(flat(out).trim()).toMatch(/NUM_ROWS -+$/);
  });
  it('an insert does not move them, a rebuild does', async () => {
    const out = await sql(LINE, ...FILL, "insert into z_t values (2000, 'new', 1);", "select distinct_keys, num_rows from user_indexes where index_name = 'Z_I1';", 'alter index z_i1 rebuild;', "select distinct_keys, num_rows from user_indexes where index_name = 'Z_I1';");
    expect(flat(out)).toMatch(/1000 1000 .*1001 1001/);
  });
  it('the index of a constraint made with the table has no statistics', async () => {
    const out = await sql(LINE, 'create table z_t2 (id number primary key);', "select num_rows, global_stats from user_indexes where table_name = 'Z_T2';");
    expect(flat(out)).toMatch(/NUM_ROWS GLO -+ -+ NO/);
  });
});

// Measured against Oracle 19.9: ANALYZE INDEX did nothing (COMPUTE/ESTIMATE left USER_INDEXES empty, VALIDATE STRUCTURE did not fill
// INDEX_STATS which did not exist, an unknown index was accepted instead of ORA-01418) and a LONG column in a concatenation
// (USER_IND_EXPRESSIONS.COLUMN_EXPRESSION) was concatenated instead of ORA-00932.
// 6 of 7 cases fail before the fix (the empty INDEX_STATS case failed with ORA-00942); the witness (ANALYZE TABLE) passes either way.
// INDEX_STATS values are the real ones for a 100-row sequential index (the model's limits are in TODO.md [oracle-index-stats-model]).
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 200\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

const lab = [
  'create table c##z_s (a number, b varchar2(10));',
  'create index c##z_si on c##z_s (a);',
  "insert into c##z_s select level,'abc' from dual connect by level<=100;",
  'commit;',
];

describe('ANALYZE INDEX and LONG concatenation (19c)', () => {
  it('witness: ANALYZE TABLE still works', async () => {
    expect(await sql(...lab, 'analyze table c##z_s compute statistics;', "select num_rows from user_tables where table_name = upper('c##z_s');")).toMatch(/\n\s+100\n/);
  });
  it('COMPUTE STATISTICS fills the index statistics', async () => {
    const out = await sql(...lab, 'analyze index c##z_si compute statistics;', "select num_rows||'|'||distinct_keys||'|'||blevel from user_indexes where index_name = upper('c##z_si');");
    expect(out).toContain('100|100|0');
  });
  it('DELETE STATISTICS empties them again', async () => {
    const out = await sql(...lab, 'analyze index c##z_si compute statistics;', 'analyze index c##z_si delete statistics;', "select nvl(num_rows,-1) from user_indexes where index_name = upper('c##z_si');");
    expect(out).toMatch(/\n\s+-1\n/);
  });
  it('VALIDATE STRUCTURE fills INDEX_STATS', async () => {
    const out = await sql(...lab, 'analyze index c##z_si validate structure;', "select height||'|'||blocks||'|'||lf_rows||'|'||lf_blks||'|'||lf_rows_len||'|'||lf_blk_len||'|'||br_rows||'|'||distinct_keys||'|'||most_repeated_key||'|'||btree_space||'|'||used_space||'|'||pct_used||'|'||rows_per_key||'|'||blks_gets_per_access from index_stats;");
    expect(out).toContain('1|8|100|1|1400|7996|0|100|1|7996|1400|18|1|2');
  });
  it('INDEX_STATS is empty before any validation', async () => {
    expect((await sql('select count(*) from index_stats;')).trim()).toBe('0');
  });
  it('an unknown index is ORA-01418', async () => {
    expect(await sql('analyze index c##z_nosuch validate structure;')).toContain('ORA-01418');
  });
  it('a LONG column cannot be concatenated', async () => {
    const out = await sql(...lab, "create index c##z_sf on c##z_s (upper(b));", "select index_name||':'||column_expression from user_ind_expressions where table_name = upper('c##z_s');");
    expect(out).toContain('ORA-00932: inconsistent datatypes: expected CHAR got LONG');
  });
});

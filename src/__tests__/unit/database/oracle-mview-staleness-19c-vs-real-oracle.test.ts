/*
 * Measured on Oracle 19c (19.9, q194-q196): STALENESS, COMPILE_STATE and AFTER_FAST_REFRESH of a materialized
 * view become NEEDS_COMPILE when DML on a base table COMMITS (an uncommitted or rolled back change leaves FRESH,
 * ON COMMIT views included) or when the base table gets a new column; AFTER_FAST_REFRESH is NA for a COMPLETE
 * view. 4 of 4 cases fail before (even a fresh view showed AFTER_FAST_REFRESH NA); no case passes either way.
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

const setup = ['create user u1 identified by u1 quota unlimited on users;', 'grant create session, create table, create materialized view to u1;', 'connect u1/u1', 'create table t1 (id number primary key, v varchar2(10));', 'insert into t1 values (1, 1);', 'commit;'];
const state = 'select staleness || \'/\' || compile_state || \'/\' || after_fast_refresh from user_mviews;';

describe('materialized view staleness', () => {
  it('witness: a fresh view', async () => {
    expect(await sql(...setup, 'create materialized view mv1 as select id from t1;', state)).toContain('FRESH/VALID/FRESH');
  });
  it('an uncommitted insert leaves it FRESH, the commit makes it NEEDS_COMPILE', async () => {
    const before = await sql(...setup, 'create materialized view mv1 as select id from t1;', 'insert into t1 values (2, 2);', state);
    expect(before).toContain('FRESH/VALID/FRESH');
    const after = await sql(...setup, 'create materialized view mv1 as select id from t1;', 'insert into t1 values (2, 2);', 'commit;', state);
    expect(after).toContain('NEEDS_COMPILE/NEEDS_COMPILE/NEEDS_COMPILE');
  });
  it('a rollback leaves it FRESH and a COMPLETE view has no AFTER_FAST_REFRESH', async () => {
    const out = await sql(...setup, 'create materialized view mv1 refresh complete on demand as select id from t1;', 'insert into t1 values (2, 2);', 'rollback;', state);
    expect(out).toContain('FRESH/VALID/NA');
  });
  it('a new column on the base table makes it NEEDS_COMPILE', async () => {
    const out = await sql(...setup, 'create materialized view mv1 as select id from t1;', 'alter table t1 add (x number);', state);
    expect(out).toContain('NEEDS_COMPILE/NEEDS_COMPILE/NEEDS_COMPILE');
  });
});

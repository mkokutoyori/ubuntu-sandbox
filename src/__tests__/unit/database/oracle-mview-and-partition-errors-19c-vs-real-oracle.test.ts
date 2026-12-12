/**
 * Materialized view and partition errors measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b71: CREATE of an existing materialized view is ORA-12006 (caret under the first base table), DROP of an unknown one is ORA-12003, both worded "materialized view or zonemap", and a missing partition in FROM t PARTITION (p9) is ORA-02149 with the caret under the name.
 * Discrimination (git stash -- src/database): 3 of 4 cases fail before; the witness (a created materialized view refreshes) passes either way.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\n${lines.join('\n')}\nEXIT\nEOF`);

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table, create materialized view to c##z_t;', 'connect c##z_t/x', 'create table t (id number);', 'create materialized view mv1 as select id from t;', ...lines);

describe('19c materialized views and partitions', () => {
  it('WITNESS: a created materialized view refreshes', async () => {
    expect(await lab("begin dbms_mview.refresh('MV1'); end;", '/')).toContain('PL/SQL procedure successfully completed.');
  });
  it('CREATE of an existing materialized view', async () => {
    expect(await lab('create materialized view mv1 as select id from t;')).toContain('create materialized view mv1 as select id from t\n' + ' '.repeat(47) + '*\nERROR at line 1:\nORA-12006: materialized view or zonemap "C##Z_T"."MV1" already exists');
  });
  it('DROP of an unknown materialized view', async () => {
    expect(await lab('drop materialized view nope;')).toContain('ORA-12003: materialized view or zonemap "C##Z_T"."NOPE" does not exist');
  });
  it('a missing partition in FROM', async () => {
    const out = await lab('create table p (id number) partition by range (id) (partition p1 values less than (10));', 'select * from p partition (p9);');
    expect(out).toContain('select * from p partition (p9)\n' + ' '.repeat(27) + '*\nERROR at line 1:\nORA-02149: Specified partition does not exist');
  });
});

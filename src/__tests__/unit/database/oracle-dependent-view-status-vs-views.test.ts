/**
 * DBA_OBJECTS.STATUS of a view against the objects it reads, measured on Oracle Database Free 23.26.4 (docker) with one script run on both sides: after DROP TABLE the views built on
 * the table are INVALID (and SELECT on them fails with ORA-04063); the simulator kept saying VALID. The status is derived from what the view reads, at query time, so it cannot drift:
 * a table that comes back (FLASHBACK ... TO BEFORE DROP, re-creation) makes the view usable again, as the automatic recompilation of Oracle does on the next access.
 * Discrimination (git stash of the tracked sources, 4 cases): 2 fall before the fix (the invalidation and ORA-04063); the other two pass either way, the witness of healthy views and the return of the table.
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

beforeEach(async () => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
  await sql('CREATE USER zzd IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;', 'CREATE TABLE zzd.t (a NUMBER, b NUMBER);', 'CREATE TABLE zzd.u (a NUMBER);',
    'CREATE VIEW zzd.v1 AS SELECT a FROM zzd.t;', 'CREATE VIEW zzd.v2 AS SELECT t.a FROM zzd.t t JOIN zzd.u ON t.a = u.a;', 'CREATE VIEW zzd.v3 AS SELECT a FROM zzd.u;', 'CREATE VIEW zzd.v4 AS SELECT * FROM zzd.v1;');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nSET PAGESIZE 1000\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const statuses = async () => flat(await sql("SELECT object_name, status FROM dba_objects WHERE owner = 'ZZD' AND object_type = 'VIEW' ORDER BY 1;"));

describe('view status', () => {
  it('every view is VALID while its tables exist (witness)', async () => {
    expect(await statuses()).toMatch(/V1 VALID V2 VALID V3 VALID V4 VALID/);
  });

  it('DROP TABLE invalidates the views that read it, directly (V1, V2) or through another view (V4)', async () => {
    await sql('DROP TABLE zzd.t;');
    expect(await statuses()).toMatch(/V1 INVALID V2 INVALID V3 VALID V4 INVALID/);
  });

  it('the table coming back leaves them INVALID until they are read, as measured on 19c', async () => {
    await sql('DROP TABLE zzd.t;', 'FLASHBACK TABLE zzd.t TO BEFORE DROP;');
    expect(await statuses()).toMatch(/V1 INVALID V2 INVALID V3 VALID V4 INVALID/);
    await sql('SELECT * FROM zzd.v1;');
    expect(await statuses()).toMatch(/V1 VALID V2 INVALID V3 VALID V4 INVALID/);
  });
});

describe('reading an invalid view', () => {
  it('is ORA-04063 naming the view', async () => {
    await sql('DROP TABLE zzd.t;');
    expect(await sql('SELECT * FROM zzd.v1;')).toMatch(/ORA-04063: view "ZZD\.V1" has errors/);
  });
});

describe('columns of a view', () => {
  it('DBA_TAB_COLUMNS lists the columns of a view with their types, and CREATE OR REPLACE VIEW replaces them', async () => {
    const columns = async () => flat(await sql("SELECT column_name, data_type, column_id FROM dba_tab_columns WHERE owner = 'ZZD' AND table_name = 'V1' ORDER BY column_id;"));
    expect(await columns()).toMatch(/A NUMBER 1/);
    await sql('CREATE OR REPLACE VIEW zzd.v1 AS SELECT a, b AS bee FROM zzd.t;');
    expect(await columns()).toMatch(/A NUMBER 1 BEE NUMBER 2/);
  });
});

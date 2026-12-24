/**
 * Views against Oracle Database Free 23.26.4 (docker), one script on both sides: INSERT/UPDATE/DELETE on a view answered ORA-00942 (Oracle: they reach the base table of an updatable view, WITH CHECK OPTION
 * answers ORA-01402, WITH READ ONLY ORA-42399, a DISTINCT/GROUP BY view ORA-01732, an expression column ORA-01733); DBA_VIEWS.TEXT was the re-serialised query in capitals, READ_ONLY always N; WITH CHECK OPTION / READ ONLY
 * created no V / O constraint (WITH CHECK OPTION CONSTRAINT name was a parse error); the column list of a view was kept in lower case, nullability of a view column was always Y; DBA_UPDATABLE_COLUMNS and ALTER VIEW COMPILE
 * did not exist. Discrimination (git stash of the tracked sources): 10 of 11 cases fail before the fix; the witness passes either way.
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
  await sql('CREATE USER zzu IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;',
    'CREATE TABLE zzu.t (id NUMBER PRIMARY KEY, n NUMBER NOT NULL, s VARCHAR2(10) DEFAULT \'dd\');',
    'INSERT INTO zzu.t VALUES (1, 10, \'a\');', 'INSERT INTO zzu.t VALUES (2, 20, \'b\');',
    'CREATE VIEW zzu.v1 AS SELECT id, n FROM zzu.t WHERE n > 5 WITH CHECK OPTION CONSTRAINT v1_ck;',
    'CREATE VIEW zzu.vg AS SELECT n, COUNT(*) c FROM zzu.t GROUP BY n;',
    'CREATE VIEW zzu.vd AS SELECT DISTINCT n FROM zzu.t;',
    'CREATE VIEW zzu.ve AS SELECT id, n * 2 dbl FROM zzu.t;',
    'CREATE VIEW zzu.vr (a, b) AS SELECT id, s FROM zzu.t WITH READ ONLY;');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const baseRows = async () => flat(await sql('SELECT id || \':\' || n AS s FROM zzu.t ORDER BY id;'));

describe('DML through a view', () => {
  it('witness: the base table holds its two rows', async () => {
    const rows = await baseRows();
    expect(rows).toContain('1:10');
    expect(rows).toContain('2:20');
  });
  it('inserts, updates and deletes through a simple view', async () => {
    await sql('INSERT INTO zzu.v1 (id, n) VALUES (3, 30);', 'UPDATE zzu.v1 SET n = n + 1 WHERE id = 1;', 'DELETE FROM zzu.v1 WHERE id = 2;');
    const rows = await baseRows();
    expect(rows).toContain('3:30');
    expect(rows).toContain('1:11');
    expect(rows).not.toContain('2:20');
  });
  it('applies the base table defaults and NOT NULL through the view', async () => {
    expect(await sql('INSERT INTO zzu.v1 (id) VALUES (4);')).toContain('ORA-01400');
    await sql('INSERT INTO zzu.v1 VALUES (5, 50);');
    expect(flat(await sql('SELECT s AS x FROM zzu.t WHERE id = 5;'))).toContain('dd');
  });
  it('enforces WITH CHECK OPTION (ORA-01402)', async () => {
    expect(await sql('INSERT INTO zzu.v1 VALUES (6, 1);')).toContain('ORA-01402');
    expect(await sql('UPDATE zzu.v1 SET n = 1 WHERE id = 1;')).toContain('ORA-01402');
    expect(await baseRows()).toContain('1:10');
  });
  it('refuses a read-only view (ORA-42399)', async () => {
    expect(await sql('INSERT INTO zzu.vr VALUES (1, \'x\');')).toContain('ORA-42399');
    expect(await sql('DELETE FROM zzu.vr;')).toContain('ORA-42399');
  });
  it('refuses a GROUP BY / DISTINCT view (ORA-01732) and an expression column (ORA-01733)', async () => {
    expect(await sql('DELETE FROM zzu.vg;')).toContain('ORA-01732');
    expect(await sql('INSERT INTO zzu.vd VALUES (1);')).toContain('ORA-01732');
    expect(await sql('INSERT INTO zzu.vg VALUES (1, 1);')).toContain('ORA-01733');
    expect(await sql('UPDATE zzu.ve SET dbl = 1;')).toContain('ORA-01733');
  });
});

describe('view dictionary', () => {
  it('keeps the text as written and flags READ_ONLY', async () => {
    expect(flat(await sql("SELECT text FROM dba_views WHERE owner = 'ZZU' AND view_name = 'VR';"))).toContain('SELECT id, s FROM zzu.t WITH READ ONLY');
    expect(flat(await sql("SELECT text_length || ':' || read_only AS s FROM dba_views WHERE owner = 'ZZU' AND view_name = 'VR';"))).toContain('38:Y');
  });
  it('creates a V constraint named by the user and an O constraint for READ ONLY', async () => {
    expect(flat(await sql("SELECT constraint_name || ':' || constraint_type || ':' || table_name AS s FROM dba_constraints WHERE owner = 'ZZU' AND constraint_type IN ('V','O') ORDER BY 1;"))).toMatch(/SYS_C\d+:O:VR V1_CK:V:V1/);
  });
  it('upper-cases an explicit column list and inherits NOT NULL', async () => {
    expect(flat(await sql("SELECT column_name || ':' || nullable AS s FROM dba_tab_columns WHERE owner = 'ZZU' AND table_name = 'VR' ORDER BY column_id;"))).toContain('A:N B:Y');
  });
  it('lists the updatable columns of every view', async () => {
    const out = flat(await sql("SELECT table_name || '.' || column_name || ':' || updatable AS s FROM dba_updatable_columns WHERE owner = 'ZZU' ORDER BY 1;"));
    expect(out).toContain('V1.ID:YES');
    expect(out).toContain('VE.DBL:NO');
    expect(out).toContain('VR.A:NO');
  });
  it('compiles a view and warns when its base is gone', async () => {
    expect(await sql('ALTER VIEW zzu.v1 COMPILE;')).toContain('View altered.');
    await sql('DROP TABLE zzu.t PURGE;');
    expect(await sql('ALTER VIEW zzu.v1 COMPILE;')).toContain('Warning: View altered with compilation errors.');
  });
});

/**
 * ALTER TABLE ... SET UNUSED and DROP UNUSED COLUMNS against the dictionary, measured on Oracle Database Free 23.26.4 (docker) with one script run on both sides: both statements were
 * syntax errors, DBA_UNUSED_COL_TABS did not exist, DROP COLUMN of an unknown column was not ORA-00904 and the last column of a table could be dropped (ORA-12983).
 * Discrimination (git stash of the tracked sources, 5 cases): all 5 fall before the fix (the witness reads DBA_UNUSED_COL_TABS, which did not exist).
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
  await sql('CREATE USER zzu IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;', 'CREATE TABLE zzu.t (a NUMBER, b VARCHAR2(5), c NUMBER);', "INSERT INTO zzu.t VALUES (1, 'x', 3);", 'COMMIT;');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const columns = async () => flat(await sql("SELECT column_name FROM dba_tab_columns WHERE owner = 'ZZU' AND table_name = 'T' ORDER BY column_id;"));
const unused = async () => {
  const output = await sql("SELECT count AS n FROM dba_unused_col_tabs WHERE owner = 'ZZU';");
  return /no rows selected/.test(output) ? 0 : Number(/\bN\s+-+\s+(\d+)/.exec(output)![1]);
};

describe('SET UNUSED', () => {
  it('hides the column from the dictionary and from SELECT *, and counts it in DBA_UNUSED_COL_TABS', async () => {
    expect(await sql('ALTER TABLE zzu.t SET UNUSED COLUMN b;')).toContain('Table altered.');
    expect(await columns()).toMatch(/A C/);
    expect(await columns()).not.toMatch(/\bB\b/);
    expect(await unused()).toBe(1);
    const row = flat(await sql('SELECT * FROM zzu.t;'));
    expect(row).toMatch(/A C/);
  });

  it('SET UNUSED (a, c) takes several and a new column of the same name can be added', async () => {
    await sql('ALTER TABLE zzu.t SET UNUSED COLUMN b;', 'ALTER TABLE zzu.t ADD (b NUMBER);', 'ALTER TABLE zzu.t SET UNUSED (a, c);');
    expect(await unused()).toBe(3);
    expect(await columns()).toMatch(/\bB\b/);
  });

  it('DROP UNUSED COLUMNS empties the count', async () => {
    await sql('ALTER TABLE zzu.t SET UNUSED COLUMN b;');
    expect(await sql('ALTER TABLE zzu.t DROP UNUSED COLUMNS;')).toContain('Table altered.');
    expect(await unused()).toBe(0);
  });

  it('an unknown column is ORA-00904 and the last column of a table ORA-12983', async () => {
    expect(await sql('ALTER TABLE zzu.t SET UNUSED COLUMN nosuch;')).toMatch(/ORA-00904: "NOSUCH": invalid identifier/);
    expect(await sql('ALTER TABLE zzu.t DROP COLUMN nosuch;')).toMatch(/ORA-00904: "NOSUCH": invalid identifier/);
    await sql('ALTER TABLE zzu.t DROP COLUMN a;', 'ALTER TABLE zzu.t DROP COLUMN b;');
    expect(await sql('ALTER TABLE zzu.t DROP COLUMN c;')).toMatch(/ORA-12983: cannot drop all columns in a table/);
  });

  it('a plain DROP COLUMN leaves no unused column', async () => {
    await sql('ALTER TABLE zzu.t DROP COLUMN b;');
    expect(await columns()).toMatch(/A C/);
    expect(await unused()).toBe(0);
  });
});

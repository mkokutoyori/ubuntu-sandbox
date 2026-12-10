/**
 * SET FEEDBACK threshold against Oracle Database Free 23.26.4 (docker): SQL*Plus starts with FEEDBACK ON for 6 or more rows, so a query returning fewer than 6 rows prints no "n rows selected."
 * line, 6 rows and more print it, SET FEEDBACK ON means 1 and SET FEEDBACK n sets n, "no rows selected" and the DML messages (1 row created / updated / deleted) are printed whatever the threshold, FEEDBACK OFF silences them.
 * The simulator started at 1 and printed "1 row selected." after every single-row query, which a real session never shows.
 * Discrimination (git stash -- src/database): 3 of 7 cases fail before (SHOW FEEDBACK, one row silent, 5 rows silent); the witnesses pass either way: 6 rows printed, SET FEEDBACK ON, SET FEEDBACK 2 (explicit threshold), no rows selected and the DML messages.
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
const levels = (count: number) => `SELECT level FROM dual CONNECT BY level <= ${count};`;

describe('SET FEEDBACK threshold', () => {
  it('SHOW FEEDBACK starts at 6', async () => {
    expect(await sql('SHOW FEEDBACK')).toContain('FEEDBACK ON for 6 or more rows');
  });
  it('a one row query prints no row count', async () => {
    const out = await sql('SELECT 1 FROM dual;');
    expect(out).toMatch(/-{10}\s+1\b/);
    expect(out).not.toContain('row selected');
  });
  it('5 rows print no row count', async () => {
    expect(await sql(levels(5))).not.toContain('rows selected');
  });
  it('WITNESS: 6 rows print the row count', async () => {
    expect(await sql(levels(6))).toContain('6 rows selected.');
  });
  it('WITNESS: SET FEEDBACK ON brings back the one row count', async () => {
    expect(await sql('SET FEEDBACK ON', 'SELECT 1 FROM dual;')).toContain('1 row selected.');
  });
  it('SET FEEDBACK 2 prints 2 rows and not 1', async () => {
    const out = await sql('SET FEEDBACK 2', levels(2), 'SELECT 1 FROM dual;');
    expect(out).toContain('2 rows selected.');
    expect(out).not.toContain('1 row selected');
  });
  it('WITNESS: no rows selected and the DML messages ignore the threshold', async () => {
    const out = await sql('CREATE TABLE zf (a NUMBER);', 'INSERT INTO zf VALUES (1);', 'UPDATE zf SET a = 2;', 'DELETE zf;', 'SELECT * FROM zf;', 'DROP TABLE zf;');
    for (const message of ['1 row created.', '1 row updated.', '1 row deleted.', 'no rows selected']) expect(out).toContain(message);
  });
});

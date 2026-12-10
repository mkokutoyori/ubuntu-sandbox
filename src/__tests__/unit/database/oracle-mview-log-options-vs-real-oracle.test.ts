/**
 * USER_MVIEW_LOGS against Oracle Database Free 23.26.4 (docker), b117 battery: a log created WITH ROWID, SEQUENCE (v) INCLUDING NEW VALUES answers FILTER_COLUMNS YES, SEQUENCE YES, INCLUDE_NEW_VALUES YES, ROWIDS YES,
 * PRIMARY_KEY NO (the simulator parsed the filter column list and INCLUDING NEW VALUES and recorded neither); a plain log keeps NO for both.
 * Discrimination (git stash -- src/database): 1 of 3 cases fail before; the witnesses pass either way: a plain log, and the drop of a log (structural).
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
const asUser = (...lines: string[]) => sql('CREATE USER z_ml IDENTIFIED BY z_ml QUOTA UNLIMITED ON users;', 'GRANT CREATE SESSION, CREATE TABLE, CREATE MATERIALIZED VIEW TO z_ml;', 'CONNECT z_ml/z_ml', 'CREATE TABLE z_t (id NUMBER PRIMARY KEY, v NUMBER);', ...lines);
const flags = 'SELECT rowids || primary_key || filter_columns || sequence || include_new_values FROM user_mview_logs;';

describe('materialized view log options', () => {
  it('WITNESS: a plain log has no filter column and no new values', async () => {
    const out = await asUser('CREATE MATERIALIZED VIEW LOG ON z_t;', flags);
    expect(out).toMatch(/NOYESNONONO/);
  });
  it('filter columns and INCLUDING NEW VALUES are recorded', async () => {
    const out = await asUser('CREATE MATERIALIZED VIEW LOG ON z_t WITH ROWID, SEQUENCE (v) INCLUDING NEW VALUES;', flags);
    expect(out).toMatch(/YESNOYESYESYES/);
  });
  it('the log is dropped with its flags', async () => {
    const out = await asUser('CREATE MATERIALIZED VIEW LOG ON z_t WITH ROWID (v) INCLUDING NEW VALUES;', 'DROP MATERIALIZED VIEW LOG ON z_t;', 'SELECT COUNT(*) FROM user_mview_logs;');
    expect(out.replace(/\s+/g, ' ')).toMatch(/COUNT\(\*\) -+ 0/);
  });
});

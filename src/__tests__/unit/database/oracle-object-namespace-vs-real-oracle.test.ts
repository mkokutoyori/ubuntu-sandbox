/**
 * One namespace for tables, views, sequences and private synonyms, against Oracle Database Free 23.26.4 (docker): CREATE SEQUENCE over an existing sequence printed "Sequence created." and replaced it,
 * CREATE VIEW over an existing view printed "View created.", and a table, view, sequence or synonym could take the name of another kind; Oracle answers ORA-00955 for each of them, except CREATE OR REPLACE
 * VIEW / SYNONYM over an object of the same kind, which replaces it (over another kind it is ORA-00955 too).
 * Discrimination (git stash -- src/database): 9 of 11 cases fail before; the witnesses (a fresh name, OR REPLACE over the same kind) pass either way.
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
const TAKEN = 'ORA-00955: name is already used by an existing object';
const SETUP = ['CREATE TABLE zns_t (a NUMBER);', 'CREATE VIEW zns_v AS SELECT 1 a FROM dual;', 'CREATE SEQUENCE zns_s;', 'CREATE SYNONYM zns_y FOR dual;'];

describe('shared object namespace', () => {
  it('witness: a fresh name is created', async () => {
    const text = await sql(...SETUP);
    expect(text).toContain('Table created.');
    expect(text).toContain('View created.');
    expect(text).toContain('Sequence created.');
    expect(text).toContain('Synonym created.');
    expect(text).not.toContain('ORA-');
  });
  it('witness: OR REPLACE over the same kind replaces', async () => {
    const text = await sql(...SETUP, 'CREATE OR REPLACE VIEW zns_v AS SELECT 2 a FROM dual;', 'CREATE OR REPLACE SYNONYM zns_y FOR dual;');
    expect(text).not.toContain('ORA-');
  });
  it.each([
    'CREATE SEQUENCE zns_s;', 'CREATE VIEW zns_v AS SELECT 1 a FROM dual;', 'CREATE SYNONYM zns_y FOR dual;', 'CREATE TABLE zns_s (a NUMBER);', 'CREATE TABLE zns_v (a NUMBER);',
    'CREATE SEQUENCE zns_t;', 'CREATE VIEW zns_t AS SELECT 1 a FROM dual;', 'CREATE OR REPLACE VIEW zns_t AS SELECT 1 a FROM dual;', 'CREATE SYNONYM zns_t FOR dual;',
  ])('%s is refused', async (statement) => { expect(await sql(...SETUP, statement)).toContain(TAKEN); });
});

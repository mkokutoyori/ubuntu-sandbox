/**
 * Old outer-join syntax against Oracle Database Free 23.26.4 (docker), b167 battery: `WHERE e.mgr = d.id(+)` keeps the rows of E without a match (the simulator answered ORA-00936), on either side of the
 * equality, with the marker on the left table (right outer join), and a condition with the marker is part of the join while one without it filters the result.
 * Discrimination (git stash -- src/database): 6 of 6 cases fail before.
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

const SETUP = [
  'CREATE TABLE z_e (id NUMBER, mgr NUMBER, nm VARCHAR2(10));',
  'CREATE TABLE z_d (id NUMBER, nm VARCHAR2(10));',
  "INSERT INTO z_e VALUES (1, NULL, 'a');",
  "INSERT INTO z_e VALUES (2, 1, 'b');",
  "INSERT INTO z_e VALUES (3, 9, 'c');",
  "INSERT INTO z_d VALUES (1, 'x');",
  "INSERT INTO z_d VALUES (5, 'y');",
];
const rows = (text: string): string => flat(text).replace(/^.*?-{3,}[ -]*-{3,} /, '').replace(/ ?\d+ rows? selected\.?.*$/, '').trim();

describe('(+) outer join marker', () => {
  it('keeps the left rows without a match', async () => {
    expect(rows(await sql('SET PAGESIZE 100', ...SETUP, 'select e.id, d.nm from z_e e, z_d d where e.mgr = d.id(+) order by e.id;'))).toBe('1 2 x 3');
  });
  it('accepts the marker on the left-hand side of the equality', async () => {
    expect(rows(await sql('SET PAGESIZE 100', ...SETUP, 'select e.id, d.nm from z_e e, z_d d where d.id(+) = e.mgr order by e.id;'))).toBe('1 2 x 3');
  });
  it('a marker on the first table is a right outer join', async () => {
    expect(rows(await sql('SET PAGESIZE 100', ...SETUP, 'select e.id, d.nm from z_e e, z_d d where e.mgr(+) = d.id order by d.id;'))).toBe('2 x y');
  });
  it('a plain condition filters, a marked one joins', async () => {
    expect(rows(await sql('SET PAGESIZE 100', ...SETUP, "select e.id, d.nm from z_e e, z_d d where e.mgr = d.id(+) and d.nm = 'x' order by e.id;"))).toBe('2 x');
  });
  it('a marked condition is part of the join', async () => {
    expect(rows(await sql('SET PAGESIZE 100', ...SETUP, "select e.id, d.nm from z_e e, z_d d where e.mgr = d.id(+) and d.nm(+) = 'x' order by e.id;"))).toBe('1 2 x 3');
  });
  it('another condition on the first table keeps filtering', async () => {
    expect(rows(await sql('SET PAGESIZE 100', ...SETUP, 'select e.id, d.nm from z_e e, z_d d where e.mgr = d.id(+) and e.id > 1 order by e.id;'))).toBe('2 x 3');
  });
});

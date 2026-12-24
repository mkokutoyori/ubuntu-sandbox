/*
 * `systemctl list-units` on a terminal underlined almost every row. src/systemctl/systemctl-list-units.c (systemd v249)
 * underlines the last unit of each type, and it lists what unit_info_compare (src/shared/bus-unit-util.c) sorted: by type
 * first, then by name without case. The simulator sorted by name alone, so the type changed from one row to the next.
 *
 * Measured against the parent tree: 2 of 4 cases fall before the fix. Passing either way: "the list holds several
 * types" is the WITNESS of the lab, "a listing of one type" is non-regression (nothing to separate).
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

const UNDERLINE = '\x1b[0;4m';
const server = (): LinuxServer => new LinuxServer('linux-server', 'SRV');
const rowsOf = (out: string): string[] => out.split('\n').filter((line) => line.trim() !== '');
const unitOf = (row: string): string => row.replace(/\x1b\[[\d;]*m/g, '').trim().split(/\s+/)[0];
const typeOf = (unit: string): string => unit.slice(unit.lastIndexOf('.') + 1);
const typeChanges = (units: readonly string[]): number => units.filter((unit, index) => index > 0 && typeOf(unit) !== typeOf(units[index - 1])).length;

describe('systemctl list-units groups the units by type', () => {
  it('the list holds several types', async () => {
    const units = rowsOf(await server().executeCommand('systemctl list-units --no-legend')).map(unitOf);
    expect(new Set(units.map(typeOf)).size).toBeGreaterThan(2);
  });

  it('each type is one block, sorted by name', async () => {
    const units = rowsOf(await server().executeCommand('systemctl list-units --all --no-legend')).map(unitOf);
    expect(typeChanges(units)).toBe(new Set(units.map(typeOf)).size - 1);
    const services = units.filter((unit) => typeOf(unit) === 'service').map((unit) => unit.toLowerCase());
    expect(services).toEqual([...services].sort());
  });

  it('one row is underlined between two types', async () => {
    const rows = rowsOf(await server().executeCommand('SYSTEMD_COLORS=1 systemctl list-units --no-legend'));
    const units = rows.map(unitOf);
    const underlined = rows.flatMap((row, index) => (row.includes(UNDERLINE) ? [units[index]] : []));
    expect(underlined).toEqual(units.filter((unit, index) => index + 1 < units.length && typeOf(unit) !== typeOf(units[index + 1])));
    expect(underlined).toHaveLength(new Set(units.map(typeOf)).size - 1);
  });

  it('a listing of one type has no underlined row', async () => {
    const rows = rowsOf(await server().executeCommand('SYSTEMD_COLORS=1 systemctl list-units --type=service --no-legend'));
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.filter((row) => row.includes(UNDERLINE))).toEqual([]);
  });
});

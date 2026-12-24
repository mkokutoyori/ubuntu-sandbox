/**
 * Probe - a column written with its qualifier keeps its own name as heading under GROUP BY, a quoted part of a qualified name
 * is an identifier, and the target of an UPDATE or MERGE assignment may be qualified, the qualifier naming the target.
 * Measured on Oracle Free 23.26 (fixtures/oracle-23.26-qualified-columns, run with `sqlplus -s / as sysdba @script < /dev/null`).
 *
 * Under GROUP BY, ROLLUP, CUBE and HAVING a selected `u.name`, `t78.name` or `h.n` is headed NAME or N, as without grouping;
 * an expression keeps its text (`COUNT(U.N)`, `U.NAME||'X'`). `u."QN"`, `t78."QN"`, `sys.t78."QN"` and `u."NAME"` name the
 * column in a select list, GROUP BY, WHERE, ORDER BY and an UPDATE SET. The target of `SET` is `col`, `alias.col`,
 * `table.col` when the table has no alias, `schema.table.col`, or even `schema.alias.col`, in the single and the
 * `(c1, c2) = (subquery)` forms; any other qualifier (the table name behind an alias, another alias, another schema)
 * answers ORA-00904 with the qualified name, under the qualifier. The MERGE `WHEN MATCHED THEN UPDATE SET` follows the same
 * rule, the source alias included.
 *
 * The probe replays each script with FREEPDB1 renamed ORCLPDB1 and compares the screens after two reductions: the
 * `Help: https://docs.oracle.com/error-help/...` lines are dropped (19c prints none) and a tab is expanded to the next multiple
 * of eight columns (23.26 pads with tabs, SET TAB ON). A quoted name in mixed case is left out: the simulator upper-cases
 * every quoted object and column name (TODO [oracle-identifiers]).
 *
 * Discriminated with `git stash`: the four cases below the witness fail before the change (a grouped qualified column was
 * headed U.NAME; `u."QN"` kept its quotes and answered ORA-00904 `"U".""QN""`; every qualified SET target answered ORA-00927;
 * a MERGE assignment qualified by the table name or the source alias was carried out). The witness passes either way:
 * ungrouped qualified columns, grouped unqualified ones, expressions, an alias and a quoted unqualified column.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const FIXTURES = join(__dirname, 'fixtures', 'oracle-23.26-qualified-columns');

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'DB');
});

const expandTabs = (line: string): string => line.replace(/[^\t]*\t/g, chunk => chunk.slice(0, -1) + ' '.repeat(8 - ((chunk.length - 1) % 8)));

const screen = (text: string): string[] => text.replace(/\s+$/, '').split('\n')
  .filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/'))
  .map(line => expandTabs(line).replace(/ +$/, ''));

const captured = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8'));

const run = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8').replace(/FREEPDB1/g, 'ORCLPDB1'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('qualified columns under GROUP BY and as assignment targets, as Oracle 23.26 answers them', () => {
  it('WITNESS: ungrouped qualified columns, grouped unqualified ones and expressions keep their headings', async () => {
    expect(await run('witness')).toEqual(captured('witness'));
  }, 60_000);

  it('a qualified column under GROUP BY, ROLLUP, CUBE and HAVING is headed by its own name', async () => {
    expect(await run('grouped')).toEqual(captured('grouped'));
  }, 60_000);

  it('a quoted part of a qualified name is an identifier, in a query and in an UPDATE', async () => {
    expect(await run('quoted')).toEqual(captured('quoted'));
  }, 60_000);

  it('an UPDATE SET target may be qualified by the alias, the table or the schema, anything else is ORA-00904', async () => {
    expect(await run('update')).toEqual(captured('update'));
  }, 60_000);

  it('a MERGE SET target qualified by anything but the target answers ORA-00904', async () => {
    expect(await run('merge')).toEqual(captured('merge'));
  }, 60_000);
});

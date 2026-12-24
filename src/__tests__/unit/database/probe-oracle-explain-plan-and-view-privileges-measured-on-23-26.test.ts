/**
 * Probe - EXPLAIN PLAN resolves the statement it explains, and a view is reached only through a privilege on the view.
 * Measured on Oracle Free 23.26 (fixtures/oracle-23.26-explain-names, run with `sqlplus -s / as sysdba @script < /dev/null`).
 *
 * EXPLAIN PLAN parses and resolves without running: a relation that does not exist, in the FROM list, a subquery, an INSERT ...
 * SELECT or as the DML target, answers ORA-00942 under its name; an unknown column of a query, an INSERT column list, an UPDATE
 * SET list or a WHERE answers ORA-00904 under the column; a WITH name is not a relation. On a view, the explaining user's own
 * privileges on the objects under the view are checked first, the view's operation on its FROM list, SELECT on the rest, through
 * nested views: no privilege at all on one of them answers ORA-01039, another privilege ORA-01031 (23.26 wording ORA-41900), and
 * only then the privilege on the view itself (ORA-00942 or ORA-01031). Every caret sits under the name written in the statement.
 * A dictionary view (USER_TABLES, ALL_USERS, DBA_USERS, NLS_SESSION_PARAMETERS, SESSION_PRIVS, DICT, TAB) is a SYS view over SYS
 * tables: without SELECT ANY DICTIONARY its EXPLAIN PLAN answers ORA-01039, SELECT_CATALOG_ROLE included, where a V$ view the user
 * can read, DUAL and SYS.DUAL are explained. SET AUTOTRACE then reports that ORA-01039 under `Execution Plan` followed by
 * `SP2-0612: Error generating AUTOTRACE EXPLAIN report`.
 * A query or a DML statement on another user's view needs the privilege on the view (ORA-00942 without any, ORA-01031 with
 * another one, SELECT too for an UPDATE or DELETE with a WHERE), and the base table is then reached with the view owner's
 * privileges: an INSERT, UPDATE or DELETE through a granted view succeeds without any privilege on the base table.
 *
 * The probe replays each script with FREEPDB1 renamed ORCLPDB1 and compares the screens after three reductions: the
 * `Help: https://docs.oracle.com/error-help/...` lines are dropped (19c prints none); a tab is expanded to the next multiple of
 * eight columns (23.26 pads column headings and values with tabs, SET TAB ON; the caret lines carry none, so every caret is
 * compared column for column); an ORA-00942 line keeps its code only and ORA-41900 is read as ORA-01031, because 23.26 rewrote
 * these texts and the simulator prints the 19c ones (`table or view does not exist`, `insufficient privileges`).
 *
 * Discriminated with `git stash`: the five cases below the witness fail before the change (every EXPLAIN PLAN answered
 * `Explained.`, so AUTOTRACE printed a plan where SQL*Plus prints SP2-0612; SYS.DUAL answered ORA-00942; another user's view was
 * readable and writable without any privilege on it, and an INSERT through a granted view was refused for want of a privilege
 * on the base table). The witness passes either way: EXPLAIN PLAN of valid statements, the JSON_TABLE one included, and a query
 * of a granted view by a user who also holds SELECT on its base table.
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

const FIXTURES = join(__dirname, 'fixtures', 'oracle-23.26-explain-names');

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'DB');
});

const expandTabs = (line: string): string => line.replace(/[^\t]*\t/g, chunk => chunk.slice(0, -1) + ' '.repeat(8 - ((chunk.length - 1) % 8)));

const screen = (text: string): string[] => text.replace(/\s+$/, '').split('\n')
  .filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/'))
  .map(line => expandTabs(line).replace(/ +$/, ''))
  .map(line => line.replace(/^ORA-00942: .*$/, 'ORA-00942').replace(/^ORA-(?:41900|01031): .*$/, 'ORA-01031'));

const captured = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8'));

const run = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8').replace(/FREEPDB1/g, 'ORCLPDB1'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('EXPLAIN PLAN resolves names and a view needs its own privilege, as Oracle 23.26 does', () => {
  it('WITNESS: valid statements are explained and a granted view is read', async () => {
    expect(await run('witness')).toEqual(captured('witness'));
  }, 60_000);

  it('EXPLAIN PLAN answers ORA-00942 and ORA-00904 under the unknown relation or column', async () => {
    expect(await run('names')).toEqual(captured('names'));
  }, 60_000);

  it('EXPLAIN PLAN of a view checks the objects under it (ORA-01039, ORA-01031) before the view itself', async () => {
    expect(await run('views')).toEqual(captured('views'));
  }, 60_000);

  it('a query or DML on another user\'s view needs the privilege on the view, the owner answers for the base table', async () => {
    expect(await run('viewdml')).toEqual(captured('viewdml'));
  }, 60_000);

  it('EXPLAIN PLAN of a dictionary view needs SELECT ANY DICTIONARY (ORA-01039), DUAL, SYS.DUAL and a readable V$ view do not', async () => {
    expect(await run('dictionary')).toEqual(captured('dictionary'));
  }, 60_000);

  it('SET AUTOTRACE reports the ORA-01039 of its EXPLAIN PLAN and SP2-0612', async () => {
    expect(await run('autotrace')).toEqual(captured('autotrace'));
  }, 60_000);
});

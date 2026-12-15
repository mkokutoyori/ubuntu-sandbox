/*
 * Measured on Oracle 19c (q296, q297): (1) a predicate with (+) on both tables is ORA-01468 (not 01416, which is for two
 * predicates marking different tables); (2) an unqualified column present in both joined tables used in ON is ORA-00918,
 * caret on it; (3) the same table or alias twice in FROM is ORA-00918 as soon as a star or a qualified column uses it,
 * caret on the star / the column; (4) a join without ON/USING is ORA-00905 (not ORA-02000), caret on the next token or the
 * last character; (5) a recursive WITH without a column alias list is ORA-32039, caret on the recursive reference.
 * 6 of 7 cases fail before; the witness (join with ON) passes either way.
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


const sql = async (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

const ab = ['create table a (id number, v varchar2(5));', 'create table b (id number, w varchar2(5));'];
const caretOf = (out: string, statement: string): number => { const lines = out.split('\n'); return lines[lines.findIndex(l => l === statement) + 1].indexOf('*'); };

describe('join and FROM validation', () => {
  it('witness: join with ON', async () => {
    expect(await sql(...ab, 'select * from a join b on a.id = b.id;')).not.toContain('ORA-');
  });
  it('outer join marker on both sides', async () => {
    expect(await sql(...ab, 'select * from a, b where a.id(+) = b.id(+);')).toContain('ORA-01468: a predicate may reference only one outer-joined table');
  });
  it('ambiguous column in ON', async () => {
    const statement = 'select * from a join b on id = id;';
    const out = await sql(...ab, statement);
    expect(out).toContain('ORA-00918: column ambiguously defined');
    expect(caretOf(out, statement.slice(0, -1))).toBe(31);
  });
  it('same table twice', async () => {
    expect(await sql(...ab, 'select a.id from a, a;')).toContain('ORA-00918: column ambiguously defined');
  });
  it('same CTE twice with a star', async () => {
    const statement = 'with x as (select id from a) select * from x, x';
    const out = await sql(...ab, statement + ';');
    expect(caretOf(out, statement)).toBe(36);
  });
  it('join without ON', async () => {
    const statement = 'select * from a inner join b';
    const out = await sql(...ab, statement + ';');
    expect(out).toContain('ORA-00905: missing keyword');
    expect(caretOf(out, statement)).toBe(27);
  });
  it('recursive WITH without column list', async () => {
    expect(await sql('with x as (select 1 n from dual union all select n+1 from x where n < 3) select * from x;')).toContain('ORA-32039: recursive WITH clause must have column alias list');
  });
});

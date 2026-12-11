/**
 * Aggregates, windows and FETCH against Oracle Database Free 23.26.4 (docker), b181-b183 batteries: HAVING and window-function arguments must be grouped (ORA-00979, caret under the column), ranking and
 * navigation analytic functions need an ORDER BY (ORA-30485, caret under the function), a reversed window frame is ORA-30486, COUNT(ALL x) and COUNT(UNIQUE x) parse, and FETCH FIRST -1 ROWS returns nothing.
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before; the witness (a grouped HAVING) passes either way.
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

const SETUP = ['set linesize 200', 'create table c##z_t (id number, g varchar2(5), s number);', "insert into c##z_t values (1,'a',10);", "insert into c##z_t values (2,'a',20);", "insert into c##z_t values (3,'b',30);", 'commit;'];
const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${[...SETUP, ...lines].join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const refusal = (statement: string, caret: number, message: string) => `${statement}\n${' '.repeat(caret)}*\nERROR at line 1:\n${message}`;
const UNGROUPED = (name: string) => `ORA-00979: "${name}": must appear in the GROUP BY clause or be used in an aggregate function`;
const NEEDS_ORDER = 'ORA-30485: missing ORDER BY expression in the window specification';

describe('aggregate and window errors', () => {
  it('WITNESS: a grouped HAVING', async () => {
    expect(flat(await sql('select g from c##z_t group by g having sum(s) > 25;'))).toContain('G ----- a b');
  });
  it('HAVING on an ungrouped column is ORA-00979', async () => {
    const statement = 'select count(*) from c##z_t having count(*) > 1 and id = 1';
    expect(await sql(`${statement};`)).toContain(refusal(statement, 52, UNGROUPED('ID')));
  });
  it('a window argument must be grouped', async () => {
    const statement = 'select sum(s) over () from c##z_t group by g';
    expect(await sql(`${statement};`)).toContain(refusal(statement, 11, UNGROUPED('S')));
  });
  it('ROW_NUMBER without ORDER BY is ORA-30485', async () => {
    const statement = 'select id, row_number() over () from c##z_t';
    expect(await sql(`${statement};`)).toContain(refusal(statement, 11, NEEDS_ORDER));
  });
  it('RANK without ORDER BY is ORA-30485', async () => {
    const statement = 'select rank() over (partition by g) from c##z_t';
    expect(await sql(`${statement};`)).toContain(refusal(statement, 7, NEEDS_ORDER));
  });
  it('a reversed frame is ORA-30486', async () => {
    const statement = 'select sum(s) over (order by id rows between 1 following and 1 preceding) from c##z_t';
    expect(await sql(`${statement};`)).toContain(refusal(statement, 7, 'ORA-30486: invalid window aggregation group in the window specification'));
  });
  it('COUNT(ALL x) and COUNT(UNIQUE x) parse', async () => {
    expect(flat(await sql('select count(all g), count(unique g) from c##z_t;'))).toContain('3 2');
  });
  it('FETCH FIRST -1 ROWS returns nothing', async () => {
    expect(await sql('select id from c##z_t order by id fetch first -1 rows only;')).toContain('no rows selected');
  });
});

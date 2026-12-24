/**
 * Measured with SQL*Plus 19.3.0.0.0: SET MARKUP CSV {ON|OFF} [DELIMITER c] [QUOTE {ON|OFF}], the same
 * options through sqlplus -m, and what a query, a NULL, a number, a COLUMN format, a refused option and
 * PRINT of a REF CURSOR print.
 *
 * Before the change SET MARKUP was an unknown option (SP2-0158) and PRINT of a REF CURSOR gave no row
 * count: the 8 cases fall, the last one (SET MARKUP CSV OFF) because of the refusal line alone, its
 * ordinary report being the witness of the lab.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let server: LinuxServer;

async function printed(lines: readonly string[], options = ''): Promise<string> {
  await server.executeCommand(`cat > /tmp/q.sql <<'E'\n${lines.join('\n')}\nexit\nE`);
  return server.executeCommand(`su - oracle -c 'sqlplus -s ${options} / as sysdba @/tmp/q.sql'`);
}

const TWO_ROWS = `select n, nom, d from (
  select 22.5 n, 'Paul "le"' nom, to_date(null) d from dual union all
  select -3, 'a,b' || chr(10) || 'c', date '2024-03-29' from dual);`;

beforeEach(() => {
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'db1');
});

describe('SET MARKUP CSV', () => {
  it('quotes texts, doubles their quotes, leaves numbers and NULL bare', async () => {
    expect(await printed(['set markup csv on', TWO_ROWS])).toBe('\n"N","NOM","D"\n22.5,"Paul ""le""",\n-3,"a,b\nc","29-MAR-24"\n');
  });

  it('ignores the page and the line size', async () => {
    const output = await printed(['set markup csv on', 'set pagesize 3 linesize 20 feedback off', "select level, rpad('y', 50, 'y') l from dual connect by level <= 5;"]);
    expect(output.split('\n').filter((line) => line !== '')).toEqual(['"LEVEL","L"', ...[1, 2, 3, 4, 5].map((level) => `${level},"${'y'.repeat(50)}"`)]);
  });

  it('prints no heading line under HEADING OFF', async () => {
    expect(await printed(['set markup csv on', 'set heading off feedback off', TWO_ROWS])).toBe('22.5,"Paul ""le""",\n-3,"a,b\nc","29-MAR-24"');
  });

  it('a delimiter and QUOTE OFF', async () => {
    expect(await printed(['set markup csv on delimiter "|" quote off', 'set feedback off', TWO_ROWS])).toBe('\nN|NOM|D\n22.5|Paul "le"|\n-3|a,b\nc|29-MAR-24');
  });

  it('a number with a COLUMN format is a text; a noprint column keeps its values', async () => {
    expect(await printed(['set markup csv on', 'set feedback off', 'column n heading "Le n" format 009.99', 'column nom noprint', TWO_ROWS]))
      .toBe('\n"Le n","","D"\n"022.50","Paul ""le""",\n"-003.00","a,b\nc","29-MAR-24"');
  });

  it('refuses what is not an option, and SHOW MARKUP tells the setting', async () => {
    const output = await printed(['set markup csv', 'set markup csv maybe', 'set markup csv on delimiter ab', 'set markup foo', 'set markup csv on delimiter "|"', 'show markup']);
    const usage = ['Usage: SET MARKUP [HTML htlm_options|CSV csv_options]', "See SQL*Plus User's Guide for detailed HTML and CSV options."];
    const lines = output.split('\n');
    expect(lines.slice(0, 6)).toEqual(['SP2-0281: csv missing set option', ...usage, 'SP2-0306: Invalid option.', 'SP2-1660: Invalid option. Only a single character be specified.', 'SP2-0158: unknown SET option "foo"']);
    expect(lines.slice(-1)).toEqual(['markup CSV ON DELIMITER | QUOTE ON']);
  });

  it('sqlplus -m sets it for the session, and PRINT of a REF CURSOR counts its rows', async () => {
    const output = await printed(['set feedback 1', 'var x refcursor', 'exec open :x for select 1 a from dual union all select 2 from dual', 'print x'], '-m "csv on"');
    expect(output).toContain('\n"A"\n1\n2\n\n2 rows selected.\n');
  });

  it('OFF brings the ordinary report back', async () => {
    expect(await printed(['set feedback off', 'set markup csv off', "select 1 a, 'c' b from dual;"])).toMatch(/^\n\s+A B\n-{10} -\n\s+1 c$/);
  });
});

/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-date-input holds what was typed at SQL*Plus and what the real server answered.
 * A text becomes a date through the format AND the language of the session wherever a date is expected: INSERT, UPDATE, MERGE, DEFAULT, comparison, BETWEEN, IN, date functions, NVL, GREATEST;
 * it is refused with the caret on the text when it does not match. A TIMESTAMP reads its separators more strictly than a DATE. A date becomes a text through the same settings in LIKE, || and the
 * text functions. A DATE and a TIMESTAMP together give a TIMESTAMP in UNION, CASE and COALESCE.
 *
 * Discriminated in a worktree at the previous commit: 11 of 12 cases fail before. Passes either way: the WITNESS (a text in the default format goes into a DATE column).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-date-input');

let server: LinuxServer;

const sqlplus = async (script: string): Promise<string[]> =>
  String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\nset pages 100 lines 160\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines
  .map(line => line.replace(/\s+/g, ' ').trim())
  .filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('Texts read as dates and dates shown as texts', () => {
  it.each([
    'month-and-day-names', 'date-language-parameter', 'names-in-the-session-language', 'text-into-a-date-column', 'text-in-dml-and-conditions', 'timestamp-format-strictness',
    'separators-and-clocks', 'defaults-and-branches', 'dates-shown-as-text', 'date-and-timestamp-together',
  ])('%s.sql gets the lines of the real 19.3', async (name) => {
    expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });

  it('a MERGE that updates two identical rows leaves two rows, not one shared by both', async () => {
    const lines = comparable(await sqlplus([
      'set pages 0', 'create table zm (id number, v number);', 'insert into zm values (1, 0);', 'insert into zm values (1, 0);',
      'merge into zm using (select 1 id from dual) s on (zm.id = s.id) when matched then update set v = v + 1;',
      'merge into zm using (select 1 id from dual) s on (zm.id = s.id) when matched then update set v = v + 1;',
      'update zm set v = 9 where rownum = 1;', 'select v from zm order by v;',
    ].join('\n')));
    expect(lines.slice(-5)).toEqual(['2 rows merged.', '2 rows merged.', '1 row updated.', '2', '9']);
  });

  it('WITNESS: a text in the default format goes into a DATE column', async () => {
    const lines = comparable(await sqlplus("set pages 0\ncreate table zw (d date);\ninsert into zw values ('05-APR-20');\nselect to_char(d, 'YYYY-MM-DD') from zw;"));
    expect(lines).toEqual(['Table created.', '1 row created.', '2020-04-05']);
  });
});

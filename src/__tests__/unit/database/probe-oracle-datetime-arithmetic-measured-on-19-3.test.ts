/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-datetime-arithmetic holds four scripts typed at SQL*Plus and what the real
 * server answered: every-pair-of-types.sql is the 256 combinations of + - * / between DATE, NUMBER, VARCHAR2, TIMESTAMP, TIMESTAMP WITH TIME ZONE,
 * the two intervals and NULL; the others cover interval literals, interval columns, comparisons, PL/SQL and values out of range.
 *
 * Discriminated with git stash: 5 of the 6 cases fall before the fix. The one that passes either way is the WITNESS: a date plus a number and the days between two
 * dates, which were already right and prove the server and SQL*Plus of the lab answer.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-datetime-arithmetic');

let server: LinuxServer;

async function sqlplus(script: string): Promise<string[]> {
  const output = String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`));
  return output.split('\n').filter(line => line.trim() !== '');
}

const withoutContinuationPrompt = (line: string): string => line.replace(/^(?: +\d+ )+ /, '');
const layout = (lines: readonly string[]): string[] => lines
  .map(line => withoutContinuationPrompt(line).replace(/ +/g, spaces => (line.trim() === '*' ? spaces : ' ')).trimEnd().replace(/^ (?=\S)(?!\*)/, ''))
  .filter(line => line !== '');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('the scripts answered by the real 19.3', () => {
  it.each(['every-pair-of-types', 'interval-and-date-values', 'interval-columns-and-plsql', 'interval-literals'])('%s.sql gets the same lines', async name => {
    const expected = layout(captured(`${name}.txt`).split('\n'));
    expect(layout(await sqlplus(`set pages 100 lines 160\n${captured(`${name}.sql`)}`))).toEqual(expected);
  });
});

describe('a date that is not alone', () => {
  it('WITNESS: a date plus a number, and the days between two dates', async () => {
    const out = await sqlplus("set pages 0\nselect to_char(date '2026-01-30' + 3, 'YYYY-MM-DD') from dual;\nselect date '2026-03-01' - date '2026-02-01' from dual;");
    expect(out.map(line => line.trim())).toEqual(['2026-02-02', '28']);
  });

  it('counts a VARCHAR2 column that holds digits as days', async () => {
    const out = await sqlplus("set pages 0\ncreate table hr.due(d date, days varchar2(4));\ninsert into hr.due values (date '2026-01-30', '3');\nselect to_char(d + days, 'YYYY-MM-DD') from hr.due;");
    expect(out[out.length - 1]).toBe('2026-02-02');
  });
});

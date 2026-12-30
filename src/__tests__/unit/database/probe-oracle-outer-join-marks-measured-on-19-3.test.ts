/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-outer-join-marks holds what was typed at SQL*Plus and what the real server answered.
 * The old outer join operator (+) between three tables or more, unqualified and on inline views; its refusals (ORA-01468, 01416, 01719, 01705, 01799, 30563);
 * the columns shared by USING and NATURAL JOIN: their place in SELECT *, the unknown ones (ORA-00904), the qualified ones (ORA-25154, ORA-25155);
 * the ROWID of the changed row read by a correlated subquery of UPDATE and DELETE.
 *
 * Discriminated in a worktree at the previous commit: 5 of 6 cases fail before. Passes either way: the WITNESS (one (+) between two tables).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-outer-join-marks');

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

describe('outer join marks and shared columns', () => {
  it.each(['several-tables', 'marked-conditions', 'using-columns', 'qualified-shared-columns', 'correlated-rowid'])('%s.sql gets the lines of the real 19.3', async (name) => {
    expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });

  it('WITNESS: one (+) between two tables keeps the row without a match', async () => {
    const script = 'create table wa as select level id from dual connect by level <= 2;\ncreate table wb as select 1 id from dual;\nselect wa.id, wb.id b from wa, wb where wa.id = wb.id(+) order by 1;';
    expect(comparable(await sqlplus(script)).slice(-2)).toEqual(['1 1', '2']);
  });
});

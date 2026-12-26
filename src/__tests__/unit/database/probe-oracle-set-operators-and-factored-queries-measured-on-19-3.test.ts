/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-set-operators holds what was typed at SQL*Plus and what the real server answered.
 * UNION, UNION ALL, INTERSECT and MINUS have one precedence and apply from left to right; parentheses regroup them, on either side, wherever a query is written;
 * a name defined by WITH is seen by every query nested below it; the refusals of the WITH clause (ORA-32031, 32034, 32038 to 32042);
 * SEARCH and CYCLE add a column to the declared list; the last branch decides whether a VARCHAR2 column counts bytes or characters.
 *
 * Discriminated in a worktree at the previous commit: 5 of 6 cases fail before. Passes either way: the WITNESS (one UNION between two queries).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-set-operators');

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

describe('set operators and factored queries', () => {
  it.each(['left-to-right-and-parentheses', 'where-queries-nest', 'factored-queries', 'refused-factoring', 'recursive-order-and-column-units'])('%s.sql gets the lines of the real 19.3', async (name) => {
    expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });

  it('WITNESS: one UNION between two queries keeps each row once', async () => {
    expect(comparable(await sqlplus('select 1 n from dual union select 1 from dual union select 2 from dual;')).slice(-2)).toEqual(['1', '2']);
  });
});

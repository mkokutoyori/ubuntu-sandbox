/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-comma-join-views holds what was typed at SQL*Plus and what the real server answered.
 * INSERT, UPDATE and DELETE through a join view, whatever the way the join is written (comma, (+), ON, USING, NATURAL) and whatever is joined (table, view, inline view,
 * the same table twice); which table keeps its keys, through several tables; WITH CHECK OPTION; USER_UPDATABLE_COLUMNS; ORA-01732, 01733, 01752, 01776, 01779, 01402.
 *
 * Discriminated in a worktree at the previous commit: 4 of 5 cases fail before. Passes either way: the WITNESS (a view over one table).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-comma-join-views');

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

describe('DML through join views', () => {
  it.each(['dml-and-dictionary', 'preserved-keys', 'check-option-and-delete-target', 'views-over-join-views'])('%s.sql gets the lines of the real 19.3', async (name) => {
    expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });

  it('WITNESS: a view over one table is updated', async () => {
    const script = 'create table wa as select level id from dual connect by level <= 2;\ncreate view wv as select id from wa where id > 1;\nupdate wv set id = 9;\nselect max(id) m from wa;';
    expect(comparable(await sqlplus(script)).slice(-3)).toEqual(['1 row updated.', 'M', '9']);
  });
});

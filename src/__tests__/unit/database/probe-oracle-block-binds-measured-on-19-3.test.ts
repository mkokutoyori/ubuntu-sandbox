/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-block-binds holds three scripts typed at SQL*Plus with bind variables inside PL/SQL blocks, and
 * what the real server answered: columns of the compilation errors (a bind shorter than ":B1 " widens the static statement), values read and written, dynamic
 * blocks, CALL, the cursor text of V$SQL.
 *
 * Discriminated in a worktree at HEAD: 4 of the 5 cases fall before the change. The one that passes either way is the WITNESS, a block without a bind.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-block-binds');

let server: LinuxServer;

async function sqlplus(script: string): Promise<string[]> {
  return String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`)).split('\n');
}

const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines.map(line => line.replace(/^(?: +\d+ )+ (?=\S)/, '').trimEnd()).filter(line => line !== '');

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('the scripts answered by the real 19.3', () => {
  it.each(['compilation', 'values', 'dynamic'])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(`set pages 100 lines 160\n${captured(`${name}.sql`)}`))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });

  it('keeps the statement as it was typed in V$SQL', async () => {
    const lines = await sqlplus("set pages 0 feedback off\nvariable who varchar2(30)\nbegin :who := 'x'; end;\n/\nselect sql_text from v$sql where sql_text like 'begin :who%';");
    expect(lines.map(line => line.trim())).toContain("begin :who := 'x'; end;");
  });

  it('WITNESS: a block without a bind variable is located on both sides', async () => {
    expect((await sqlplus('begin zorg; end;\n/')).join('\n')).toContain('ORA-06550: line 1, column 7:\nPLS-00201');
  });
});

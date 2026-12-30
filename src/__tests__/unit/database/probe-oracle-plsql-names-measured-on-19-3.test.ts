/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-plsql-names holds scripts typed at SQL*Plus and what the real server answered: names and
 * types of the declarations ("Item ignored", "Declaration ignored"), exception names, assignment targets and OUT arguments, calls to supplied packages,
 * package specifications and bodies, recompilation of an invalid body at its first use, CREATE without OR REPLACE on a taken name, functions called as statements, members of packages known by their names only.
 *
 * Discriminated in a worktree at HEAD: 9 of the 10 cases fall before the change. The one that passes either way is the WITNESS, a valid package that runs.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-plsql-names');

let server: LinuxServer;

async function sqlplus(script: string): Promise<string[]> {
  return String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`)).split('\n');
}

const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines
  .map(line => line.replace(/^(?: +\d+ )+ (?=\S)/, '').replace(/\s+/g, ' ').trim())
  .filter(line => line !== '' && !/^[\d ]+$/.test(line) && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('the scripts answered by the real 19.3', () => {
  it.each(['declarations', 'packages', 'recompilation', 'taken-names', 'calls', 'branches', 'targets', 'functions-as-statements', 'members'])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(`set pages 100 lines 160\n${captured(`${name}.sql`)}`))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });

  it('WITNESS: a valid package and its valid body run', async () => {
    const lines = await sqlplus("set serveroutput on\ncreate package zw is procedure p; end;\n/\ncreate package body zw is procedure p is begin dbms_output.put_line('ran'); end; end;\n/\nexec zw.p");
    expect(lines.map(line => line.trim())).toContain('ran');
  });
});

/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-names-in-queries holds what was typed at SQL*Plus and what the real server answered: a sequence where a table is wanted (ORA-02201), named notation
 * from SQL (PLS-312 when a positional argument follows, packages included, refused for the SQL functions), a constraint name before NULL, analytic functions where none may stand (ORA-30483, ORA-30484, ORA-00905 for NTH_VALUE),
 * an analytic function in ORDER BY, WITH CHECK OPTION and WITH READ ONLY inside an inline view, and INSERT ... SELECT through a view WITH CHECK OPTION.
 *
 * Discriminated by stashing the engine changes: 3 of 4 cases fail before. The one that passes either way is the WITNESS (a window function in the select list of a query still answers).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-names-in-queries');

let server: LinuxServer;

const sqlplus = async (script: string): Promise<string[]> =>
  String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines.map(line => line.replace(/\s+/g, ' ').trim()).filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('the statements answered by the real 19.3', () => {
  it.each(['names-in-queries', 'windows-and-inline-options'])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

describe('the same refusal from PL/SQL', () => {
  it('EXECUTE IMMEDIATE on a sequence read as a table raises ORA-02201', async () => {
    const lines = await sqlplus(['set serverout on', 'create sequence system.sq_probe;', 'begin', "  execute immediate 'delete from system.sq_probe';", 'exception', '  when others then dbms_output.put_line(sqlerrm);', 'end;', '/'].join('\n'));
    expect(comparable(lines).filter(line => line.startsWith('ORA-'))).toEqual(['ORA-02201: sequence not allowed here']);
  });
});

describe('what was already accepted', () => {
  it('WITNESS: a window function of the select list answers', async () => {
    const lines = await sqlplus("select 'w ' || row_number() over (order by dummy) from dual;");
    expect(comparable(lines).filter(line => /^w \d/.test(line))).toEqual(['w 1']);
  });
});

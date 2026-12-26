/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-indexed-expressions holds what was typed at SQL*Plus and what the real server answered: the text the dictionary keeps of an indexed expression or of a
 * virtual column (CASE, IN, BETWEEN, NOT, implicit TO_CHAR, precedence), the expressions CREATE INDEX refuses and where the caret stands, a UNIQUE index on an expression that refuses the second row
 * (INSERT, UPDATE, MERGE), and what RENAME COLUMN rewrites.
 *
 * Discriminated by stashing the engine changes: 8 of 9 cases fail before. The one that passes either way is the WITNESS (a UNIQUE index on a plain column already refused the second row).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-indexed-expressions');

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
  it.each(['catalogued-texts', 'computed-keys', 'refused-expressions', 'every-form', 'virtual-columns-and-unique-keys', 'renamed-columns', 'dropped-after-renaming'])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

const codesOf = (lines: readonly string[]): string[] => lines.filter(line => /^(?:ORA-\d+|1 row)/.test(line)).map(line => line.slice(0, 9));

describe('a UNIQUE index', () => {
  it('on upper(t) refuses the same name in another case', async () => {
    const lines = await sqlplus(['create table system.ux (t varchar2(9));', 'create unique index system.ux1 on system.ux (upper(t));', "insert into system.ux values ('Ana');", "insert into system.ux values ('ANA');"].join('\n'));
    expect(codesOf(lines)).toEqual(['1 row cre', 'ORA-00001']);
  });

  it('WITNESS: on a plain column refuses the same value', async () => {
    const lines = await sqlplus(['create table system.uy (t varchar2(9));', 'create unique index system.uy1 on system.uy (t);', "insert into system.uy values ('Ana');", "insert into system.uy values ('Ana');"].join('\n'));
    expect(codesOf(lines)).toEqual(['1 row cre', 'ORA-00001']);
  });
});

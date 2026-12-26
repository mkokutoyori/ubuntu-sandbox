/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-errors-while-fetching holds what was typed at SQL*Plus and what the real server answered: a query whose second row or a later one fails shows the
 * rows already received, by groups of ARRAYSIZE, then ERROR: and the message without echo nor caret, then the row count; a sort, a group, a DISTINCT or a window fails before its first row and keeps the echo;
 * ROWNUM and FETCH FIRST stop before the row that would fail.
 *
 * Discriminated in a worktree at HEAD: 2 of 3 cases fail before. The one that passes either way is the WITNESS (an error on the first row, and in a sorted query).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-errors-while-fetching');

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
  it.each(['rows-before-the-error'])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(`set pages 100 lines 160\n${captured(`${name}.sql`)}`))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

describe('the same answer over Oracle Net', () => {
  it('the rows received before the error cross the network with it', async () => {
    const script = "set feedback off arraysize 1\nselect 1/(level - 4) x from dual connect by level < 9;\nexit";
    const lines = String(await server.executeCommand(`su - oracle -c "sqlplus -s system/oracle@localhost:1521/ORCL" <<'EOF'\n${script}\nEOF`)).split('\n');
    expect(comparable(lines)).toEqual(['X', '-.33333333', '-.5', '-1', 'ERROR:', 'ORA-01476: divisor is equal to zero']);
  });
});

describe('what stays accepted', () => {
  it('WITNESS: an error on the first row or under a sort keeps the echo and the caret', async () => {
    const lines = await sqlplus('select 1/(level - 1) x from dual connect by level < 9;\nselect 1/(level - 4) x from dual connect by level < 9 order by 1;');
    expect(comparable(lines).filter(line => line === 'ERROR at line 1:')).toHaveLength(2);
    expect(comparable(lines)).not.toContain('ERROR:');
  });
});

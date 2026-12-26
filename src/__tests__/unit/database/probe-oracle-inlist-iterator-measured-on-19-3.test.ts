/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-inlist-iterator holds what was typed at SQL*Plus and what the real server answered.
 * A list of values on an indexed column (IN, or equalities joined by OR) is read by an INLIST ITERATOR above the index scan. The plan hash value is left out: Oracle does not
 * publish how it is computed.
 *
 * Discriminated in a worktree at the previous commit: 1 of 2 cases fails before. Passes either way: the WITNESS (a single value needs no iterator).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-inlist-iterator');

let server: LinuxServer;

const sqlplus = async (script: string): Promise<string[]> =>
  String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\nset pages 100 lines 160\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines
  .map(line => line.replace(/\s+/g, ' ').trim())
  .filter(line => line !== '' && !/^-[- ]*$/.test(line) && !line.startsWith('Plan hash value'));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('a list of values on an indexed column', () => {
  it('gets the plans of the real 19.3', async () => {
    expect(comparable(await sqlplus(captured('plans.sql')))).toEqual(comparable(captured('plans.txt').split('\n')));
  }, 120_000);

  it('WITNESS: a single value is read without an iterator', async () => {
    const plan = (await sqlplus("create table zi (a number primary key, b varchar2(9));\nset autotrace traceonly explain\nselect * from zi where a in (3);")).join('\n');
    expect(plan).toContain('INDEX UNIQUE SCAN');
    expect(plan).not.toContain('INLIST');
  });
});

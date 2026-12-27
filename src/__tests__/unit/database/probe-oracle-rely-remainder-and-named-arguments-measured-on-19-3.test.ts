/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-rely-remainder-and-named-arguments holds what was typed at SQL*Plus and what the real server answered: where RELY may stand next to
 * ENABLE, DISABLE and VALIDATE, ALTER TABLE ... MODIFY CONSTRAINT ... RELY, a foreign key RELY whose parent key is NORELY (ORA-25158), REMAINDER (ties to the even quotient, divisor zero), exact MOD
 * of decimals, and the built-in functions called with named arguments.
 *
 * Discriminated in a worktree at the previous commit: 6 of 7 cases fail before. The one that passes either way is the WITNESS (MOD of whole numbers).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-rely-remainder-and-named-arguments');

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
  it.each(['constraint-states', 'named-arguments', 'rely-of-existing-constraints', 'rely-of-foreign-keys', 'remainders', 'zero-divisors'])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

describe('the other numeric calls', () => {
  it('WITNESS: MOD of whole numbers keeps the sign of the first one', async () => {
    const lines = await sqlplus('select mod(-5, 3) a, mod(5, -3) b, mod(5, 0) c from dual;');
    expect(comparable(lines)).toEqual(['A B C', '-2 2 5']);
  });
});

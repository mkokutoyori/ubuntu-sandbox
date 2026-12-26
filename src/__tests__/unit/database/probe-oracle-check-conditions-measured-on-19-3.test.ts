/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-check-conditions holds what was typed at SQL*Plus and what the real server answered.
 * A CHECK condition must give the same answer whoever reads it and whenever: SYSDATE, USER, UID, USERENV, the time zones, ROWID, a text compared with a DATE and a TO_DATE whose format does not fix the
 * year and the month are refused (ORA-02436), a TIMESTAMP WITH TIME ZONE compared with a text is ORA-30075, ROWNUM, LEVEL and PRIOR are ORA-00976, a package function or a sequence is ORA-00904.
 *
 * Discriminated in a worktree at the previous commit: 3 of 4 cases fail before. Passes either way: the WITNESS (a condition on a DATE literal is accepted and enforced).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-check-conditions');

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

describe('What a CHECK condition may read', () => {
  it.each(['dates-in-a-condition', 'varying-values-and-formats'])('%s.sql gets the lines of the real 19.3', async (name) => {
    expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });

  it('a refused condition leaves no constraint behind, and French says it in French', async () => {
    const lines = comparable(await sqlplus([
      'set pages 0', 'create table zk (d date);', 'alter session set nls_language=french;', 'alter table zk add constraint k1 check (d > sysdate);',
      "select count(*) from user_constraints where table_name = 'ZK';",
    ].join('\n')));
    expect(lines.slice(-2)).toEqual(['ORA-02436: variable de date ou systeme mal indiquee dans contrainte de verification', '0']);
  });

  it('WITNESS: a condition on a DATE literal is accepted and enforced', async () => {
    const lines = comparable(await sqlplus("set pages 0\ncreate table zk (d date constraint zkc check (d > date '2020-01-01'));\ninsert into zk values (date '2019-01-01');"));
    expect(lines[0]).toBe('Table created.');
    expect(lines.at(-1)).toBe('ORA-02290: check constraint (SYS.ZKC) violated');
  });
});

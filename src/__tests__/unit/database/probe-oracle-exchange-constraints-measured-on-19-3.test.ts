/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-exchange-constraints holds what was typed at SQL*Plus and what the real server answered: ALTER TABLE EXCHANGE compares the enabled CHECK
 * conditions (ORA-14118), the unique keys when the table has one (ORA-14130), the keys DISABLE VALIDATE (ORA-25132) and refuses rows that come from the side without NOT NULL (ORA-14097); EXCHANGE SUBPARTITION and
 * the exchange of a composite partition with a partitioned table are real, down to the state of each index subpartition; a constraint DISABLE VALIDATE forbids every change (ORA-25128); USING INDEX LOCAL makes a local index.
 * Left out: rows exchanged WITHOUT VALIDATION that do not belong to the partition (TODO.md).
 *
 * Discriminated by stashing the engine changes: 8 of 9 cases fail before. The one that passes either way is the WITNESS (rows exchanged between a partition and a table without constraints).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-exchange-constraints');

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
  it.each([
    'constraints-of-both-tables', 'keys-and-checks', 'not-null-and-rows', 'subpartition-indexes', 'composite-partitions', 'subpartitions', 'disabled-and-validated', 'local-constraint-index',
  ])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(`set pages 100 lines 160\n${captured(`${name}.sql`)}`))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

describe('what was already accepted', () => {
  it('WITNESS: a partition and a table without constraints exchange their rows', async () => {
    const lines = await sqlplus([
      'create table system.wp (id number) partition by range (id) (partition p1 values less than (10));', 'create table system.wx (id number);',
      'insert into system.wp values (1);', 'insert into system.wx values (2);', 'alter table system.wp exchange partition p1 with table system.wx;',
      "select 'p ' || id from system.wp;", "select 'x ' || id from system.wx;",
    ].join('\n'));
    expect(comparable(lines).filter(line => /^[px] \d/.test(line))).toEqual(['p 2', 'x 1']);
  });
});

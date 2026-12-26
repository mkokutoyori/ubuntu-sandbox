/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-partition-maintenance-and-indexes holds scripts typed at SQL*Plus and what the real server answered: the state of each
 * partition of a local index and of a global index after SPLIT, MERGE, DROP, TRUNCATE, MOVE and EXCHANGE, with rows or without, with UPDATE INDEXES and UPDATE GLOBAL INDEXES,
 * EXCHANGE INCLUDING INDEXES (ORA-14098), the refusals of MERGE and SPLIT (ORA-14273, 14275, 14313, 14314, 14315, 14320) and the order of the values of a list partition.
 *
 * Discriminated in a worktree at HEAD: 4 of 5 cases fail before. The one that passes either way is the WITNESS (a row read through its partition).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-partition-maintenance-and-indexes');

let server: LinuxServer;

const sqlplus = async (script: string): Promise<string[]> =>
  String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines.map(line => line.replace(/\s+/g, ' ').trim()).filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('partition maintenance answered by the real 19.3', () => {
  it.each(['index-states', 'refusals-and-exchange', 'update-indexes', 'list-partitions'])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(`set pages 100 lines 160\n${captured(`${name}.sql`)}`))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });

  it('WITNESS: a row is read back from its partition, before and after a split', async () => {
    const lines = await sqlplus([
      'set feedback off heading off', 'create table zt (a number) partition by range(a) (partition p1 values less than (10));', 'insert into zt values (7);',
      'select a from zt partition (p1);', 'alter table zt split partition p1 at (5) into (partition p1, partition p2);', 'select a from zt partition (p2);',
    ].join('\n'));
    expect(comparable(lines)).toEqual(['7', '7']);
  });
});

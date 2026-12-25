/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-trailing-words-and-indexes holds scripts typed at SQL*Plus and what the real server answered: a word too many
 * after a complete statement (tables, partitions, indexes, users, profiles, grants, ALTER SESSION/DATABASE/SYSTEM, ANALYZE, stored code), the options of ALTER TABLE MOVE in any order,
 * ALTER INDEX REBUILD TABLESPACE, the state of each partition of a local index, CREATE INDEX and CREATE TRIGGER on a synonym, package functions qualified by their schema.
 * Data file 7 of the real server is file 4 here.
 *
 * Discriminated in a worktree at HEAD: 6 of 8 cases fail before. The two that pass either way are the caret of MOVE COMPRESS (non-regression) and the WITNESS (an ordinary table and its index).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-trailing-words-and-indexes');
const ARCHIVELOG = 'shutdown immediate\nstartup mount\nalter database archivelog;\nalter database open;';
const REAL_DATA = '/opt/oracle/oradata';
const SIMULATED_DATA = '/u01/app/oracle/oradata';

let server: LinuxServer;

const sqlplus = async (script: string): Promise<string[]> =>
  String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8').replaceAll(REAL_DATA, SIMULATED_DATA).replaceAll('datafile 7', 'datafile 4');
const comparable = (lines: readonly string[]): string[] => lines.map(line => line.replace(/\s+/g, ' ').trim()).filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(async () => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
  await sqlplus(ARCHIVELOG);
});

describe('the scripts answered by the real 19.3', () => {
  it.each(['objects', 'table-and-index-options', 'index-partitions', 'administration', 'refusals'])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(`set pages 100 lines 160\n${captured(`${name}.sql`)}`))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

describe('the options a complete statement does take', () => {
  it('keeps the caret under the word that is too many', async () => {
    const lines = await sqlplus('create table zt (a number);\nalter table zt move compress x;');
    const at = lines.indexOf('alter table zt move compress x');
    expect(lines[at + 1]).toBe(`${' '.repeat('alter table zt move compress '.length)}*`);
    expect(lines).toContain('ORA-14133: ALTER TABLE MOVE cannot be combined with other operations');
  });

  it('follows a renamed table partition without renaming its index partition', async () => {
    const lines = await sqlplus([
      'set feedback off heading off', 'create table zt (a number) partition by range(a) (partition p1 values less than (10));', 'create index zi on zt(a) local;',
      'insert into zt values (1);', 'alter index zi unusable;', 'alter table zt rename partition p1 to p9;', "select partition_name||'='||status from dba_ind_partitions where index_name='ZI';",
    ].join('\n'));
    expect(lines.map(line => line.trim())).toContain('P1=UNUSABLE');
  });

  it('WITNESS: an ordinary table and its index are created, read and dropped', async () => {
    const lines = await sqlplus('create table zt (a number);\ncreate index zi on zt(a);\ninsert into zt values (7);\nselect a from zt;\ndrop table zt purge;');
    expect(comparable(lines)).toEqual(['Table created.', 'Index created.', '1 row created.', 'A', '7', 'Table dropped.']);
  });
});

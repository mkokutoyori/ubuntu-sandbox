/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-segment-space holds what was typed at SQL*Plus and what the real server answered: ALTER TABLE | INDEX ALLOCATE EXTENT (SIZE, DATAFILE) adds extents
 * by the rounding of the server, DEALLOCATE UNUSED [KEEP n] cuts them back, TRUNCATE REUSE STORAGE keeps them, the file that holds one is not dropped (ORA-03262); CREATE TABLESPACE ... UNIFORM without EXTENT MANAGEMENT LOCAL.
 * Left out: the exact high-water mark of 200 rows of 900 bytes (33 to 40 blocks on the server, 28 here), read as a range.
 *
 * Discriminated by stashing the engine changes: 5 of 6 cases fail before. The one that passes either way is the WITNESS (a table with one row holds one extent of 8 blocks).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-segment-space');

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
  it.each(['what-the-server-says', 'tables-and-indexes', 'sizes-asked-for', 'a-file-that-holds-an-extent', 'uniform-tablespaces'])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(`set pages 100 lines 160\n${captured(`${name}.sql`)}`))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

describe('what was already accepted', () => {
  it('WITNESS: a table grows by one extent of 8 blocks when its rows ask for it', async () => {
    const lines = await sqlplus([
      'create table system.wt (t varchar2(1000)) tablespace users;', "insert into system.wt values ('x');",
      "select 'w ' || extents || ' ' || blocks from dba_segments where segment_name = 'WT';",
    ].join('\n'));
    expect(comparable(lines).filter(line => /^w \d/.test(line))).toEqual(['w 1 8']);
  });
});

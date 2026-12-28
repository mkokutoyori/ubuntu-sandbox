/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-space-advisor holds what was typed at SQL*Plus and what the real server answered.
 * DBMS_SPACE (SPACE_USAGE, UNUSED_SPACE, FREE_BLOCKS, CREATE_TABLE_COST, CREATE_INDEX_COST), the Segment Advisor of DBMS_ADVISOR with its views, the refusals and the
 * ORA-06512 frames of both packages, the ADVISOR privilege, and TRUNCATE TABLE … DROP ALL STORAGE.
 * rows-per-block fills tables of 10 to 95 bytes a row and reads how many rows the fullest block holds.
 * rows-of-mixed-length reads how many rows each block holds when their lengths differ, after a DELETE and after a TRUNCATE; it alone falls with the packing removed (12 of 13 pass).
 * manual-segments was typed as SYS, whose tables live in SYSTEM, a tablespace whose segments are managed by free lists.
 *
 * Discriminated in a worktree at the previous commit: 10 of 11 cases fail before. Passes either way: the WITNESS (TRUNCATE TABLE empties the table).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-space-advisor');
const SCRIPTS = [
  'blocks-of-a-table', 'space-refusals', 'space-costs', 'segment-advisor', 'advisor-refusals', 'tablespace-advice', 'truncate-storage', 'choosing-an-overload',
  'manual-segments', 'rows-per-block', 'rows-of-mixed-length',
];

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

describe('space of a segment and its advisor', () => {
  it.each(SCRIPTS)('%s.sql gets the lines of the real 19.3', async (name) => {
    expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  }, 120_000);

  it('keeps the size of an index whose rows are all deleted', async () => {
    const size = "select bytes from dba_segments where segment_name = 'ZTI';";
    const lines = comparable(await sqlplus([
      "create table zt as select level id, rpad('x',500,'x') t from dual connect by level <= 5000;", 'create index zti on zt(t,id);', size, 'delete from zt;', 'commit;', size,
    ].join('\n')));
    const [before, after] = lines.filter(line => /^\d+$/.test(line));
    expect(Number(before)).toBeGreaterThan(1_000_000);
    expect(after).toBe(before);
  });

  it('WITNESS: TRUNCATE TABLE empties the table', async () => {
    expect(comparable(await sqlplus('create table zt (a number);\ninsert into zt values (7);\ntruncate table zt;\nselect count(*) from zt;')).slice(-1)).toEqual(['0']);
  });
});

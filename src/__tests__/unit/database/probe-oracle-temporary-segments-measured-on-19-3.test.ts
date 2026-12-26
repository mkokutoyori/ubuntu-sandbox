/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-temporary-segments holds what was typed at SQL*Plus and what the real server answered.
 * V$SORT_USAGE lists the segments the global temporary tables of a session occupy (DATA, one INDEX per index, LOB_DATA and its index), from the first row to TRUNCATE,
 * to the end of the transaction or of the session. V$SORT_SEGMENT, V$TEMP_EXTENT_POOL, V$TEMP_SPACE_HEADER, V$TEMP_EXTENT_MAP and DBA_TEMP_FREE_SPACE count the same extents;
 * an extent released stays cached until the instance restarts.
 *
 * Discriminated in a worktree at the previous commit: 3 of 4 cases fail before. Passes either way: the WITNESS (the rows of the temporary table).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-temporary-segments');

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

describe('temporary segments', () => {
  it.each(['segments-of-a-session', 'pool-of-extents'])('%s.sql gets the lines of the real 19.3', async (name) => {
    expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });

  it('forgets its cached extents when the instance restarts', async () => {
    const lines = comparable(await sqlplus([
      'create global temporary table zt (a number) on commit preserve rows;', 'insert into zt values (1);', 'select total_extents from v$sort_segment;',
      'shutdown immediate', 'startup', 'select total_extents from v$sort_segment;',
    ].join('\n')));
    expect(lines).toContain('1');
    expect(lines[lines.length - 1]).toBe('no rows selected');
  });

  it('WITNESS: the rows of the temporary table are there', async () => {
    expect(comparable(await sqlplus('create global temporary table zt (a number) on commit preserve rows;\ninsert into zt values (7);\nselect a from zt;')).slice(-1)).toEqual(['7']);
  });
});

/**
 * Measured on a real 19.3 (container ora19): fixtures/oracle-19-3-recycled-tables is a table dropped with its indexes, trigger, constraints and dependents, read in the recycle bin, then restored.
 * What fell before the fix: USER_CONSTRAINTS gave no index for the primary key of a dropped table, USER_CONS_COLUMNS kept its foreign key under a null name, and a generated constraint name had six
 * digits (SYS_C010041) where 19.3 writes SYS_C00 and the number.
 *
 * Discriminated in a worktree at the previous commit: 2 of 3 cases fail before; the WITNESS (a named constraint on a table that is not dropped) passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-recycled-tables');

let server: LinuxServer;

const sqlplus = async (script: string): Promise<string[]> =>
  String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines.map(line => line.replace(/\s+/g, ' ').trim()).filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('a table dropped then restored', () => {
  it('dropped-and-restored.sql gets the lines of the real 19.3', async () => {
    expect(comparable(await sqlplus(captured('dropped-and-restored.sql')))).toEqual(comparable(captured('dropped-and-restored.txt').split('\n')));
  });

  it('a generated constraint name is SYS_C00 and a number without padding', async () => {
    const lines = comparable(await sqlplus(`set heading off feedback off
create table system.zgenerated (a number primary key);
select constraint_name from dba_constraints where table_name = 'ZGENERATED';`));
    expect(lines).toEqual([expect.stringMatching(/^SYS_C00[1-9]\d+$/)]);
    expect(lines[0].length).toBe(12);
  });

  it('WITNESS: a named constraint keeps its name and its index', async () => {
    const lines = comparable(await sqlplus(`set heading off feedback off
create table system.znamed (a number constraint znamed_pk primary key);
select constraint_name || ' ' || index_name from dba_constraints where table_name = 'ZNAMED';`));
    expect(lines).toEqual(['ZNAMED_PK ZNAMED_PK']);
  });
});

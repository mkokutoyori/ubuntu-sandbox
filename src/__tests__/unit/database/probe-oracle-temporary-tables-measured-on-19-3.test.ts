/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-temporary-tables holds what was typed at SQL*Plus and what the real server answered.
 * two-sessions-and-objects opens a second sqlplus with HOST while the first one holds rows: each session sees its own rows, ORA-14452 and ORA-14450 count the other sessions;
 * rows-and-refused-clauses, private-tables, end-of-transaction: PRIVATE TEMPORARY tables, their clauses, their end at COMMIT, ROLLBACK, ROLLBACK TO and DDL;
 * reserved-prefix-and-use: ORA-32463, what may and may not be done with a temporary table in use; no-column: an empty column list is ORA-00904.
 * data-pump-keeps-the-kind-of-table: expdp then impdp keep a temporary, index-organized, compressed or read only table what it was (the sizes in KB are cut from both sides).
 * The name generated for the key of ORA-00001 is given in the script, the internal name of a private table in ORA-12899 is not compared.
 *
 * Discriminated with `git stash` on src/database: 9 of 10 cases fail before. The one that passes either way is the WITNESS (ON COMMIT DELETE ROWS empties the table).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-temporary-tables');
const TWO_TABLES = `create global temporary table g (id number) on commit preserve rows;
create global temporary table h (id number) on commit delete rows;`;

let server: LinuxServer;

const sqlplusOn = async (machine: LinuxServer, script: string): Promise<string[]> =>
  String(await machine.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\nset pages 100 lines 160\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] =>
  lines.map(line => line.replace(/\s+/g, ' ').trim()).filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('Temporary tables', () => {
  it.each(['private-tables', 'rows-and-refused-clauses', 'two-sessions-and-objects', 'reserved-prefix-and-use', 'end-of-transaction', 'no-column', 'data-pump-keeps-the-kind-of-table'])(
    '%s.sql gets the lines of the real 19.3', async (name) => {
      expect(comparable(await sqlplusOn(server, captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
    });

  it('the rows of a temporary table end with the session and leave the table free to be dropped', async () => {
    await sqlplusOn(server, `${TWO_TABLES}\ninsert into g values (1);\ncommit;`);
    expect(comparable(await sqlplusOn(server, 'set heading off feedback off\nselect count(*) from g;\ndrop table g;'))).toEqual(['0']);
  });

  it('an exported topology keeps the definition of a global temporary table, not its rows', async () => {
    await sqlplusOn(server, `${TWO_TABLES}\ninsert into g values (1);`);
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), [])));
    const restored = [...(await importTopology(saved)).deviceInstances.values()][0] as LinuxServer;
    const reading = "set heading off feedback off\nselect count(*) from g;\nselect duration from dba_tables where table_name = 'G';";
    expect(comparable(await sqlplusOn(restored, reading))).toEqual(['0', 'SYS$SESSION']);
  });

  it('WITNESS: ON COMMIT DELETE ROWS empties the table at the end of the transaction', async () => {
    const lines = await sqlplusOn(server, `${TWO_TABLES}\nset heading off feedback off\ninsert into h values (1);\nselect count(*) from h;\ncommit;\nselect count(*) from h;`);
    expect(comparable(lines).slice(-2)).toEqual(['1', '0']);
  });
});

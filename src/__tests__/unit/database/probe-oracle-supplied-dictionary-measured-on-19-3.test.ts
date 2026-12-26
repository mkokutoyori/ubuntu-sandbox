/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-supplied-dictionary holds what was typed at SQL*Plus and what the real server answered: the columns of the dictionary views in
 * DBA_TAB_COLUMNS and DBA_TAB_COLS, the V_$ and GV_$ views behind the public synonyms V$ and GV$ (names, texts, owners, who sees them), private synonyms on a dictionary view, the views built on
 * another schema's objects without the help of roles, and every statement 19.3 refuses on V$ / X$ (ORA-02030, ORA-01702, ORA-01031, ORA-00999, ORA-25001).
 *
 * TAB, CAT and the CATALOG views (catalog-listing) and DESC of the views whose columns were missing came in a second change: catalog-listing falls at the commit before it, described-timestamps passes
 * there (non-regression of DESC on timestamps and intervals). own-objects-named-like-views (a table CAT, a synonym SYN, a view TABS win over the public synonyms) came in a third one and falls before it.
 *
 * Discriminated in a worktree at the previous commit: 9 of 10 cases fail before. The one that passes either way is the WITNESS (an ordinary table).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-supplied-dictionary');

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
  it.each(readdirSync(CAPTURES).filter(file => file.endsWith('.sql')).map(file => file.slice(0, -4)))('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

describe('one dictionary', () => {
  it('describes a view with the columns DBA_TAB_COLUMNS lists for it', async () => {
    const listed = comparable(await sqlplus(`set heading off feedback off pages 0
select column_name from dba_tab_columns where owner = 'SYS' and table_name = 'V_$DATAFILE' order by column_id;`));
    const described = comparable(await sqlplus('desc v_$datafile')).filter(line => !line.startsWith('Name ')).map(line => line.split(' ')[0]);
    expect(listed.length).toBeGreaterThan(10);
    expect(described).toEqual(listed);
  });

  it('WITNESS: the columns of an ordinary table are listed once', async () => {
    const lines = comparable(await sqlplus(`create table system.zplain (a number, b varchar2(5));
set heading off feedback off
select column_name || ' ' || column_id from dba_tab_columns where table_name = 'ZPLAIN' order by column_id;`));
    expect(lines).toEqual(['Table created.', 'A 1', 'B 2']);
  });
});

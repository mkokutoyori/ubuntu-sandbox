/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-mview-logs holds what was typed at SQL*Plus and what the real server answered.
 * A materialized view log is the table MLOG$_T (with I_MLOG$_T, and RUPD$_T when the primary key is recorded): the DML of the master writes its rows, DML_TYPE, OLD_NEW and the change vector,
 * and a fast refresh of a keyed view applies those rows only (a row deleted from the log is a change the view never gets). Masked: the numbers of SYS_C names and the current year.
 *
 * Discriminated in a worktree at the previous commit: 11 of 12 cases fail before. Passes either way: the WITNESS (a complete refresh without any log).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-mview-logs');

let server: LinuxServer;

const sqlplus = async (script: string): Promise<string[]> =>
  String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\nset pages 100 lines 160\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines
  .map(line => line.replace(/\s+/g, ' ').replace(/\bSYS_C\d+/g, 'SYS_Cn').replace(/\b20\d\d\b/g, 'YEAR').trim())
  .filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

const SCHEMA = [
  'set feedback off', 'create user zml identified by "Zml#2026x" quota unlimited on users;', 'grant create session, create table, create materialized view to zml;',
  'connect zml/"Zml#2026x"', 'set feedback off heading off', 'create table t (id number primary key, a number);',
].join('\n');

describe('Materialized view logs', () => {
  it.each([
    'log-table-and-its-objects', 'logged-rows', 'change-vector-by-recording', 'refresh-reads-the-log', 'subscribed-views', 'fast-refresh-shapes', 'log-options', 'altered-log',
    'purge-and-refresh-methods',
  ])('%s.sql gets the lines of the real 19.3', async (name) => {
    expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });

  it('a deferred purge keeps the rows read by every view until its hour', async () => {
    const lines = await sqlplus([
      SCHEMA, 'create materialized view log on t purge start with sysdate + 1 next sysdate + 2;', 'create materialized view mv refresh fast on demand as select id, a from t;',
      'insert into t values (1, 1);', 'commit;', "exec dbms_mview.refresh('MV', 'F')", 'select count(*) from mlog$_t;',
      'alter materialized view log on t purge start with sysdate - 1 next sysdate + 2;', 'select count(*) from mlog$_t;',
      "select case when purge_start > sysdate + 1 then 'later' end from user_mview_logs;",
    ].join('\n'));
    expect(comparable(lines)).toEqual(['1', '0', 'later']);
  });

  it('the snapshot views name the view that reads the log', async () => {
    const lines = await sqlplus([
      SCHEMA, 'create materialized view log on t;', 'select master, nvl2(snapshot_id, 1, 0) from user_snapshot_logs;', 'create materialized view mv refresh fast on demand as select id, a from t;',
      'select l.master, nvl2(l.current_snapshots, 1, 0) from user_snapshot_logs l join all_base_table_mviews b on b.mview_id = l.snapshot_id;',
    ].join('\n'));
    expect(comparable(lines)).toEqual(['T 0', 'T 1']);
  });

  it('WITNESS: a complete refresh needs no log', async () => {
    const lines = await sqlplus([
      SCHEMA, 'create materialized view mv refresh complete on demand as select id, a from t;', 'insert into t values (1, 5);', 'commit;', "exec dbms_mview.refresh('MV', 'C')", 'select id, a from mv;',
    ].join('\n'));
    expect(comparable(lines)).toEqual(['1 5']);
  });
});

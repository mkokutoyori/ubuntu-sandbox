/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-external-tables holds what was typed at SQL*Plus and what the real server answered.
 * The rows of an external table are read at each query: records, fields, rejects, log, bad and discard files, reject limit, KUP- errors, directory privileges, unload with
 * ORACLE_DATAPUMP. Masked: the time and the process number of a log file, the plan hash value (Oracle does not publish its algorithm).
 * unclosed-string: CREATE, ALTER, DROP and EXPLAIN point at the open quote (ORA-01756), the other statements only print ERROR.
 *
 * Discriminated in a worktree at the previous commit: 12 of 13 cases fail before. Passes either way: the WITNESS (an ordinary table in the same session).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-external-tables');

let server: LinuxServer;

const sqlplus = async (script: string): Promise<string[]> =>
  String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\nset pages 100 lines 160\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines
  .map(line => line.replace(/\s+/g, ' ').replace(/(opened at )\d\d\/\d\d\/\d\d /, '$1D ').replace(/^(Plan hash value: )\d+/, '$1n').replace(/_\d+\.(log|bad|dsc)\b/, '_n.$1').replace(/(opened at )D [\d:]+/, '$1T').trim())
  .filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('External tables', () => {
  it.each([
    'loading-a-csv', 'record-and-field-options', 'access-parameter-syntax', 'data-types-statements-and-views', 'load-conditions-unloading-and-plan', 'data-pump-driver',
    'files-privileges-and-lobs', 'statistics-joins-and-file-changes', 'french-messages', 'unclosed-string',
  ])('%s.sql gets the lines of the real 19.3', async (name) => {
    expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });

  it('Data Pump carries the definition and no row, the imported table reads its file', async () => {
    await server.executeCommand("mkdir -p /tmp/xtdp && printf '1,un\\n2,deux\\n' > /tmp/xtdp/z.csv");
    const lines = comparable(await sqlplus([
      'set define off', "create directory zd as '/tmp/xtdp';", 'create user zcu identified by "Zcu_12345" quota unlimited on users;', 'grant create session, create table to zcu;',
      "create table zcu.x1 (id number, nom varchar2(10)) organization external (type oracle_loader default directory zd access parameters (records delimited by newline nologfile fields terminated by ',') location ('z.csv')) reject limit unlimited;",
      'create table zcu.t1 (id number);', 'insert into zcu.t1 values (1);', 'commit;', 'host expdp \\"/ as sysdba\\" schemas=zcu dumpfile=zcu_xt.dmp nologfile=y 2>&1', 'drop user zcu cascade;',
      'host impdp \\"/ as sysdba\\" schemas=zcu dumpfile=zcu_xt.dmp nologfile=y 2>&1', 'select * from zcu.x1;',
    ].join('\n')));
    expect(lines.filter(line => /^\. \. /.test(line)).map(line => line.replace(/[\d.]+ KB/, 'n KB'))).toEqual(['. . exported "ZCU"."T1" n KB 1 rows', '. . imported "ZCU"."T1" n KB 1 rows']);
    expect(lines.slice(-3)).toEqual(['ID NOM', '1 un', '2 deux']);
  });

  it('LC_ALL=C lists the files in byte order, another locale in dictionary order', async () => {
    await server.executeCommand('mkdir -p /tmp/order && touch /tmp/order/b.csv /tmp/order/A.log /tmp/order/a.csv /tmp/order/B.log');
    expect(String(await server.executeCommand('LC_ALL=C ls -1 /tmp/order')).trim().split('\n')).toEqual(['A.log', 'B.log', 'a.csv', 'b.csv']);
    expect(String(await server.executeCommand('LC_ALL=en_US.UTF-8 ls -1 /tmp/order')).trim().split('\n')).toEqual(['a.csv', 'A.log', 'b.csv', 'B.log']);
  });

  it('WITNESS: an ordinary table loads and answers in the same session', async () => {
    const lines = await sqlplus("create table zw (id number, nom varchar2(10));\ninsert into zw values (1,'un');\nselect * from zw;");
    expect(comparable(lines)).toEqual(['Table created.', '1 row created.', 'ID NOM', '1 un']);
  });
});

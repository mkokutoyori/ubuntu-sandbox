/*
 * Probe — a row of an Oracle table is held once: the redo and the image of its datafile share it, and their text is only written when somebody reads it.
 *
 * Measured on 835d91fff with the lab of chapter 22 of the Oracle book (190 000 rows): 125 MB held once open, 3.7 s to open it, 138 ms for a checkpoint, 0.8 to
 * 1.4 s and 19 to 74 MB for each log switch in ARCHIVELOG mode. After: 78 MB, 2.9 s, 9 ms, 14 to 146 ms and nothing held; the files keep their size to the byte.
 *
 * On 835d91fff seven cases of thirteen fall: the four that weigh what is held, and three of the four on a table of 130 000 rows, whose rows were spread as
 * the arguments of one call (`Maximum call stack size exceeded`). Six pass on both sides: the five of `what was written stays as it was written`, which pin that
 * sharing the rows changes neither a file, nor a copy, nor the redo, nor an archived log, nor a recovery, and the large table found again after a crash.
 */
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { fileTextByteLength } from '@/crypto/encoding';
import { getOracleDatabase } from '@/terminal/commands/database';
import type { OracleDatabase } from '@/database/oracle/OracleDatabase';
import type { StorageRow } from '@/database/engine/storage/BaseStorage';
import { DataPumpEngine } from '@/database/oracle/datapump/DataPumpEngine';
import { parseDatafileImage } from '@/database/oracle/storage/DatafileImage';
import { parseRedoStream, type RedoRecord } from '@/database/oracle/storage/RedoStream';
import { parseBackupPieceImage } from '@/terminal/subshells/rman/core/BackupPieceImage';

setFlagsFromString('--expose-gc');
const collectGarbage = runInNewContext('gc') as () => void;

const ORADATA = '/u01/app/oracle/oradata/ORCL';
const ROWS = 20_000;
const PAD = 400;
const TEXT_BYTES = ROWS * PAD;

let server: LinuxServer;
let db: OracleDatabase;

const sql = async (...lines: string[]): Promise<string> =>
  String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'FIN'\nset pages 0 lines 900 feedback off trimspool on\nalter session set current_schema = hr;\n${lines.join('\n')}\nexit\nFIN`)).trim();

const heldAfter = async (act: () => unknown): Promise<number> => {
  const settled = async (): Promise<number> => {
    for (let round = 0; round < 2; round++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      collectGarbage();
    }
    return process.memoryUsage().heapUsed;
  };
  const before = await settled();
  await act();
  return await settled() - before;
};

const contentOf = (path: string): string => server.readFileForEditor(path) ?? '';
const rowsOf = (table: string): StorageRow[] => db.storage.getRows('HR', table);
const loggedRowsOf = (table: string): readonly (readonly unknown[])[] => (db.instance as unknown as { _redoBuffer: RedoRecord[] })._redoBuffer
  .flatMap((record) => (record.kind === 'segment' && record.table === table && record.after !== null ? [record.after.rows] : []))
  .find((rows) => rows.length > 0) ?? [];
const imageRows = (path: string, table: string): readonly (readonly unknown[])[] =>
  parseDatafileImage(contentOf(path))?.tables.find((held) => held.table === table)?.rows ?? [];

const archiving = (): Promise<string> => sql('shutdown immediate', 'startup mount', 'alter database archivelog;', 'alter database open;');
const archivedLogs = async (): Promise<string[]> => (await sql('select name from v$archived_log order by sequence#;')).split('\n');

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'ORA');
  await sql(
    `create tablespace zt datafile '${ORADATA}/zt01.dbf' size 40m;`,
    'alter user hr quota unlimited on zt;',
    'create table big(n number, pad varchar2(400)) tablespace zt;',
    `insert into big select level, rpad('x', ${PAD}, 'x') from dual connect by level <= ${ROWS};`,
    'commit;',
  );
  db = getOracleDatabase(server.getId());
});

describe('a row of a table is held once', () => {
  it('gives the redo of a table created with its rows the rows of the table', async () => {
    await sql('create table copied tablespace zt as select * from big;');
    const stored = new Set<unknown>(rowsOf('COPIED'));
    expect(loggedRowsOf('COPIED')).toHaveLength(ROWS);
    expect(loggedRowsOf('COPIED').every((row) => stored.has(row))).toBe(true);
  });

  it('keeps no text of the database at a checkpoint', async () => {
    expect(await heldAfter(() => sql('alter system checkpoint;'))).toBeLessThan(TEXT_BYTES);
    expect(imageRows(`${ORADATA}/zt01.dbf`, 'BIG')).toHaveLength(ROWS);
  });

  it('keeps no text of the database for each archived log', async () => {
    await archiving();
    await sql('alter system switch logfile;');
    expect(await heldAfter(() => sql(...Array.from({ length: 4 }, () => 'alter system switch logfile;')))).toBeLessThan(TEXT_BYTES);
    expect(await archivedLogs()).toHaveLength(5);
  });

  it('holds once a text that a dump repeats', async () => {
    const dump = JSON.stringify(new DataPumpEngine(db).export({ schemas: ['HR'], tables: ['BIG'] }).dump);
    expect(rowsOf('BIG')).toHaveLength(ROWS);
    const held = await heldAfter(() => new DataPumpEngine(db).import(DataPumpEngine.parse(dump)!, { remapTables: new Map([['HR.BIG', 'BIG2']]), tableExistsAction: 'SKIP' }));
    expect(rowsOf('BIG2').map((row) => row[1])).toEqual(rowsOf('BIG').map((row) => row[1]));
    expect(held).toBeLessThan(TEXT_BYTES);
  });
});

describe('what was written stays as it was written', () => {
  it('in the file, until the next checkpoint', async () => {
    await sql('alter system checkpoint;');
    const written = contentOf(`${ORADATA}/zt01.dbf`);
    await sql("update big set pad = 'changed' where n = 1;", 'delete from big where n = 2;', 'alter table big add (extra number default 7);', 'alter table big drop column pad;');
    expect(contentOf(`${ORADATA}/zt01.dbf`)).toBe(written);
    expect(imageRows(`${ORADATA}/zt01.dbf`, 'BIG').slice(0, 2)).toEqual([[1, 'x'.repeat(PAD)], [2, 'x'.repeat(PAD)]]);
    await sql('commit;', 'alter system checkpoint;');
    expect(imageRows(`${ORADATA}/zt01.dbf`, 'BIG').slice(0, 2)).toEqual([[1, 7], [3, 7]]);
  });

  it('in the redo, whatever becomes of the columns', async () => {
    await sql('create table copied tablespace zt as select * from big;');
    const logged = loggedRowsOf('COPIED');
    await sql('alter table copied add (extra number default 7);', 'alter table copied add (twice number generated always as (n * 2) virtual);', 'alter table copied drop column pad;');
    expect(logged[0]).toEqual([1, 'x'.repeat(PAD)]);
    expect(rowsOf('COPIED')[0]).toEqual([1, 7, 2]);
  });

  it('in a copy of the file', async () => {
    await sql('alter system checkpoint;');
    const written = contentOf(`${ORADATA}/zt01.dbf`);
    await server.executeCommand(`cp ${ORADATA}/zt01.dbf /tmp/zt01.copy`);
    await sql('truncate table big;', 'alter system checkpoint;');
    expect(contentOf('/tmp/zt01.copy')).toBe(written);
    expect(imageRows(`${ORADATA}/zt01.dbf`, 'BIG')).toHaveLength(0);
  });

  it('and an instance that crashed finds its rows again', async () => {
    await sql("update big set pad = 'after' where n = 1;", 'commit;', 'shutdown abort', 'startup');
    expect(await sql('select pad from big where n = 1;')).toBe('after');
    expect(await sql('select count(*) from big;')).toBe(String(ROWS));
  });

  it('and an archived log, which weighs its text, can be read and trusted', async () => {
    await archiving();
    await sql(
      'create table odd(d date, t timestamp, v varchar2(80)) tablespace zt;',
      `insert into odd values (date '2024-02-29', timestamp '2024-02-29 10:11:12.5', 'été "guillemets" \\ barre');`,
      'insert into odd values (null, null, null);', 'commit;', 'alter system switch logfile;', 'delete from odd where v is null;', 'commit;', 'alter system switch logfile;',
    );
    for (const path of await archivedLogs()) {
      const text = contentOf(path);
      const size = Number(await server.executeCommand(`stat -c %s ${path}`));
      expect(size).toBe((Math.ceil(fileTextByteLength(text) / 512) + 1) * 512);
      expect(parseBackupPieceImage(text)?.datafiles[`${ORADATA}/zt01.dbf`]).toContain('guillemets');
      expect(parseRedoStream(text).length).toBeGreaterThan(0);
      expect(contentOf(path)).toBe(text);
    }
  });
});

describe('a table of 130 000 rows', () => {
  const MANY = 130_000;

  beforeEach(async () => {
    await sql('create table many(n number, part number, w varchar2(10)) tablespace zt;', `insert into many select level, 1, 'mot' from dual connect by level <= ${MANY};`, 'commit;');
  });

  it('is found again after a crash', async () => {
    await sql('create index many_n on many(n);', 'shutdown abort', 'startup');
    expect(await sql('select count(*) from many;')).toBe(String(MANY));
  });

  it('accepts a wider column', async () => {
    expect(await sql('alter table many modify (w varchar2(20));')).toBe('');
    expect(await sql("select data_length from dba_tab_columns where owner = 'HR' and table_name = 'MANY' and column_name = 'W';")).toBe('20');
  });

  it('is exchanged with a partition', async () => {
    await sql('create table cut(n number, part number, w varchar2(10)) partition by list (part) (partition one values (1), partition two values (2)) tablespace zt;');
    expect(await sql('alter table cut exchange partition one with table many;')).toBe('');
    expect(await sql('select count(*) from cut;', 'select count(*) from many;')).toMatch(new RegExp(`^\\s*${MANY}\\s+0$`));
  });

  it('answers a validation of its index', async () => {
    await sql('create index many_n on many(n);');
    expect(await sql('analyze index many_n validate structure;', 'select lf_rows from index_stats;')).toBe(String(MANY));
  });
});

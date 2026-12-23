/**
 * Size on disk of the files of a database against the views, measured on Oracle Database 19c 19.9 (docker): a data file or a temp file weighs BYTES + one 8K block, a redo log or an archived log BLOCKS * 512 + 512,
 * a control file (FILE_SIZE_BLKS + 1) * 16K, all in mode 640. Before: control files weighed the length of their text (862 bytes), a file created with a lowercase unit (`size 5m`) 38 bytes in mode 644,
 * every row of V$ARCHIVED_LOG said 102400 blocks while V$RECOVERY_AREA_USAGE counted 1 MB per log.
 * Discrimination (this file against the sources of the parent commit): 5 of 6 cases fail; `for the files the database is created with` passes either way (witness).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;

const ORADATA = '/u01/app/oracle/oradata/ORCL';
const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'E'\nset head off feed off lines 900 pages 0 trims on\n${lines.join('\n')}\nE`);
const rows = async (query: string) => (await sql(query)).split('\n').map(line => line.trim().split(/\s+/)).filter(row => row.length > 1);
const onDisk = async (path: string) => {
  const [size, mode, owner] = (await server.executeCommand(`stat -c '%s %a %U' ${path}`)).trim().split(' ');
  return { size: Number(size), mode, owner };
};
const expectWeights = async (query: string, count: number) => {
  const found = await rows(query);
  expect(found).toHaveLength(count);
  for (const [path, bytes] of found) expect({ path, ...await onDisk(path) }).toEqual({ path, size: Number(bytes), mode: '640', owner: 'oracle' });
};
const DATAFILES = 'select name, bytes + block_size from v$datafile;';
const ARCHIVED = 'select name, blocks * block_size + 512 from v$archived_log;';

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'ORA');
  await sql('select 1 from dual;');
});

describe('a file weighs what its view says', () => {
  it('for the files the database is created with (witness)', async () => {
    await expectWeights(DATAFILES, 4);
    await expectWeights('select member, l.bytes + l.blocksize from v$log l join v$logfile f on l.group# = f.group#;', 3);
  });

  it('for the control files and their binary backup', async () => {
    await expectWeights('select name, (file_size_blks + 1) * block_size from v$controlfile;', 2);
    await sql("alter database backup controlfile to '/tmp/c.bkp';");
    expect(await onDisk('/tmp/c.bkp')).toMatchObject({ size: 973 * 16384, mode: '640' });
  });

  it('for a tablespace created with a lowercase unit, a file added to it, and a temp file', async () => {
    await sql(`create tablespace zt datafile '${ORADATA}/zt01.dbf' size 5m;`, `alter tablespace zt add datafile '${ORADATA}/zt02.dbf' size 3m;`, `create temporary tablespace zp tempfile '${ORADATA}/zp01.dbf' size 4m;`);
    await expectWeights(DATAFILES, 6);
    await expectWeights('select name, bytes + block_size from v$tempfile;', 2);
  });

  it('after a resize, which keeps the rows the file holds', async () => {
    await sql(`create tablespace zt datafile '${ORADATA}/zt01.dbf' size 5m;`, 'create table zz(a number) tablespace zt;', 'insert into zz values (42);', 'commit;', 'alter system checkpoint;');
    const image = await server.executeCommand(`tail -n +2 ${ORADATA}/zt01.dbf`);
    expect(image).not.toBe('');
    await sql(`alter database datafile '${ORADATA}/zt01.dbf' resize 7m;`);
    await expectWeights(DATAFILES, 5);
    expect(await server.executeCommand(`tail -n +2 ${ORADATA}/zt01.dbf`)).toBe(image);
  });

  it('for the archived logs, each with its own size, that the recovery area adds up', async () => {
    await sql('shutdown immediate', 'startup mount', 'alter database archivelog;', 'alter database open;', "alter system set log_archive_dest_1='LOCATION=USE_DB_RECOVERY_FILE_DEST';", 'alter system switch logfile;',
      "create table zy as select rpad('x',2000) a from dual connect by level < 200;", 'alter system switch logfile;');
    await expectWeights(ARCHIVED, 2);
    const sizes = (await rows(ARCHIVED)).map(row => Number(row[1]));
    expect(sizes[0]).not.toBe(sizes[1]);
    const [[, used]] = await rows("select 'used', space_used from v$recovery_file_dest;");
    expect(Number(used)).toBe(sizes[0] + sizes[1]);
  });

  it('keeps the size of an archived log deleted from the disk', async () => {
    await sql('shutdown immediate', 'startup mount', 'alter database archivelog;', 'alter database open;', 'alter system switch logfile;');
    const [before] = await rows(ARCHIVED);
    await server.executeCommand(`rm ${before[0]}`);
    expect((await rows(ARCHIVED))[0]).toEqual(before);
    expect(Number(before[1])).toBeLessThan(52428800);
  });
});

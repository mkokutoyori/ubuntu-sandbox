/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-ddl-privileges holds two scripts typed at SQL*Plus and what the real server
 * answered: rights.sql (a CREATE SESSION user, a MANAGE TABLESPACE user and a DBA typing DDL on the database and on somebody else's objects)
 * and move.sql (ALTER DATABASE MOVE DATAFILE and RENAME FILE, grammar and errors). File numbers and db_files differ between the two machines
 * and are normalised.
 *
 * Discriminated with git stash: 5 of 6 cases fall before the change. Passes either way: the WITNESS (the administrator drops the same objects).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-ddl-privileges');
const PASSWORD = 'Zmv#2026x';

let server: LinuxServer;

async function sqlplus(script: string, logon = '/ as sysdba'): Promise<string[]> {
  const output = String(await server.executeCommand(`su - oracle -c "sqlplus -s ${logon}" <<'EOF'\n${script}\nEOF`));
  return output.split('\n').filter(line => line.trim() !== '');
}

const normalised = (line: string): string => line.replace(/\t/g, ' ').replace(/\bfile \d+(?=[ :])/, 'file N').replace(/between 1 and \d+/, 'between 1 and N');
const layout = (lines: readonly string[]): string[] => lines.map(line => normalised(line).replace(/ +/g, match => (line.trim() === '*' ? match : ' ')).trimEnd());
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('the two scripts answered by the real 19.3', () => {
  it.each(['rights', 'move'])('%s.sql gets the same lines', async name => {
    const expected = layout(captured(`${name}.txt`).split('\n').filter(line => line.trim() !== ''));
    expect(layout(await sqlplus(`set pages 100 lines 160\n${captured(`${name}.sql`)}`))).toEqual(expected);
  });
});

describe('what a refused statement leaves behind', () => {
  beforeEach(async () => {
    await sqlplus(`create user zmv identified by "${PASSWORD}";\ngrant create session to zmv;\ncreate table hr.prize(x number) tablespace users;\ncreate view hr.shown as select x from hr.prize;\ncreate sequence hr.counter;`);
  });

  it('keeps the tablespace, the view and the sequence a plain user tried to drop', async () => {
    await sqlplus('drop tablespace users including contents and datafiles;\ndrop view hr.shown;\ndrop sequence hr.counter;\nalter tablespace users offline;', `'zmv/"${PASSWORD}"'`);
    const out = await sqlplus("set pages 0\nselect 'ts '||status from dba_tablespaces where tablespace_name='USERS';\nselect 'obj '||object_name from dba_objects where owner='HR' and object_name in ('SHOWN','COUNTER') order by 1;");
    expect(out).toEqual(['ts ONLINE', 'obj COUNTER', 'obj SHOWN']);
  });

  it('WITNESS: the administrator drops them with the same statements', async () => {
    const out = await sqlplus('drop view hr.shown;\ndrop sequence hr.counter;');
    expect(out).toEqual(['View dropped.', 'Sequence dropped.']);
  });
});

describe('moving an open datafile', () => {
  it('moves the file on disk, in the dictionary and in the alert log, and names it when TO is absent', async () => {
    const out = await sqlplus([
      "set pages 0 lines 200", "create tablespace mt datafile '/tmp/pa.dbf' size 5m;", 'create table t(x number) tablespace mt;', 'insert into t values (7);', 'commit;',
      "alter database move datafile '/tmp/pa.dbf' to '/tmp/pb.dbf';", 'host ls -l /tmp | grep dbf',
      "alter database move datafile '/tmp/pb.dbf';", "select file_name from dba_data_files where tablespace_name='MT';", 'select x from t;', 'host ls /tmp | grep dbf',
      'host grep Mov /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log',
    ].join('\n'));
    const text = out.join('\n');
    expect(text).toMatch(/-rw-r----- +1 oracle oinstall +5251072 .* pb\.dbf/);
    expect(text).not.toMatch(/ pa\.dbf/);
    expect(text).toMatch(/^\S+\/dbs\/ORCL\/datafile\/o1_mf_mt_\w{8}_\.dbf$/m);
    expect(out.map(line => line.trim())).toContain('7');
    expect(text).toMatch(/Moving datafile \/tmp\/pa\.dbf \(\d+\) to \/tmp\/pb\.dbf/);
    expect(text).toContain('Move operation committed for file /tmp/pb.dbf');
    expect(text).toMatch(/Moving datafile \/tmp\/pb\.dbf \(\d+\) to \S+o1_mf_mt_%u_\.dbf/);
  });
});

describe('undo retention guarantee', () => {
  it('is shown by DBA_TABLESPACES once set on an undo tablespace', async () => {
    const out = await sqlplus("set pages 0\nalter tablespace undotbs1 retention guarantee;\nselect retention from dba_tablespaces where contents='UNDO';\nalter tablespace undotbs1 retention noguarantee;\nselect retention from dba_tablespaces where contents='UNDO';");
    expect(out.map(line => line.trim())).toEqual(['Tablespace altered.', 'GUARANTEE', 'Tablespace altered.', 'NOGUARANTEE']);
  });
});

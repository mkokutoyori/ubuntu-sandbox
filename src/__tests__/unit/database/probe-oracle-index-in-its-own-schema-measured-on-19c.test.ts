/**
 * An index belongs to a schema of its own, measured on a 19c 19.9 non-CDB with two users who index each other's tables: CREATE, ALTER
 * and DROP INDEX, the dictionary views, the quota, DROP USER, and FLASHBACK TABLE … TO BEFORE DROP, which gives the dependents back
 * under their recycle bin names.
 *
 * 13 cases of the 15 fail before the change. The second flashback of a table with two indexes and ORA-38312 pass either way: they keep
 * the restoration from losing an index and from overwriting a table.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let server: LinuxServer;

const run = (logon: string, ...lines: string[]): Promise<string> => server.executeCommand(
  `su - oracle -c "sqlplus -s ${logon}" <<'E'\nset lines 200 pages 0 trims on feed off\n${lines.join('\n')}\nE`);
const sys = (...lines: string[]): Promise<string> => run('/ as sysdba', ...lines);
const owner = (...lines: string[]): Promise<string> => run('t1/t1', ...lines);
const other = (...lines: string[]): Promise<string> => run('t2/t2', ...lines);
const rows = (output: string): string[] => output.split('\n').map(line => line.trim()).filter(line => line !== '');

const INDEXES = "select owner||'.'||index_name||' on '||table_owner||'.'||table_name||' in '||tablespace_name from dba_indexes where table_owner = 'T1' order by 1;";

beforeEach(async () => {
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'ORA');
  await server.executeCommand('echo exit | sqlplus -s / as sysdba');
  await sys(
    'create user t1 identified by t1 default tablespace users quota unlimited on users;',
    'create user t2 identified by t2 default tablespace sysaux quota unlimited on sysaux;',
    'grant create session, create table, create trigger to t1, t2;',
    'create table t1.t(a number, b number, c varchar2(10));', "insert into t1.t values (1,1,'x');", 'commit;',
    'grant index, select, insert on t1.t to t2;',
  );
});

describe('an index on the table of another user', () => {
  it('is created in the schema of its creator, in the default tablespace of that schema', async () => {
    await other('create index x on t1.t(a);');
    await owner('create index x on t(b);');
    expect(rows(await sys(INDEXES))).toEqual(['T1.X on T1.T in USERS', 'T2.X on T1.T in SYSAUX']);
    expect(rows(await other("select segment_name||' '||tablespace_name from user_segments;"))).toEqual(['X SYSAUX']);
    expect(rows(await other("select object_name||' '||object_type from user_objects;"))).toEqual(['X INDEX']);
  });

  it('USER_IND_COLUMNS shows it to both owners, USER_INDEXES only to its own', async () => {
    await other('create index x on t1.t(a);');
    const columns = "select index_name||' '||table_name||' '||column_name from user_ind_columns;";
    expect([rows(await owner(columns)), rows(await other(columns))]).toEqual([['X T A'], ['X T A']]);
    expect(rows(await owner('select index_name from user_indexes;'))).toEqual([]);
    expect(rows(await owner("select owner||' '||index_name from all_indexes where table_owner = 'T1';"))).toEqual(['T2 X']);
  });

  it('a unique one is checked at INSERT and named with its schema', async () => {
    await other('create unique index u on t1.t(b);');
    expect(await owner("insert into t values (2,1,'y');")).toContain('ORA-00001: unique constraint (T2.U) violated');
  });

  it('the same column list is refused whoever owns the first index', async () => {
    await other('create index x on t1.t(a);');
    expect(await owner('create index y on t(a);')).toContain('ORA-01408: such column list already indexed');
  });

  it('a constraint takes it, USER_CONSTRAINTS names its owner', async () => {
    await other('create unique index u on t1.t(b);');
    await owner('alter table t add constraint pk primary key (b);');
    expect(rows(await owner("select constraint_name||' '||index_owner||' '||index_name from user_constraints;"))).toEqual(['PK T2 U']);
    expect(await owner("insert into t values (2,1,'y');")).toContain('ORA-00001: unique constraint (T1.PK) violated');
  });

  it('CREATE INDEX in the schema of another user needs CREATE ANY INDEX', async () => {
    expect(await other('create index t1.x on t1.t(a);')).toContain(`create index t1.x on t1.t(a)\n${' '.repeat(24)}*\nERROR at line 1:\nORA-01031: insufficient privileges`);
    await sys('grant create any index to t2;');
    await other('create index t1.x on t1.t(a);');
    expect(rows(await sys(INDEXES))).toEqual(['T1.X on T1.T in USERS']);
  });

  it('the table name follows the current schema, not the schema of the index', async () => {
    expect(await sys('create index t1.x on t(a);')).toContain('ORA-00942: table or view does not exist');
  });

  it('the owner of the table can neither rebuild nor drop it; DROP ANY INDEX and ALTER ANY INDEX decide', async () => {
    await other('create index x on t1.t(a);');
    expect(await owner('alter index t2.x rebuild;')).toContain('\n*\nERROR at line 1:\nORA-01418: specified index does not exist');
    expect(await owner('drop index t2.x;')).toContain('\n              *\nERROR at line 1:\nORA-01418: specified index does not exist');
    await sys('grant alter any index, drop any index to t1;');
    expect(await owner('set feed on', 'alter index t2.x rename to z;', 'drop index t2.z;')).toMatch(/Index altered\.\s+Index dropped\./);
  });

  it('its space is charged to its owner', async () => {
    await sys('alter user t2 quota 0 on sysaux;');
    expect(await other('create index x on t1.t(a);')).toContain("ORA-01536: space quota exceeded for tablespace 'SYSAUX'");
  });

  it('disappears with its owner, and with its table', async () => {
    await other('create index x on t1.t(a);');
    expect(await sys('drop user t2;')).toContain("ORA-01922: CASCADE must be specified to drop 'T2'");
    await sys('drop user t2 cascade;');
    expect(rows(await sys(INDEXES))).toEqual([]);
  });

  it('DBMS_METADATA writes both schemas', async () => {
    await other('create index x on t1.t(a);');
    expect(await sys('set long 2000', "select dbms_metadata.get_ddl('INDEX','X','T2') from dual;")).toContain('CREATE INDEX "T2"."X" ON "T1"."T" ("A")');
    expect(await owner("select dbms_metadata.get_dependent_ddl('TRIGGER','T','T1') from dual;")).toContain('ORA-31608: specified object of type TRIGGER not found\nORA-06512: at "SYS.DBMS_METADATA", line 6731');
  });
});

describe('the tablespace of an index that names none', () => {
  it('is the default one of the schema, except for the constraints of CREATE TABLE, stored beside the table', async () => {
    await sys('alter user t1 quota unlimited on sysaux;');
    await owner('create table s(a number constraint sa primary key, b number, c number) tablespace sysaux;', 'alter table s add constraint sb unique (b);', 'create index sc on s(c);');
    expect(rows(await owner("select index_name||' '||tablespace_name from user_indexes order by 1;"))).toEqual(['SA SYSAUX', 'SB USERS', 'SC USERS']);
  });
});

describe('FLASHBACK TABLE … TO BEFORE DROP', () => {
  it('gives indexes, constraints and triggers back under their recycle bin names, without the foreign keys', async () => {
    await owner(
      'create table p(id number constraint pid primary key);',
      'create table f(a number constraint fpk primary key, b number constraint fck check (b > 0), c number constraint ffk references p);',
      'create index fix on f(b);', 'create trigger ftr before insert on f begin null; end;', '/', 'drop table f;',
    );
    expect(rows(await owner("select original_name||' '||type||' '||can_undrop||' '||can_purge from user_recyclebin order by 1;")))
      .toEqual(['F TABLE YES YES', 'FIX INDEX NO YES', 'FPK INDEX NO YES', 'FTR TRIGGER NO NO']);
    await owner('flashback table f to before drop;');
    expect(rows(await owner("select substr(index_name,1,4) from user_indexes where table_name = 'F';"))).toEqual(['BIN$', 'BIN$']);
    expect(rows(await owner("select substr(constraint_name,1,4)||constraint_type||substr(index_name,1,4) from user_constraints where table_name = 'F' order by 1;")))
      .toEqual(['BIN$C', 'BIN$PBIN$']);
    expect(rows(await owner("select substr(object_name,1,4)||object_type||status from user_objects where object_type = 'TRIGGER';"))).toEqual(['BIN$TRIGGERINVALID']);
    expect(await owner('drop index fix;')).toContain('ORA-01418: specified index does not exist');
  });

  it('a second drop and flashback keeps every index', async () => {
    await owner('create index x on t(a);', 'create index y on t(b);', 'drop table t;', 'flashback table t to before drop;', 'drop table t;', 'flashback table t to before drop rename to t9;');
    expect(rows(await owner('select table_name from user_indexes;'))).toEqual(['T9', 'T9']);
  });

  it('an occupied name is ORA-38312', async () => {
    expect(await owner('drop table t;', 'create table t(z number);', 'flashback table t to before drop;'))
      .toContain('\n*\nERROR at line 1:\nORA-38312: original name is used by an existing object');
  });
});

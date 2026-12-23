/**
 * Tablespace quotas measured on Oracle Database 19c 19.9 (docker, throwaway instance): who is limited, which statements ask for room, the error and the position of its asterisk, the two quota views,
 * the side effects of GRANT and REVOKE, SQL*Loader, Data Pump and the recovery catalog. Before: a quota was stored and displayed, never evaluated. The same comparison showed that
 * ALTER TABLE ... ADD (column with an inline constraint) dropped every constraint but NOT NULL, and that SET ECHO ON displayed glogin.sql at each CONNECT.
 * Discrimination (this file against the sources of the parent commit): 18 of 21 cases fail. The three that pass either way are `exempts the holder of UNLIMITED TABLESPACE` (witness), `asks nothing while no segment is created` and `written before quotas were recorded keeps its accounts able to write` (non-regression).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;

const DBA = '/ as sysdba';
const as = (logon: string, ...lines: string[]) => server.executeCommand(`sqlplus -s ${logon} <<'E'\nset head off lines 250 pages 0\n${lines.join('\n')}\nE`);
const said = async (logon: string, ...lines: string[]) => (await as(logon, ...lines)).split('\n').map(line => line.trimEnd()).filter(Boolean);
const cells = async (logon: string, query: string) => (await said(logon, 'set feed off', query)).map(line => line.trim().replace(/\s+/g, ' '));
const refusal = (statement: string, column: number, error: string) => [statement, `${' '.repeat(column)}*`, 'ERROR at line 1:', error];
const NO_PRIVILEGE = "ORA-01950: no privileges on tablespace 'USERS'";
const EXCEEDED = "ORA-01536: space quota exceeded for tablespace 'USERS'";
const run = async (command: string) => {
  const text = await server.executeCommand(`cd /tmp/w; ${command}; echo "rc=$?"`);
  return { lines: text.split('\n').map(line => line.trimEnd()).filter(Boolean), rc: Number(/rc=(\d+)\s*$/.exec(text)?.[1]) };
};
const user = (name: string, clause = '') => as(DBA, `create user ${name} identified by ${name} default tablespace users ${clause};`, `grant create session, create table, create materialized view to ${name};`);

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'ORA');
  await user('zza');
  await user('zzb', 'quota 200k on users quota 1m on sysaux');
  await server.executeCommand('mkdir -p /tmp/w; chmod 777 /tmp/w');
});

describe('who is limited', () => {
  it('refuses the owner without a quota with ORA-01950, and with a zero quota with ORA-01536', async () => {
    const insert = 'insert into t values (1);';
    expect(await said('zza/zza', 'create table t (a number);', insert)).toEqual(['Table created.', ...refusal('insert into t values (1)', 12, NO_PRIVILEGE)]);
    await as(DBA, 'alter user zza quota 0 on users;');
    expect(await said('zza/zza', insert)).toEqual(refusal('insert into t values (1)', 12, EXCEEDED));
  });

  it('applies the quota of the owner of the table, whoever inserts', async () => {
    expect(await said(DBA, 'create table zza.t (a number);', 'insert into zza.t values (1);')).toEqual(['Table created.', ...refusal('insert into zza.t values (1)', 16, NO_PRIVILEGE)]);
  });

  it('exempts the holder of UNLIMITED TABLESPACE and lets a quota in the right tablespace through (witness)', async () => {
    await as(DBA, 'grant unlimited tablespace to zza;');
    expect(await said('zza/zza', 'create table t as select 1 a from dual;')).toEqual(['Table created.']);
    expect(await said('zzb/zzb', 'create table t as select 1 a from dual;')).toEqual(['Table created.']);
  });

  it('asks nothing while no segment is created', async () => {
    expect(await said('zza/zza', 'create table t (a number primary key);', 'create table e as select 1 a from dual where 1 = 2;', 'create index i on e (a);',
      'create global temporary table g (a number);', 'insert into g values (1);')).toEqual(['Table created.', 'Table created.', 'Index created.', 'Table created.', '1 row created.']);
  });
});

describe('the statements that ask for room', () => {
  it('points at the table of the statement, at the source table, or at column 0', async () => {
    await as(DBA, 'alter user zza quota unlimited on users;', 'create table zza.f (a number);', 'insert into zza.f values (1);', 'commit;', 'alter user zza quota 0 on users;', 'create table zza.t (a number);');
    const at = async (statement: string, column: number) => expect(await said('zza/zza', `${statement};`)).toEqual(refusal(statement, column, EXCEEDED));
    await at('insert into t select 1 from dual', 12);
    await at('merge into t using (select 1 l from dual) s on (t.a = s.l) when not matched then insert values (s.l)', 11);
    await at('create table c as select * from f', 32);
    await at('create materialized view m as select 1 a from dual', 46);
    await at('create index i on f (a)', 18);
    await at('alter table f move', 12);
    await at('create table s (a number) segment creation immediate', 0);
    await at('alter table f allocate extent', 0);
    await at('alter table f add constraint k primary key (a)', 0);
    await at('alter table f add (z number unique)', 0);
    expect(await cells('zza/zza', 'select object_name from user_objects order by 1;')).toEqual(['F', 'T']);
    expect(await cells('zza/zza', "select count(*) from user_constraints;")).toEqual(['0']);
  });

  it('gives the PL/SQL error stack', async () => {
    await as('zza/zza', 'create table t (a number);');
    expect((await said('zza/zza', 'begin insert into t values (1); end;', '/')).slice(-2)).toEqual([NO_PRIVILEGE, 'ORA-06512: at line 1']);
  });

  it('accepts the rows that fit in the extents already there and rolls back the statement that does not', async () => {
    await as('zzb/zzb', 'create table b (a number, c char(1000));', "insert into b select level, 'x' from dual connect by level <= 40;", 'commit;');
    const bytes = await cells('zzb/zzb', 'select bytes from user_ts_quotas where max_blocks = 25;');
    expect(await said('zzb/zzb', "insert into b select level, 'x' from dual connect by level <= 400;")).toContain(EXCEEDED);
    expect(await cells('zzb/zzb', 'select count(*) from b;')).toEqual(['40']);
    expect(Number(await cells('zzb/zzb', 'select sum(bytes) from user_segments;'))).toBeLessThanOrEqual(200 * 1024);
    expect(Number(bytes)).toBeLessThanOrEqual(200 * 1024);
    await as(DBA, 'alter user zzb quota 0 on users;');
    expect(await said('zzb/zzb', "insert into b values (1, 'x');")).toEqual(['1 row created.']);
  });

  it('purges the recycle bin of the owner before refusing', async () => {
    await as('zzb/zzb', "create table one as select 1 a from dual;", 'create table two as select 1 a from dual;', 'create table three as select 1 a from dual;', 'drop table one;');
    expect(await cells('zzb/zzb', "select bytes from user_ts_quotas where tablespace_name = 'USERS';")).toEqual([String(3 * 65536)]);
    expect(await said('zzb/zzb', 'create table four as select 1 a from dual;')).toEqual(['Table created.']);
    expect(await cells('zzb/zzb', 'select count(*) from user_recyclebin;')).toEqual(['0']);
    expect(await said('zzb/zzb', 'create table five as select 1 a from dual;')).toContain(EXCEEDED);
  });
});

describe('the quota views and the grants', () => {
  const dba = 'select tablespace_name, trim(username) || \' \' || bytes, max_bytes, blocks, max_blocks, dropped from dba_ts_quotas where username like \'ZZ%\' order by 2, 1;';

  it('rounds to blocks, hides the zero rows from DBA_TS_QUOTAS and keeps them in USER_TS_QUOTAS', async () => {
    await as(DBA, 'alter user zza quota 12345 on users;', 'alter user zzb quota 0 on sysaux;');
    expect(await cells(DBA, dba)).toEqual(['USERS ZZA 0 16384 0 2 NO', 'USERS ZZB 0 204800 0 25 NO']);
    expect(await cells('zzb/zzb', 'select * from user_ts_quotas;')).toEqual(['SYSAUX 0 0 0 0 NO', 'USERS 0 204800 0 25 NO']);
  });

  it('refuses a quota on a temporary or undo tablespace', async () => {
    for (const tablespace of ['temp', 'undotbs1']) expect(await said(DBA, `alter user zza quota 1m on ${tablespace};`)).toContain('ORA-30041: Cannot grant quota on the tablespace');
  });

  it('withdraws every quota with UNLIMITED TABLESPACE', async () => {
    await as(DBA, 'grant unlimited tablespace to zzb;', 'revoke unlimited tablespace from zzb;');
    expect(await cells(DBA, dba)).toEqual([]);
    expect(await cells('zzb/zzb', 'select tablespace_name, max_bytes from user_ts_quotas;')).toEqual(['SYSAUX 0', 'USERS 0']);
  });

  it('gives and takes UNLIMITED TABLESPACE with the DBA role, for a user only', async () => {
    const held = "select grantee from dba_sys_privs where privilege = 'UNLIMITED TABLESPACE' and grantee like 'ZZ%';";
    await as(DBA, 'create role zzr;', 'grant dba to zza, zzr;');
    expect(await cells(DBA, held)).toEqual(['ZZA']);
    await as(DBA, 'revoke dba from zza;');
    expect(await cells(DBA, held)).toEqual([]);
  });

  it('refuses the privilege to a role, and leaves it out of ALL PRIVILEGES', async () => {
    expect(await said(DBA, 'create role zzr;', 'grant unlimited tablespace to zzr;')).toContain('ORA-01931: cannot grant UNLIMITED TABLESPACE to a role');
    expect(await said(DBA, 'grant all privileges to zzr;')).toEqual(['Grant succeeded.']);
    expect(await cells(DBA, "select count(*) from dba_sys_privs where grantee = 'ZZR' and privilege = 'UNLIMITED TABLESPACE';")).toEqual(['0']);
  });
});

describe('the clients', () => {
  it('discontinues a conventional load, and refuses to open a direct one', async () => {
    await as('zza/zza', 'create table t (a number);');
    server.writeFileFromEditor('/tmp/w/t.ctl', "load data infile * append into table t fields terminated by ',' (a)\nbegindata\n1\n2\n");
    const conventional = await run('sqlldr zza/zza t.ctl');
    expect(conventional.rc).toBe(2);
    expect(conventional.lines).toEqual(expect.arrayContaining(['SQL*Loader-605: Non-data dependent ORACLE error occurred -- load discontinued.', '  0 Rows successfully loaded.']));
    const log = server.readFileForEditor('/tmp/w/t.log') ?? '';
    expect(log).toContain(`${NO_PRIVILEGE}\n\nSQL*Loader-605: Non-data dependent ORACLE error occurred -- load discontinued.\n\n\nTable T:\n  0 Rows successfully loaded.`);
    expect(log).not.toContain('Total logical records read');
    const direct = await run('sqlldr zza/zza t.ctl direct=true');
    expect(direct.rc).toBe(1);
    expect(direct.lines.slice(-3)).toEqual(['SQL*Loader-951: Error calling once/load initialization', NO_PRIVILEGE, 'rc=1']);
  });

  it('cannot create the master table of Data Pump without room, nor without CREATE TABLE', async () => {
    await as(DBA, "create directory zzd as '/tmp/w';", 'grant read, write on directory zzd to zza;');
    const stack = (cause: string) => ['ORA-31626: job does not exist', 'ORA-31633: unable to create master table "ZZA.SYS_EXPORT_SCHEMA_05"', 'ORA-06512: at "SYS.DBMS_SYS_ERROR", line 95',
      'ORA-06512: at "SYS.KUPV$FT", line 1163', cause, 'ORA-06512: at "SYS.KUPV$FT", line 1056', 'ORA-06512: at "SYS.KUPV$FT", line 1044', 'rc=1'];
    expect((await run('expdp zza/zza directory=zzd dumpfile=a.dmp')).lines.slice(-8)).toEqual(stack(NO_PRIVILEGE));
    await as(DBA, 'alter user zza quota 0 on users;');
    expect((await run('expdp zza/zza directory=zzd dumpfile=a.dmp')).lines.slice(-8)).toEqual(stack(EXCEEDED));
    await as(DBA, 'alter user zza quota 1m on users;');
    expect((await run('expdp zza/zza directory=zzd dumpfile=a.dmp')).rc).toBe(0);
    await as(DBA, 'revoke create table from zza;');
    expect((await run('expdp zza/zza directory=zzd dumpfile=b.dmp')).lines.slice(-8)).toEqual(stack('ORA-01031: insufficient privileges'));
  });

  it('names the errno of a directory the server cannot write', async () => {
    await as(DBA, "create directory zzd as '/usr/lib';", 'grant read, write on directory zzd to zzb;');
    expect((await run('expdp zzb/zzb directory=zzd dumpfile=a.dmp nologfile=y')).lines.slice(-4)).toEqual([
      'ORA-27040: file create error, unable to create file', 'Linux-x86_64 Error: 13: Permission denied', 'Additional information: 1', 'rc=1']);
    expect((await run('expdp zzb/zzb directory=zzd dumpfile=a.dmp')).lines.slice(-2)).toEqual(['ORA-29283: invalid file operation: cannot open file [29435]', 'rc=1']);
  });
});

describe('ALTER TABLE ADD with an inline constraint', () => {
  beforeEach(async () => {
    await as(DBA, 'alter user zzb quota 2m on users;');
    await as('zzb/zzb', 'create table p (a number primary key);', 'insert into p values (1);', 'create table t (a number);', 'insert into t values (1);', 'insert into t values (2);', 'commit;');
  });

  it('creates the constraint and enforces it', async () => {
    expect(await said('zzb/zzb', 'alter table t add (u number constraint uk unique);', 'alter table t add (y number constraint yfk references p);', 'alter table t add (k number constraint kk check (k > 6));',
      'alter table t add (n number default 3 constraint nn not null);')).toEqual(Array(4).fill('Table altered.'));
    expect(await cells('zzb/zzb', "select constraint_name, constraint_type, generated from user_constraints where table_name = 'T' order by 1;")).toEqual(['KK C USER NAME', 'NN C USER NAME', 'UK U USER NAME', 'YFK R USER NAME']);
    expect(await said('zzb/zzb', 'insert into t (a, u) values (3, 1);', 'insert into t (a, u) values (4, 1);', 'insert into t (a, k) values (4, 1);', 'insert into t (a, y) values (4, 7);')).toEqual([
      '1 row created.', ...refusal('insert into t (a, u) values (4, 1)', 0, 'ORA-00001: unique constraint (ZZB.UK) violated'),
      ...refusal('insert into t (a, k) values (4, 1)', 0, 'ORA-02290: check constraint (ZZB.KK) violated'), ...refusal('insert into t (a, y) values (4, 7)', 0, 'ORA-02291: integrity constraint (ZZB.YFK) violated - parent key not found')]);
    expect((await said('zzb/zzb', 'desc t')).map(line => line.trim().replace(/\s+/g, ' '))).toContain('N NOT NULL NUMBER');
  });

  it('refuses the column when the rows present break the constraint, and points at its written name', async () => {
    const refused = async (statement: string, column: number, error: string) => expect(await said('zzb/zzb', `${statement};`)).toEqual(refusal(statement, column, error));
    await refused('alter table t add (w number default 5 constraint wk check (w > 6))', 49, 'ORA-02293: cannot validate (ZZB.WK) - check constraint violated');
    await refused('alter table t add (w number default 5 check (w > 6))', 0, 'ORA-02293: cannot validate (ZZB.) - check constraint violated');
    await refused('alter table t add (z number default 9 references p)', 0, 'ORA-02298: cannot validate (ZZB.) - parent keys not found');
    await refused('alter table t add (w number default 5 constraint uu unique)', 49, 'ORA-02299: cannot validate (ZZB.UU) - duplicate keys found');
    await refused('alter table t add (m number check (m > a))', 41, 'ORA-02438: Column check constraint cannot reference other columns');
    await refused('alter table t add (x number primary key)', 12, 'ORA-01758: table must be empty to add mandatory (NOT NULL) column');
    await refused('alter table t add constraint fk foreign key (a) references p', 29, 'ORA-02298: cannot validate (ZZB.FK) - parent keys not found');
    expect(await cells('zzb/zzb', "select column_name from user_tab_columns where table_name = 'T';")).toEqual(['A']);
    expect(await cells('zzb/zzb', "select count(*) from user_indexes where table_name = 'T';")).toEqual(['0']);
  });
});

describe('a topology file', () => {
  const reopened = async (edit: (file: TopologyExport) => void = () => undefined) => {

    const file = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), []))) as TopologyExport;
    edit(file);

    resetAllOracleInstances();
    server = [...(await importTopology(file)).deviceInstances.values()][0] as LinuxServer;
  };

  it('carries the quotas, zero included', async () => {
    await as(DBA, 'alter user zzb quota 0 on sysaux;');
    await reopened();
    expect(await cells('zzb/zzb', 'select tablespace_name, max_bytes from user_ts_quotas;')).toEqual(['SYSAUX 0', 'USERS 204800']);
    expect(await said('zza/zza', 'create table t as select 1 a from dual;')).toContain(NO_PRIVILEGE);
  });

  it('written before quotas were recorded keeps its accounts able to write', async () => {
    await reopened(file => { for (const device of file.devices) delete device.oracle?.quotas; });
    expect(await said('zza/zza', 'create table t as select 1 a from dual;')).toEqual(['Table created.']);
  });
});

describe('SQL*Plus', () => {
  it('does not echo glogin.sql when CONNECT runs it under SET ECHO ON', async () => {
    const shown = await server.executeCommand("printf 'set echo on\\nconnect zzb/zzb\\nselect 1 from dual;\\n' | sqlplus / as sysdba");
    expect(shown).not.toContain('glogin.sql');
    expect(shown).toContain('Connected.');
  });
});

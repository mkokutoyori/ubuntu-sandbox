/**
 * expdp and impdp measured on Oracle Database 19c Enterprise Edition 19.9 (docker, throwaway instance), command for command against the simulator. Before: a password was never
 * checked, only tables and rows travelled (no view, sequence, unit, trigger, type, comment, grant, statistics), import announced "Remapping schema" and ORA-39143, neither of which
 * Oracle prints, `expdp` answered exit status 0 or 1 from a search of "error" in its text, a user@host/service job ran in memory on the local database, and the DDL that
 * DBMS_METADATA prints (EDITIONABLE, quoted unit names, NOSCALE GLOBAL) could not be run back.
 * Discrimination (this file run against the sources of the parent commit): 21 of 22 cases fail; the one that
 * passes either way is the witness, a unit written without the words DBMS_METADATA adds.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const sql = (text: string) => server.executeCommand(`sqlplus -s / as sysdba <<'E'\nset feed off head off pages 0 lines 200\n${text}\nE`);
const run = async (command: string) => {
  const text = await server.executeCommand(`${command}; echo "rc=$?"`);
  return { text, lines: text.split('\n'), rc: Number(/rc=(\d+)\s*$/.exec(text)?.[1]) };
};
const export_ = (options: string) => run(`expdp zzu/zzu directory=dp nologfile=y ${options}`);
const import_ = (options: string) => run(`impdp zzu/zzu directory=dp nologfile=y ${options}`);
const undated = (lines: readonly string[]) => lines.map(line => line.replace(/ (?:on|at) \w{3} \w{3} +\d+ [\d:]+ \d{4}/, ' AT').replace(/elapsed 0 [\d:]+/, 'elapsed E'));

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'ORA');
  await sql('select 1 from dual;');
  await server.executeCommand('mkdir -p /tmp/dp && chown oracle:oinstall /tmp/dp');
  await sql(`create user zzu identified by zzu quota unlimited on users;
create user zzr identified by zzr quota unlimited on users;
grant create session, create table, create view, create sequence, create procedure, create trigger to zzu;
grant create session, create table to zzr;
create directory dp as '/tmp/dp';
grant read, write on directory dp to zzu;
create table zzu.t(a number primary key, b varchar2(10));
insert into zzu.t values(1,'x');
create table zzu.c(a number references zzu.t(a), n number constraint ckn check (n>0));
create view zzu.v as select a from zzu.t;
create sequence zzu.s;
select zzu.s.nextval from dual;
comment on table zzu.t is 'the parent';
grant select on zzu.t to zzr;
create or replace procedure zzu.p is begin null; end;
/
create or replace package zzu.k is procedure x; end;
/
create or replace package body zzu.k is procedure x is begin null; end; end;
/
create or replace trigger zzu.tr before insert on zzu.t for each row begin null; end;
/
commit;`);
});

describe('expdp', () => {
  it('a schema export lists the object paths and the rows as 19c does', async () => {
    const { lines, rc } = await export_('dumpfile=a.dmp');
    expect(undated(lines)).toEqual([
      '', 'Export: Release 19.0.0.0.0 - Production AT', 'Version 19.3.0.0.0', '',
      'Copyright (c) 1982, 2019, Oracle and/or its affiliates.  All rights reserved.', '',
      'Connected to: Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production',
      'Starting "ZZU"."SYS_EXPORT_SCHEMA_01":  zzu/******** directory=dp nologfile=y dumpfile=a.dmp ',
      ...['TABLE/TABLE_DATA', 'PACKAGE/PACKAGE_BODY', 'TABLE/INDEX/STATISTICS/INDEX_STATISTICS', 'TABLE/STATISTICS/TABLE_STATISTICS', 'STATISTICS/MARKER', 'PRE_SCHEMA/PROCACT_SCHEMA', 'SEQUENCE/SEQUENCE',
        'TABLE/TABLE', 'TABLE/GRANT/OWNER_GRANT/OBJECT_GRANT', 'TABLE/COMMENT', 'PACKAGE/PACKAGE_SPEC', 'PROCEDURE/PROCEDURE', 'PACKAGE/COMPILE_PACKAGE/PACKAGE_SPEC/ALTER_PACKAGE_SPEC',
        'PROCEDURE/ALTER_PROCEDURE', 'VIEW/VIEW', 'TABLE/INDEX/INDEX', 'TABLE/CONSTRAINT/CONSTRAINT', 'TABLE/CONSTRAINT/REF_CONSTRAINT', 'TABLE/TRIGGER',
      ].map(path => `Processing object type SCHEMA_EXPORT/${path}`),
      '. . exported "ZZU"."C"                                       0 KB       0 rows',
      '. . exported "ZZU"."T"                                   5.468 KB       1 rows',
      'Master table "ZZU"."SYS_EXPORT_SCHEMA_01" successfully loaded/unloaded', '*'.repeat(78),
      'Dump file set for ZZU.SYS_EXPORT_SCHEMA_01 is:', '  /tmp/dp/a.dmp',
      'Job "ZZU"."SYS_EXPORT_SCHEMA_01" successfully completed AT elapsed E', '', 'rc=0',
    ]);
    expect(rc).toBe(0);
  });

  it('a wrong password is refused, then the client asks for a user name', async () => {
    const { lines, rc } = await run('expdp zzu/wrong directory=dp dumpfile=a.dmp');
    expect(lines).toEqual(expect.arrayContaining(['UDE-01017: operation generated ORACLE error 1017', 'ORA-01017: invalid username/password; logon denied', 'Username: UDE-00005: unexpected End-Of-File encountered while reading input']));
    expect(lines).not.toContainEqual(expect.stringMatching(/^Starting/));
    expect(rc).toBe(1);
  });

  it('SYS without AS SYSDBA is ORA-28009', async () => {
    expect((await run('expdp sys/oracle directory=dp')).lines).toContain('UDE-28009: operation generated ORACLE error 28009');
  });

  it('command line mistakes answer before any banner', async () => {
    expect((await export_('zorg=1')).lines).toEqual(["LRM-00101: unknown parameter name 'zorg'", '', 'rc=1']);
    expect((await export_('parallel=x')).lines).toEqual(["LRM-00104: 'x' is not a legal integer for 'parallel'", '', 'rc=1']);
    expect((await export_('dumpfile=')).lines).toEqual(["LRM-00118: syntax error at '=' at the end of input", '', 'rc=1']);
  });

  it('incompatible modes and filters are refused by the client', async () => {
    expect((await export_('schemas=zzu tables=t')).lines).toContain('UDE-00010: multiple job modes requested, schema and tables.');
    expect((await export_('include=table exclude=index')).lines).toContain('UDE-00011: parameter include is incompatible with parameter exclude');
  });

  it('an unprivileged user exports neither the database nor another schema', async () => {
    expect((await export_('full=y')).lines).toEqual(expect.arrayContaining(['ORA-31631: privileges are required', 'ORA-39161: Full database jobs require privileges']));
    expect((await export_('tables=zzr.x')).lines).toContain("ORA-39109: Unprivileged users may not operate upon other users' schemas");
  });

  it('a directory without any privilege does not exist for the user, READ alone is refused', async () => {
    const denied = await run('expdp zzr/zzr directory=dp dumpfile=a.dmp');
    expect(denied.lines).toEqual(expect.arrayContaining(['ORA-39002: invalid operation', 'ORA-39070: Unable to open the log file.', 'ORA-39087: directory name DP is invalid']));
    await sql('grant read on directory dp to zzr;');
    expect((await run('expdp zzr/zzr directory=dp dumpfile=a.dmp')).lines).toContain('ORA-31631: privileges are required');
  });

  it('a missing table completes with errors and exit status 5', async () => {
    const { lines, rc } = await export_('dumpfile=a.dmp tables=nope');
    expect(undated(lines)).toEqual(expect.arrayContaining([
      'ORA-39166: Object ZZU.NOPE was not found or could not be exported or imported.', 'ORA-31655: no data or metadata objects selected for job',
      'Job "ZZU"."SYS_EXPORT_TABLE_01" completed with 2 error(s) AT elapsed E']));
    expect(rc).toBe(5);
    expect((await run('ls /tmp/dp')).text).not.toContain('a.dmp');
  });

  it('ESTIMATE_ONLY prints the bytes DBA_SEGMENTS holds and writes no dump', async () => {
    const { lines } = await export_('estimate_only=y');
    const bytes = Number((await sql("select sum(bytes) from dba_segments where owner='ZZU' and segment_type='TABLE';")).trim());
    expect(lines).toContain(`Total estimation using BLOCKS method: ${bytes / 1024} KB`);
    expect((await run('ls /tmp/dp')).text).not.toContain('.dmp');
  });

  it('the log file repeats the screen between the ;;; markers', async () => {
    const { lines } = await run('expdp zzu/zzu directory=dp dumpfile=a.dmp logfile=a.log tables=t');
    const log = (await server.executeCommand('cat /tmp/dp/a.log')).split('\n');
    expect(log[0]).toBe(';;; ');
    expect(log.slice(log.lastIndexOf(';;; ') + 1).filter(line => line !== '')).toEqual(lines.slice(6).filter(line => line !== '' && !line.startsWith('rc=')));
  });

  it('a job typed with user@host/service crosses Oracle Net and leaves the dump on the server', async () => {
    const { lines, rc } = await run('expdp zzu/zzu@localhost:1521/ORCL directory=dp dumpfile=net.dmp nologfile=y tables=t');
    expect(lines).toContain('Starting "ZZU"."SYS_EXPORT_TABLE_01":  zzu/********@localhost:1521/ORCL directory=dp dumpfile=net.dmp nologfile=y tables=t ');
    expect(rc).toBe(0);
    expect((await server.executeCommand('ls -l /tmp/dp/net.dmp'))).toMatch(/^-rw-rw---- 1 oracle oinstall/);
  });
});

describe('impdp', () => {
  beforeEach(async () => { await export_('dumpfile=a.dmp'); });

  it('REMAP_SCHEMA rebuilds every object of the schema, as the dictionary shows', async () => {
    const { lines } = await run('impdp \\"/ as sysdba\\" directory=dp dumpfile=a.dmp nologfile=y remap_schema=zzu:zzr');
    expect(lines).toContain('Master table "SYS"."SYS_IMPORT_FULL_01" successfully loaded/unloaded');
    expect(lines).toContain('. . imported "ZZR"."T"                                   5.468 KB       1 rows');
    const objects = (await sql("select object_type||' '||object_name||' '||status from dba_objects where owner='ZZR' and object_name not like 'SYS%' order by 1;")).split('\n').filter(Boolean);
    expect(objects).toEqual(['PACKAGE BODY K VALID', 'PACKAGE K VALID', 'PROCEDURE P VALID', 'SEQUENCE S VALID', 'TABLE C VALID', 'TABLE T VALID', 'TRIGGER TR VALID', 'VIEW V VALID']);
    expect(await sql("select comments from dba_tab_comments where owner='ZZR' and table_name='T';")).toContain('the parent');
    expect((await sql("select last_number from dba_sequences where sequence_owner='ZZR';")).trim()).toBe((await sql("select last_number from dba_sequences where sequence_owner='ZZU';")).trim());
  });

  it('existing objects are reported one by one and the job ends with status 5', async () => {
    const { lines, rc } = await import_('dumpfile=a.dmp');
    expect(lines).toEqual(expect.arrayContaining([
      'ORA-31684: Object type SEQUENCE:"ZZU"."S" already exists', 'ORA-31684: Object type VIEW:"ZZU"."V" already exists',
      'ORA-39151: Table "ZZU"."T" exists. All dependent metadata and data will be skipped due to table_exists_action of skip']));
    expect(rc).toBe(5);
  });

  it('TABLE_EXISTS_ACTION=APPEND on a duplicate key skips the table data object', async () => {
    const { lines } = await import_('dumpfile=a.dmp tables=t table_exists_action=append');
    expect(lines).toContain('Table "ZZU"."T" exists. Data will be appended to existing table but all dependent metadata will be skipped due to table_exists_action of append');
    expect(lines).toContain('ORA-31693: Table data object "ZZU"."T" failed to load/unload and is being skipped due to error:');
    expect(lines).toContainEqual(expect.stringMatching(/^ORA-00001: unique constraint \(ZZU\.SYS_C\d+\) violated$/));
    expect((await sql('select count(*) from zzu.t;')).trim()).toBe('1');
  });

  it('a missing dump file and a file that is not a dump', async () => {
    expect((await import_('dumpfile=none.dmp')).lines).toEqual(expect.arrayContaining(['ORA-31640: unable to open dump file "/tmp/dp/none.dmp" for read', 'ORA-27037: unable to obtain file status', 'Additional information: 7']));
    await server.executeCommand('echo garbage > /tmp/dp/g.dmp');
    expect((await import_('dumpfile=g.dmp')).lines).toEqual(expect.arrayContaining(['ORA-31619: invalid dump file "/tmp/dp/g.dmp"', 'ORA-27072: File I/O error']));
  });

  it('SQLFILE writes the DDL and imports nothing', async () => {
    const { lines } = await import_('dumpfile=a.dmp sqlfile=x.sql include=comment');
    expect(lines).toContain('Processing object type SCHEMA_EXPORT/TABLE/COMMENT');
    const script = await server.executeCommand('cat /tmp/dp/x.sql');
    expect(script).toContain('-- new object type path: SCHEMA_EXPORT/TABLE/COMMENT');
    expect(script).toContain(`COMMENT ON TABLE "ZZU"."T" IS 'the parent';`);
  });

  it('a missing target user is refused object by object, never created silently', async () => {
    const { lines, rc } = await run("impdp \\'/ as sysdba\\' directory=dp dumpfile=a.dmp nologfile=y remap_schema=zzu:nobody");
    expect(lines).toEqual(expect.arrayContaining(['ORA-39083: Object type PROCACT_SCHEMA failed to create with error:', "ORA-01918: user 'NOBODY' does not exist"]));
    expect(rc).toBe(5);
    expect((await sql("select count(*) from dba_users where username='NOBODY';")).trim()).toBe('0');
  });
});

describe('the DDL that DBMS_METADATA prints runs back', () => {
  it('EDITIONABLE units with quoted names and NOSCALE GLOBAL sequences', async () => {
    await sql(`create or replace editionable procedure "ZZR"."Q" is begin null; end;
/
create sequence zzr.q2 minvalue 1 nocache nokeep noscale global;`);
    expect((await sql("select object_type||' '||object_name||' '||status from dba_objects where owner='ZZR' order by 1;")).split('\n').filter(Boolean)).toEqual(['PROCEDURE Q VALID', 'SEQUENCE Q2 VALID']);
  });

  it('a unit without those words is created the same way (witness)', async () => {
    await sql('create or replace procedure zzr.q is begin null; end;\n/');
    expect(await sql("select status from dba_objects where owner='ZZR' and object_name='Q';")).toContain('VALID');
  });
});

describe('who reaches a directory object', () => {
  const as = (user: string, text: string) => server.executeCommand(`sqlplus -s ${user} <<'E'\nset feed off\n${text}\nE`);
  const open_ = (mode: string) => `declare f utl_file.file_type; begin f := utl_file.fopen('DP', 'a.txt', '${mode}'); utl_file.fclose(f); end;\n/`;

  it('CREATE ANY DIRECTORY opens every directory to UTL_FILE and Data Pump, EXP_FULL_DATABASE does not', async () => {
    await sql('grant create any directory to zzr;');
    expect((await as('zzr/zzr', open_('w'))).trim()).toBe('');
    expect((await run('expdp zzr/zzr directory=dp dumpfile=r.dmp nologfile=y tables=nope')).text).toContain('Starting "ZZR"."SYS_EXPORT_TABLE_01"');
    await sql('revoke create any directory from zzr;\ngrant exp_full_database to zzr;');
    expect((await run('expdp zzr/zzr directory=dp dumpfile=r2.dmp nologfile=y tables=nope')).lines).toContain('ORA-39087: directory name DP is invalid');
  });

  it('UTL_FILE hides a directory without any privilege and denies the missing direction', async () => {
    expect(await as('zzr/zzr', open_('w'))).toContain('ORA-29280: invalid directory object');
    await sql('grant read on directory dp to zzr;');
    expect(await as('zzr/zzr', open_('w'))).toContain('ORA-29289: directory access denied');
  });

  it('an external table needs a directory its creator and its reader can see', async () => {
    const external = "create table zze(a number) organization external (type oracle_loader default directory dp location ('e.csv'));";
    expect(await as('zzr/zzr', external)).toContain('ORA-06564: object DP does not exist');
    expect(await sql(external.replace('directory dp', 'directory nowhere'))).toContain('ORA-06564: object NOWHERE does not exist');
  });
});

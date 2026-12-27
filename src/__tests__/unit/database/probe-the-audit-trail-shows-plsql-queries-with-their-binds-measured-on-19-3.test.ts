/**
 * Measured on Oracle 19.3.0.0.0 EE: what DBA_FGA_AUDIT_TRAIL keeps of the queries a PL/SQL block runs
 * (SQL_TEXT with :B1, :B2, SQL_BIND with one entry per use, a DATE as 12/24/2026 0:0:0), and when a
 * policy fires on a SELECT that returns no row: always when its condition names no column of the table,
 * never when it does; an UPDATE or a DELETE that touches no row fires neither.
 *
 * Before the change SQL_TEXT carried the values themselves, SQL_BIND was empty, and a guess that
 * matched no row left no trace under a condition. 4 cases of 5 fall without it; the one that passes
 * either way is the witness "a condition on a column needs a row", which proves that the policies of
 * the lab do fire and do filter.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const SETUP = `create user zb identified by "Zz_12345" quota unlimited on users;
grant create session to zb;
create table zb.c (n number, nom varchar2(10), carte varchar2(19), d date);
insert into zb.c values (1,'Anne','4970-10', date '2026-12-24');
insert into zb.c values (2,'Paul','4970-20', date '2026-12-25');
commit;`;
const policy = (name: string, condition: string): string => `begin
  dbms_fga.add_policy(object_schema=>'ZB', object_name=>'C', policy_name=>'${name}', audit_column=>'CARTE',
    audit_condition=>'${condition}', statement_types=>'SELECT,UPDATE,DELETE');
end;
/`;
const NOT_APPLI = "SYS_CONTEXT(''USERENV'',''SESSION_USER'') <> ''APPLI''";
const AS_ZB = 'connect zb/"Zz_12345"';
const TRAIL = `connect / as sysdba
set linesize 300 pagesize 0 feedback off`;
const LISTING = `${TRAIL}
select sql_text || '|' || sql_bind from dba_fga_audit_trail order by extended_timestamp, entryid;`;

let server: LinuxServer;

async function played(...parts: readonly string[]): Promise<string> {
  await server.executeCommand(`cat > /tmp/q.sql <<'E'\n${[SETUP, ...parts].join('\n')}\nE`);
  const output = await server.executeCommand("su - oracle -c 'sqlplus -s / as sysdba < /tmp/q.sql'");
  return output.slice(output.lastIndexOf('Connected.') + 1);
}
const lines = (output: string): string[] => output.split('\n').filter((line) => /^(?:select|update|delete)\b/i.test(line)).map((line) => line.trimEnd());

beforeEach(() => {
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'db1');
});

describe('the fine-grained trail of PL/SQL queries', () => {
  it('a guessing loop leaves one line per guess, the empty ones included', async () => {
    const trail = await played(policy('P', NOT_APPLI), AS_ZB, `declare
  trouve number;
begin
  for essai in 1..3 loop
    select count(*) into trouve from zb.c where carte like substr('354', essai, 1) || '%';
  end loop;
end;
/`, LISTING);
    expect(lines(trail)).toEqual([1, 2, 3].map((guess) => `SELECT COUNT(*) FROM ZB.C WHERE CARTE LIKE SUBSTR('354', :B1 , 1) || '%'| #1(1):${guess}`));
  });

  it('numbers, dates, nulls and a variable used twice are written as Oracle writes them', async () => {
    const trail = await played(policy('P', NOT_APPLI), AS_ZB, `declare
  trouve number; quand date := date '2026-12-24'; un number := 1.5; vide varchar2(5);
begin
  select count(carte) into trouve from zb.c where n < un and d = quand and (nom = 'Anne' or nom = vide or n < un);
end;
/`, LISTING);
    expect(lines(trail)).toEqual(["SELECT COUNT(CARTE) FROM ZB.C WHERE N < :B1 AND D = :B3 AND (NOM = 'Anne' OR NOM = :B2 OR N < :B1 )| #1(3):1.5 #2(16):12/24/2026 0:0:0 #3(0):  #4(3):1.5"]);
  });

  it('EXECUTE IMMEDIATE keeps the written text and the values of USING', async () => {
    const trail = await played(policy('P', NOT_APPLI), AS_ZB, `declare
  x varchar2(30);
begin
  execute immediate 'select max(carte) from zb.c where nom = :qui and n < :1' into x using 'Anne', 1.5;
end;
/`, LISTING);
    expect(lines(trail)).toEqual(['select max(carte) from zb.c where nom = :qui and n < :1| #1(4):Anne #2(3):1.5']);
  });

  it('the unified trail shows the same text and the same values', async () => {
    const trail = await played('create audit policy lecture actions select on zb.c;', 'audit policy lecture;', AS_ZB, `declare
  trouve number;
begin
  for victime in (select nom from zb.c where n = 1) loop
    select count(*) into trouve from zb.c where nom = victime.nom;
  end loop;
end;
/`, `${TRAIL}
select sql_text || '|' || sql_binds from unified_audit_trail where object_name = 'C' and action_name = 'SELECT' order by event_timestamp, entry_id;`);
    expect(lines(trail)).toEqual(['SELECT NOM FROM ZB.C WHERE N = 1|', 'SELECT COUNT(*) FROM ZB.C WHERE NOM = :B1 | #1(4):Anne']);
  });

  it('a condition on a column needs a row, and a change that touches no row leaves nothing (witness)', async () => {
    const trail = await played(policy('LIGNE', 'N < 5'), AS_ZB, `select carte from zb.c where n = 99;
update zb.c set carte = 'y' where n = 98;
delete from zb.c where carte = 'x';
select carte from zb.c where n = 1;`, LISTING);
    expect(lines(trail)).toEqual(['select carte from zb.c where n = 1|']);
  });
});

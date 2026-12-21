/**
 * Statement-level privileges against a real Oracle: a user holding only CREATE SESSION runs 29 statements that each need a privilege
 * (DDL in its own schema, DDL on another schema's table, instance-level DDL). Reference: Oracle Database Free 23.26.4 (PDB FREEPDB1), same
 * statements typed in SQL*Plus as that user; the expected ORA code is the one Oracle answered (ORA-01031 when the privilege is missing,
 * ORA-00942 when the other schema's table is not even visible, ORA-46401 for a traditional AUDIT).
 * Measured before the change: 20 of the 29 statements were accepted or answered otherwise (CREATE VIEW, SEQUENCE, SYNONYM, PUBLIC SYNONYM, PROCEDURE,
 * FUNCTION, PACKAGE, TRIGGER, TYPE and TABLESPACE needed no privilege at all; ALTER/TRUNCATE/ANALYZE/COMMENT/LOCK on another schema's table
 * were accepted, DROP TABLE answered ORA-01031 where Oracle hides the table with ORA-00942); 17 of the 29 fall before the fix (measured with git stash: the 16 above and CREATE DATABASE LINK with a dotted name, which did not parse). Three cases stay
 * different and are named: CREATE CLUSTER is not implemented, traditional AUDIT is 19c mixed-mode in the simulator. CREATE CONTEXT was a third one until
 * application contexts were implemented; it now answers ORA-01031 for want of CREATE ANY CONTEXT.
 * The witnesses are the cases that already passed: CREATE TABLE, USER, ROLE, PROFILE, DIRECTORY, ALTER USER, ALTER SYSTEM, CREATE MATERIALIZED VIEW.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { typed } from '../../support/sqlplusTyping';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
});

interface Case { id: number; sql: string; code: string; known?: string }

const CASES: readonly Case[] = [
  { id: 1, sql: "create table zzu.a (id number);", code: 'ORA-01031' },
  { id: 2, sql: "create view zzu.v as select 1 x from dual;", code: 'ORA-01031' },
  { id: 3, sql: "create sequence zzu.sq;", code: 'ORA-01031' },
  { id: 4, sql: "create synonym zzu.sy for zzo.t1;", code: 'ORA-01031' },
  { id: 5, sql: "create procedure zzu.p as begin null; end;", code: 'ORA-01031' },
  { id: 6, sql: "create function zzu.f return number as begin return 1; end;", code: 'ORA-01031' },
  { id: 7, sql: "create package zzu.pk as procedure p; end;", code: 'ORA-01031' },
  { id: 8, sql: "create trigger zzu.tr before insert on zzo.t1 begin null; end;", code: 'ORA-01031' },
  { id: 9, sql: "create type zzu.ty as object (x number);", code: 'ORA-01031' },
  { id: 10, sql: "create index zzu.ix on zzo.t1 (id);", code: 'ORA-00942' },
  { id: 11, sql: "create materialized view zzu.mv as select 1 x from dual;", code: 'ORA-01031' },
  { id: 12, sql: "create database link zzu.dl connect to a identified by b using 'x';", code: 'ORA-01031' },
  { id: 13, sql: "create public synonym zzpubsyn for zzo.t1;", code: 'ORA-01031' },
  { id: 14, sql: "create cluster zzu.cl (id number);", code: 'ORA-01031', known: "CREATE CLUSTER is not implemented (ORA-00900 from the parser)" },
  { id: 15, sql: "create role zzrx;", code: 'ORA-01031' },
  { id: 16, sql: "create user zzx identified by \"Zzx_pass_123\";", code: 'ORA-01031' },
  { id: 17, sql: "create profile zzpx limit sessions_per_user 1;", code: 'ORA-01031' },
  { id: 18, sql: "create tablespace zztsx datafile '/tmp/zztsx.dbf' size 1m;", code: 'ORA-01031' },
  { id: 19, sql: "create directory zzdirx as '/tmp';", code: 'ORA-01031' },
  { id: 20, sql: "create context zzctx using zzu.p;", code: 'ORA-01031' },
  { id: 21, sql: "drop table zzo.t1;", code: 'ORA-00942' },
  { id: 22, sql: "alter table zzo.t1 add (c number);", code: 'ORA-00942' },
  { id: 23, sql: "truncate table zzo.t1;", code: 'ORA-00942' },
  { id: 24, sql: "alter user zzo identified by \"Zzo_pass_123\";", code: 'ORA-01031' },
  { id: 25, sql: "alter system flush shared_pool;", code: 'ORA-01031' },
  { id: 27, sql: "analyze table zzo.t1 compute statistics;", code: 'ORA-00942' },
  { id: 28, sql: "comment on table zzo.t1 is 'x';", code: 'ORA-00942' },
  { id: 29, sql: "lock table zzo.t1 in share mode;", code: 'ORA-00942' },
  { id: 30, sql: "audit select on zzo.t1;", code: 'ORA-46401', known: "the reference runs unified auditing only: traditional AUDIT answers ORA-46401" },
];

const sysdba = (name: string) => SqlPlusSubShell.create(new LinuxServer('linux-server', name, 100, 100), ['/', 'as', 'sysdba']).subShell;
const run = (sh: ReturnType<typeof sysdba>, sql: string): string => typed(sh, sql);

function lab(name: string) {
  const sh = sysdba(name);
  run(sh, 'CREATE USER zzu IDENTIFIED BY "Aa1234";');
  run(sh, 'GRANT CREATE SESSION TO zzu;');
  run(sh, 'CREATE USER zzo IDENTIFIED BY "Aa1234";');
  run(sh, 'GRANT CREATE SESSION, CREATE TABLE, UNLIMITED TABLESPACE TO zzo;');
  run(sh, 'CREATE TABLE zzo.t1 (id NUMBER);');
  run(sh, 'CONNECT zzu/Aa1234');
  return sh;
}

describe('statement privileges against a real Oracle', () => {
  for (const c of CASES) {
    const title = `#${c.id} ${c.sql.slice(0, 70)}`;
    if (c.known) {
      it(`${title} (known difference: ${c.known})`, () => {
        const sh = lab(`sp-${c.id}`);
        const out = run(sh, c.sql.endsWith(';') ? c.sql : `${c.sql};`);
        expect(out).not.toContain(c.code);
        sh.dispose();
      });
    } else {
      it(title, () => {
        const sh = lab(`sp-${c.id}`);
        const out = run(sh, c.sql.endsWith(';') ? c.sql : `${c.sql};`);
        expect(out).toContain(c.code);
        sh.dispose();
      });
    }
  }
});

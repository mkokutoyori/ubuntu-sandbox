/*
 * Measured on Oracle 19c EE 19.9 (q70/q71): DBMS_METADATA.GET_DDL of TABLE (tab-separated columns, NOT NULL ENABLE, constraints
 * ordered CHECK/PRIMARY KEY/UNIQUE/FOREIGN KEY with USING INDEX, SEGMENT CREATION DEFERRED|IMMEDIATE, PCTFREE/PCTUSED, COMPRESS
 * BASIC, TABLESPACE, SECUREFILE LOB clause, GLOBAL TEMPORARY), INDEX (PCTFREE ... COMPUTE STATISTICS), VIEW (column list, text
 * as typed), SEQUENCE (two-space separators, NOKEEP NOSCALE GLOBAL) and SYNONYM. Tables with identity columns, partitions or
 * IOT keep the old rendering. Before the fix 7 of 8 cases fail; the witness is the missing-object error.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);


const ddl = async (setup: string[], call: string) => (await sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table, create view, create sequence, create synonym to c##z_t;', 'connect c##z_t/x', 'set long 5000', ...setup, call)).replace(/\t/g, '<T>');

describe('GET_DDL of schema objects against 19c', () => {
  it('unknown table (witness)', async () => {
    expect(await ddl([], "select dbms_metadata.get_ddl('TABLE','NOPE') from dual;")).toContain('ORA-31603');
  });
  it('table with a CLOB and constraints before any row', async () => {
    const out = await ddl(['create table t (id number primary key, c clob, v varchar2(5) default \'ab\' not null, ts timestamp, n number(*,2), cc char(3 char));'], "select dbms_metadata.get_ddl('TABLE','T') from dual;");
    expect(out).toContain('  CREATE TABLE "C##Z_T"."T"\n   (<T>"ID" NUMBER,\n<T>"C" CLOB,\n<T>"V" VARCHAR2(5) DEFAULT \'ab\' NOT NULL ENABLE,\n<T>"TS" TIMESTAMP (6),\n<T>"N" NUMBER(*,2),\n<T>"CC" CHAR(3 CHAR),\n<T> PRIMARY KEY ("ID")\n  USING INDEX PCTFREE 10 INITRANS 2 MAXTRANS 255\n  TABLESPACE "USERS"  ENABLE\n   ) SEGMENT CREATION DEFERRED\n  PCTFREE 10 PCTUSED 40 INITRANS 1 MAXTRANS 255\n NOCOMPRESS LOGGING\n  TABLESPACE "USERS"\n LOB ("C") STORE AS SECUREFILE (\n  TABLESPACE "USERS" ENABLE STORAGE IN ROW CHUNK 8192\n  NOCACHE LOGGING  NOCOMPRESS  KEEP_DUPLICATES )');
  });
  it('named constraints come after their type rank, compress is BASIC', async () => {
    const out = await ddl(['create table t3 (a number constraint pk3 primary key, b number constraint nn3 not null, c number constraint fk3 references t3(a) on delete cascade, constraint ck3 check (b>0) disable) compress;'], "select dbms_metadata.get_ddl('TABLE','T3') from dual;");
    expect(out).toContain('<T>"B" NUMBER CONSTRAINT "NN3" NOT NULL ENABLE,');
    expect(out.indexOf('CONSTRAINT "CK3" CHECK (b>0) DISABLE')).toBeLessThan(out.indexOf('CONSTRAINT "PK3" PRIMARY KEY'));
    expect(out.indexOf('CONSTRAINT "PK3" PRIMARY KEY')).toBeLessThan(out.indexOf('CONSTRAINT "FK3" FOREIGN KEY'));
    expect(out).toContain('  PCTFREE 0 PCTUSED 40 INITRANS 1 MAXTRANS 255\n COMPRESS BASIC LOGGING');
  });
  it('global temporary table', async () => {
    const out = await ddl(['create global temporary table gt (a number) on commit preserve rows;'], "select dbms_metadata.get_ddl('TABLE','GT') from dual;");
    expect(out).toContain('  CREATE GLOBAL TEMPORARY TABLE "C##Z_T"."GT"\n   (<T>"A" NUMBER\n   ) ON COMMIT PRESERVE ROWS');
  });
  it('index', async () => {
    const out = await ddl(['create table t (v varchar2(5), c number);', 'create index ti on t(v desc, c);'], "select dbms_metadata.get_ddl('INDEX','TI') from dual;");
    expect(out).toContain('  CREATE INDEX "C##Z_T"."TI" ON "C##Z_T"."T" ("V" DESC, "C")\n  PCTFREE 10 INITRANS 2 MAXTRANS 255 COMPUTE STATISTICS\n  TABLESPACE "USERS"');
  });
  it('view', async () => {
    const out = await ddl(['create table t (id number, v varchar2(5));', 'create view vw as select id, v from t with read only;'], "select dbms_metadata.get_ddl('VIEW','VW') from dual;");
    expect(out).toContain('  CREATE OR REPLACE FORCE EDITIONABLE VIEW "C##Z_T"."VW" ("ID", "V") AS\n  select id, v from t with read only');
  });
  it('sequence', async () => {
    const out = await ddl(['create sequence s2 start with 5 increment by -1 minvalue -10 maxvalue 10 nocache order nocycle;'], "select dbms_metadata.get_ddl('SEQUENCE','S2') from dual;");
    expect(out.replace(/\n/g, '')).toContain('CREATE SEQUENCE  "C##Z_T"."S2"  MINVALUE -10 MAXVALUE 10 INCREMENT BY -1 START WITH 5 NOCACHE  ORDER  NOCYCLE  NOKEEP  NOSCALE  GLOBAL');
  });
  it('synonym', async () => {
    const out = await ddl(['create table t (a number);', 'create synonym sy for t;'], "select dbms_metadata.get_ddl('SYNONYM','SY') from dual;");
    expect(out).toContain('  CREATE OR REPLACE EDITIONABLE SYNONYM "C##Z_T"."SY" FOR "C##Z_T"."T"\n');
  });
});

/*
 * Measured on Oracle 19c EE 19.9: DBMS_METADATA.GET_DDL of a stored unit keeps the text typed after the name and prefixes
 * CREATE OR REPLACE EDITIONABLE <KIND> "OWNER"."NAME" (NONEDITIONABLE for SYS), starts with a newline, PACKAGE returns
 * specification then body, TRIGGER ends with ALTER TRIGGER ... ENABLE, TYPE has a source; ALTER PACKAGE ... COMPILE SPECIFICATION leaves the body
 * INVALID; CALL of an invalid procedure is ORA-06575 with the caret under the name.
 * Before the fix 5 of 6 cases fail; the witness is the package specification status, which passes either way.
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


const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table, create procedure, create type, create trigger to c##z_t;', 'connect c##z_t/x', 'set long 5000', ...lines);

describe('stored unit metadata against 19c', () => {
  it('package specification stays valid (witness)', async () => {
    const out = await lab('create or replace package pk is procedure a; end;', '/', "select status from user_objects where object_name='PK';");
    expect(out).toContain('VALID');
  });
  it('GET_DDL of a procedure', async () => {
    const out = await lab('create or replace procedure p is begin null; end;', '/', "select dbms_metadata.get_ddl('PROCEDURE','P') d from dual;");
    expect(out).toContain('  CREATE OR REPLACE EDITIONABLE PROCEDURE "C##Z_T"."P" is begin null; end;');
  });
  it('GET_DDL of a package returns specification then body', async () => {
    const out = await lab('create or replace package pk is procedure a; end;', '/', 'create or replace package body pk is procedure a is begin null; end; end;', '/', "select dbms_metadata.get_ddl('PACKAGE','PK') from dual;");
    expect(out).toContain('  CREATE OR REPLACE EDITIONABLE PACKAGE "C##Z_T"."PK" is procedure a; end;\nCREATE OR REPLACE EDITIONABLE PACKAGE BODY "C##Z_T"."PK"');
  });
  it('GET_DDL of a trigger and a type', async () => {
    const out = await lab('create table t (id number);', 'create or replace trigger tg before insert on t for each row begin null; end;', '/', 'create type ty as object (a number);', '/', "select dbms_metadata.get_ddl('TRIGGER','TG') from dual;", "select dbms_metadata.get_ddl('TYPE','TY') from dual;");
    expect(out).toContain('  CREATE OR REPLACE EDITIONABLE TRIGGER "C##Z_T"."TG" before insert on t for eac\nh row begin null; end;\nALTER TRIGGER "C##Z_T"."TG" ENABLE');
    expect(out).toContain('  CREATE OR REPLACE EDITIONABLE TYPE "C##Z_T"."TY" as object (a number);');
  });
  it('compile specification invalidates the body', async () => {
    const out = await lab('create or replace package pk is procedure a; end;', '/', 'create or replace package body pk is procedure a is begin null; end; end;', '/', 'alter package pk compile specification;', "select object_type, status from user_objects where object_name='PK' order by 1;");
    expect(out).toMatch(/PACKAGE BODY\s+INVALID/);
  });
  it('CALL of an invalid procedure', async () => {
    const out = await lab('create or replace procedure p2 is begin undefined_proc; end;', '/', 'call p2();');
    expect(out).toContain('ORA-06575: Package or function P2 is in an invalid state');
  });
});

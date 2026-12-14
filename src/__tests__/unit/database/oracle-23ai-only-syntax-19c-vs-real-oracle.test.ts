/*
 * Measured on Oracle 19c EE 19.9 (q133-q138): the 23ai-only syntax is refused. SELECT without FROM is ORA-00923,
 * CREATE TABLE IF [NOT] EXISTS and CREATE OR REPLACE TABLE are ORA-00922 (a keyword of the table clause such as
 * TABLESPACE is ORA-00906), DROP TABLE IF EXISTS is ORA-00933 and a BOOLEAN column is ORA-00902 under the type name.
 * JSON_SERIALIZE exists on 19c: compact by default, PRETTY layout, RETURNING VARCHAR2(n) truncates, an invalid or
 * scalar document gives NULL. Before the fix 8 of 11 fail; the witnesses are a SELECT with FROM with a plain CREATE
 * TABLE / DROP TABLE, the TABLESPACE case (906 either way) and a JSON_SERIALIZE case that passes either way.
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
const lab = (...lines: string[]) => sql('create user c##z_f identified by x quota unlimited on users;', 'grant create session, create table, create view to c##z_f;', 'connect c##z_f/x', ...lines);

describe('23ai-only syntax on 19c', () => {
  it('witness: a SELECT with FROM, a plain CREATE TABLE and DROP TABLE work', async () => {
    const out = await lab('select 1 x from dual;', 'create table t (a number);', 'drop table t;');
    expect(out).toContain('Table created.');
    expect(out).toContain('Table dropped.');
  });
  it('SELECT without FROM is ORA-00923', async () => {
    expect(await lab('select 1+1;')).toContain('ORA-00923: FROM keyword not found where expected');
    expect(await lab('select 1 where 1=1;')).toContain('ORA-00923: FROM keyword not found where expected');
  });
  it('CREATE TABLE IF NOT EXISTS is ORA-00922', async () => {
    expect(await lab('create table if not exists t (a number);')).toContain('ORA-00922: missing or invalid option');
    expect(await lab('create table t if not exists (a number);')).toContain('ORA-00922: missing or invalid option');
  });
  it('a keyword of the table clause after the name is ORA-00906', async () => {
    expect(await lab('create table t tablespace users;')).toContain('ORA-00906: missing left parenthesis');
  });
  it('CREATE OR REPLACE TABLE is ORA-00922', async () => {
    expect(await lab('create or replace table t (a number);')).toContain('ORA-00922: missing or invalid option');
  });
  it('DROP TABLE IF EXISTS is ORA-00933', async () => {
    expect(await lab('drop table if exists t;')).toContain('ORA-00933: SQL command not properly ended');
  });
  it('a BOOLEAN column is ORA-00902', async () => {
    expect(await lab('create table t (a number, b boolean);')).toContain('ORA-00902: invalid datatype');
  });
});

describe('JSON_SERIALIZE', () => {
  it('compacts the document and keeps the number text and the duplicate keys', async () => {
    expect(await lab(`select json_serialize('{ "a" : 1.0, "a":2, "b":[1, 2e0, true] }') from dual;`)).toContain('{"a":1.0,"a":2,"b":[1,2E0,true]}');
  });
  it('PRETTY puts an object or an array value under its key', async () => {
    expect(await lab(`select json_serialize('{"a":1,"b":[1,2],"e":{}}' pretty) from dual;`)).toContain('{\n  "a" : 1,\n  "b" :\n  [\n    1,\n    2\n  ],\n  "e" :\n  {\n  }\n}');
  });
  it('RETURNING VARCHAR2(n) truncates', async () => {
    expect(await lab(`select json_serialize('{"a":1}' returning varchar2(3)) from dual;`)).toMatch(/^\{"a$/m);
  });
  it('an invalid document gives NULL, and ERROR ON ERROR raises ORA-40441', async () => {
    expect(await lab(`select json_serialize('abc') from dual;`)).not.toContain('ORA-');
    expect(await lab(`select json_serialize('abc' error on error) from dual;`)).toContain('ORA-40441: JSON syntax error');
  });
});

/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-type-evolution holds what was typed at SQL*Plus and what the real server answered.
 * types-in-error: CREATE TYPE that does not compile, USER_ERRORS, incomplete types, recompilation on use; alterations and refused-alterations: ALTER TYPE and its refusals
 * (ORA-22312, ORA-22324, ORA-06545, ORA-02311), ORA-22337 in a session that already fetched the type; types-in-tables: rows, hidden columns, indexes and GET_DDL after the change;
 * versions: DBA_TYPE_VERSIONS and the $VSN_n rows of DBA_OBJECTS.
 *
 * Discriminated with `git stash` on src/database: 8 of 9 cases fail before. The one that passes either way is the WITNESS (a type that never changes through the same export and import).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-type-evolution');

const EVOLVED = `set feedback off heading off lines 100
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create type to zcu;
grant read, write on directory data_pump_dir to zcu;
connect zcu/Zcu_12345
create type o as object (n number);
/
create table t (k number, x o);
insert into t values (1, o(5));
create type a_later as object (z number);
/
alter type o add attribute (l a_later, c varchar2(5)) cascade;
create type broken as table of nosuch;
/
commit;`;

const READING = `set feedback off heading off lines 100
select x from zcu.t;
insert into zcu.t values (2, zcu.o(6, zcu.a_later(7), 'abc'));
select t.x.l.z from zcu.t t where k = 2;
select attributes from dba_types where owner = 'ZCU' and type_name = 'O';
select status from dba_objects where owner = 'ZCU' and object_name = 'BROKEN';
select count(*) from dba_objects where owner = 'ZCU' and object_name = 'O';`;

const READ = ['O(5, NULL, NULL)', '7', '3', 'INVALID', '2'];

let server: LinuxServer;

const sqlplusOn = async (machine: LinuxServer, script: string): Promise<string[]> =>
  String(await machine.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines.map(line => line.replace(/SYS_C\d+/g, 'SYS_C#').replace(/\s+/g, ' ').trim()).filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('types that change', () => {
  it.each(['types-in-error', 'alterations', 'refused-alterations', 'types-in-tables', 'versions'])('%s.sql gets the lines of the real 19.3', async (name) => {
    expect(comparable(await sqlplusOn(server, captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });

  it('a crash and its recovery keep the evolved type and its rows', async () => {
    await sqlplusOn(server, EVOLVED);
    await sqlplusOn(server, 'shutdown abort\nstartup');
    expect(comparable(await sqlplusOn(server, READING))).toEqual(READ);
  });

  it('an exported topology replays the alterations, and the type that never compiled stays invalid', async () => {
    await sqlplusOn(server, EVOLVED);
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), [])));
    const restored = [...(await importTopology(saved)).deviceInstances.values()][0] as LinuxServer;
    expect(comparable(await sqlplusOn(restored, READING))).toEqual(READ);
  });

  it('Data Pump carries the alterations through REMAP_SCHEMA', async () => {
    await sqlplusOn(server, EVOLVED);
    await server.executeCommand('su - oracle -c "expdp zcu/Zcu_12345 schemas=zcu dumpfile=z.dmp directory=data_pump_dir"');
    await sqlplusOn(server, 'create user zcv identified by "Zcv_12345" default tablespace users quota unlimited on users;');
    await server.executeCommand(`su - oracle -c "impdp \\"/ as sysdba\\" dumpfile=z.dmp directory=data_pump_dir remap_schema=zcu:zcv"`);
    expect(comparable(await sqlplusOn(server, READING.replace(/zcu/g, 'zcv').replace(/ZCU/g, 'ZCV')))).toEqual(READ);
  });

  it('WITNESS: a type that never changes goes through the same export and import', async () => {
    await sqlplusOn(server, 'create type system.zo as object (n number);\n/\ncreate table system.zt (x system.zo);\ninsert into system.zt values (system.zo(5));\ncommit;');
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), [])));
    const restored = [...(await importTopology(saved)).deviceInstances.values()][0] as LinuxServer;
    expect(comparable(await sqlplusOn(restored, 'set heading off feedback off\nselect x from system.zt;'))).toEqual(['ZO(5)']);
  });
});

/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-nested-columns holds what was typed at SQL*Plus and what the real server answered.
 * declaration: NESTED TABLE ... STORE AS, its refusals, DBA_NESTED_TABLES, DBA_NESTED_TABLE_COLS and the other dictionary views; rows-of-a-nested-table: DML through TABLE(subquery);
 * attributes-of-objects: columns, indexes and UPDATE of attributes; lengths-of-varrays: DATA_LENGTH and the LOB of a large VARRAY; plsql-and-recyclebin: PL/SQL, DROP, FLASHBACK ... TO BEFORE DROP;
 * definitions: DBMS_METADATA; dependencies-of-types and replaced-types: DBA_DEPENDENCIES, ORA-02303, ORA-22866, ORA-04063; dates-in-objects: the session date format on an attribute.
 * The lines of Data Pump come from expdp on the same server; its sizes in KB are not compared.
 *
 * precision-of-elements came later (a number too large for an element: ORA-01438 when it is stored in a nested table, ORA-22814 elsewhere) and fails at the commit that precedes it.
 *
 * Discriminated in a worktree at the previous commit: 12 of 13 cases fail before. The one that passes either way is the WITNESS (a table of scalar columns through the same export and import).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-nested-columns');

const SCHEMA = `set feedback off heading off lines 100
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create type to zcu;
grant read, write on directory data_pump_dir to zcu;
connect zcu/Zcu_12345
create type nt as table of number(3);
/
create type ob as object (id number, tags nt, d date);
/
create table c (id number primary key, n nt, x ob) nested table n store as c_n nested table x.tags store as c_t;
create index c_ni on c_n (column_value);
insert into c values (1, nt(1, 2), ob(5, nt(6), date '2020-01-02'));
insert into c values (2, nt(), null);
commit;`;

const READING = `set feedback off heading off lines 100
select n from zcu.c order by id;
select t.x.d + 1 from zcu.c t where id = 1;
insert into table(select n from zcu.c where id = 1) values (3);
select cardinality(n) from zcu.c where id = 1;
select table_name || ' ' || parent_table_column from dba_nested_tables where owner = 'ZCU' order by 1;
select table_name from dba_indexes where index_name = 'C_NI';`;

const READ = ['NT(1, 2)', 'NT()', '03-JAN-20', '3', 'C_N N', 'C_T "X"."TAGS"', 'C_N'];

let server: LinuxServer;

const sqlplusOn = async (machine: LinuxServer, script: string): Promise<string[]> =>
  String(await machine.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const generatedNames = (line: string): string => line.replace(/SYS_(C|FK|LOB|IOT_TOP_)\d+/g, 'SYS_$1#').replace(/BIN\$[\w+/]+==\$0/g, 'BIN$#');
const comparable = (lines: readonly string[]): string[] => lines.map(line => generatedNames(line).replace(/\s+/g, ' ').trim()).filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('columns of user types and their storage', () => {
  it.each([
    'precision-of-elements',
    'declaration', 'rows-of-a-nested-table', 'attributes-of-objects', 'lengths-of-varrays', 'plsql-and-recyclebin',
    'definitions', 'dependencies-of-types', 'replaced-types', 'dates-in-objects',
  ])('%s.sql gets the lines of the real 19.3', async (name) => {
    expect(comparable(await sqlplusOn(server, captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });

  it('a crash and its recovery keep the collections', async () => {
    await sqlplusOn(server, SCHEMA);
    await sqlplusOn(server, 'shutdown abort\nstartup');
    expect(comparable(await sqlplusOn(server, READING))).toEqual(READ);
  });

  it('an exported topology brings the types, the rows and the storage tables back', async () => {
    await sqlplusOn(server, SCHEMA);
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), [])));
    const restored = [...(await importTopology(saved)).deviceInstances.values()][0] as LinuxServer;
    expect(comparable(await sqlplusOn(restored, READING))).toEqual(READ);
  });

  it('Data Pump unloads a storage table under its own name and follows REMAP_SCHEMA', async () => {
    await sqlplusOn(server, SCHEMA);
    const exported = String(await server.executeCommand('su - oracle -c "expdp zcu/Zcu_12345 schemas=zcu dumpfile=z.dmp directory=data_pump_dir"'));
    expect(comparable(exported.split('\n').filter(line => line.startsWith('. . '))).map(line => line.replace(/ [\d.]+ KB/, ''))).toEqual([
      '. . exported "ZCU"."C" 2 rows', '. . exported "ZCU"."C_T" 1 rows', '. . exported "ZCU"."C_N" 2 rows',
    ]);
    await sqlplusOn(server, 'create user zcv identified by "Zcv_12345" default tablespace users quota unlimited on users;');
    await server.executeCommand('su - oracle -c "impdp zcu/Zcu_12345 dumpfile=z.dmp directory=data_pump_dir remap_schema=zcu:zcv"');
    await server.executeCommand(`su - oracle -c "impdp \\"/ as sysdba\\" dumpfile=z.dmp directory=data_pump_dir remap_schema=zcu:zcv table_exists_action=replace"`);
    expect(comparable(await sqlplusOn(server, READING.replace(/zcu/g, 'zcv').replace(/ZCU/g, 'ZCV').replace(/^select table_name from dba_indexes.*$/m, '')))).toEqual(READ.slice(0, -1));
  });

  it('WITNESS: a table of scalar columns goes through the same export and import', async () => {
    await sqlplusOn(server, 'create table system.zt (a number);\ninsert into system.zt values (7);\ncommit;');
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), [])));
    const restored = [...(await importTopology(saved)).deviceInstances.values()][0] as LinuxServer;
    expect(comparable(await sqlplusOn(restored, 'set heading off feedback off\nselect a from system.zt;'))).toEqual(['7']);
  });
});

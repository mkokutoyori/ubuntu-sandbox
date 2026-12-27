/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-clusters holds what was typed at SQL*Plus and what the real server answered: CREATE, ALTER, TRUNCATE and DROP CLUSTER (index and
 * hash clusters, HASH IS, SORT, SINGLE TABLE), the cluster index and ORA-02032 while it is missing, clustered tables and what they refuse, ANALYZE CLUSTER, privileges, DBA_CLUSTERS and its sisters,
 * DBMS_METADATA texts, Data Pump, the PARALLEL clause, ORGANIZATION INDEX without a primary key, and PCT_USED / FREELISTS of segments in a manually managed tablespace.
 *
 * Discriminated in a worktree at the previous commit: 19 of 20 cases fail before. The one that passes either way is the WITNESS (a table that is in no cluster).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-clusters');

let server: LinuxServer;

const sqlplusOn = async (machine: LinuxServer, script: string): Promise<string[]> =>
  String(await machine.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines.map(line => line.replace(/\s+/g, ' ').trim()).filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('the statements answered by the real 19.3', () => {
  it.each(readdirSync(CAPTURES).filter(file => file.endsWith('.sql')).map(file => file.slice(0, -4)))('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplusOn(server, captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

describe('a saved topology', () => {
  it('brings the cluster, its index and its tables back', async () => {
    await sqlplusOn(server, `create cluster system.zcl (d number(4)) size 512;
create index system.zcli on cluster system.zcl;
create cluster system.zsorted (a number(5), b number(5) sort) hashkeys 11 size 100;
create table system.zt (d number(4)) cluster system.zcl (d);
insert into system.zt values (7);
commit;`);
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), [])));
    const restored = [...(await importTopology(saved)).deviceInstances.values()][0] as LinuxServer;
    const lines = await sqlplusOn(restored, `set heading off feedback off
select cluster_name || ' ' || cluster_type || ' ' || key_size || ' ' || hashkeys from dba_clusters where owner = 'SYSTEM' order by 1;
select clu_column_name || ' ' || table_name from dba_clu_columns where owner = 'SYSTEM';
select index_type || ' ' || status from dba_indexes where index_name = 'ZCLI';
insert into system.zt values (8);
select count(*) from system.zt;`);
    expect(comparable(lines)).toEqual(['ZCL INDEX 512 0', 'ZSORTED HASH 100 11', 'D ZT', 'CLUSTER VALID', '2']);
  });
});

const DATA_PUMP_SETUP = `create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
create user zcw identified by "Zcu_12345" default tablespace users quota unlimited on users;
create cluster zcu.zcl (d number(4)) size 512;
create index zcu.zcli on cluster zcu.zcl;
create cluster zcu.zch (d number(4)) hashkeys 5 size 300;
create table zcu.zt (d number(4)) cluster zcu.zcl (d);
create sequence zcu.zseq;
create synonym zcu.zsyn for zcu.zt;
create type zcu.zty as object (a number);
/
create or replace directory zdp as '/tmp/dp7';`;

describe('Data Pump', () => {
  const dataPump = async (command: string): Promise<string[]> => {
    const text = String(await server.executeCommand(`su - oracle -c '${command.replace('"/ as sysdba"', '\\"/ as sysdba\\"')}'`));
    return comparable(text.split('\n')).filter(line => /^(?:Processing|ORA-|CREATE TABLE|Failing|\. \.)/.test(line));
  };

  beforeEach(async () => {
    await sqlplusOn(server, DATA_PUMP_SETUP);
    await server.executeCommand('mkdir -p /tmp/dp7 && chown oracle:oinstall /tmp/dp7');
  });

  it('exports the clusters before the tables, and imports them into another schema', async () => {
    await sqlplusOn(server, 'insert into zcu.zt values (7);\ncommit;');
    const exported = await dataPump('expdp "/ as sysdba" schemas=zcu directory=zdp dumpfile=zcu.dmp logfile=zcu.log');
    expect(exported).toEqual([
      'TABLE/TABLE_DATA', 'TABLE/STATISTICS/TABLE_STATISTICS', 'STATISTICS/MARKER', 'USER', 'DEFAULT_ROLE', 'TABLESPACE_QUOTA', 'PRE_SCHEMA/PROCACT_SCHEMA', 'SYNONYM/SYNONYM', 'TYPE/TYPE_SPEC',
      'SEQUENCE/SEQUENCE', 'CLUSTER/CLUSTER', 'CLUSTER/INDEX', 'TABLE/TABLE',
    ].map(path => `Processing object type SCHEMA_EXPORT/${path}`).concat(expect.stringMatching(/^\. \. exported "ZCU"\."ZT" .* 1 rows$/)));
    await dataPump('impdp "/ as sysdba" remap_schema=zcu:zcv directory=zdp dumpfile=zcu.dmp logfile=zi.log');
    const lines = await sqlplusOn(server, `set heading off feedback off
select object_name || ' ' || object_type from dba_objects where owner = 'ZCV' and object_name in ('ZCL', 'ZCLI', 'ZCH', 'ZT') order by 1;
select cluster_owner || '.' || cluster_name from dba_tables where owner = 'ZCV';
select d from zcv.zt;`);
    expect(comparable(lines)).toEqual(['ZCH CLUSTER', 'ZCL CLUSTER', 'ZCLI INDEX', 'ZT TABLE', 'ZCV.ZCL', '7']);
  });

  it('skips clusters that already exist, and their index with them', async () => {
    await dataPump('expdp "/ as sysdba" schemas=zcu directory=zdp dumpfile=zcu.dmp logfile=zcu.log');
    const lines = await dataPump('impdp "/ as sysdba" schemas=zcu directory=zdp dumpfile=zcu.dmp logfile=zi.log');
    expect(lines.filter(line => /CLUSTER|ZCLI/.test(line))).toEqual([
      'Processing object type SCHEMA_EXPORT/CLUSTER/CLUSTER',
      'ORA-31684: Object type CLUSTER:"ZCU"."ZCH" already exists',
      'ORA-31684: Object type CLUSTER:"ZCU"."ZCL" already exists',
      'Processing object type SCHEMA_EXPORT/CLUSTER/INDEX',
      'ORA-39111: Dependent object type INDEX:"ZCU"."ZCLI" skipped, base object type CLUSTER:"ZCU"."ZCL" already exists',
    ]);
  });

  it('a table exported alone does not find its cluster in the other schema', async () => {
    await dataPump('expdp "/ as sysdba" tables=zcu.zt directory=zdp dumpfile=zt.dmp logfile=zt.log');
    const lines = await dataPump('impdp "/ as sysdba" remap_schema=zcu:zcw directory=zdp dumpfile=zt.dmp logfile=zti.log');
    expect(lines.filter(line => !line.startsWith('Processing'))).toEqual([
      'ORA-39083: Object type TABLE:"ZCW"."ZT" failed to create with error:', 'ORA-00943: cluster does not exist', 'Failing sql is:',
      'CREATE TABLE "ZCW"."ZT" ("D" NUMBER(4,0)) CLUSTER "ZCW"."ZCL" ("D")',
    ]);
  });
});

describe('outside any cluster', () => {
  it('WITNESS: an ordinary table has no cluster and needs no cluster index', async () => {
    const lines = await sqlplusOn(server, `create table system.zplain (d number(4));
insert into system.zplain values (1);
set heading off feedback off
select nvl(cluster_name, 'none') || ' ' || pct_free from dba_tables where table_name = 'ZPLAIN';`);
    expect(comparable(lines)).toEqual(['Table created.', '1 row created.', 'none 10']);
  });
});

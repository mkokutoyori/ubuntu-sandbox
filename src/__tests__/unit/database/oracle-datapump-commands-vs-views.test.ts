/**
 * Coherence of Data Pump with the dictionary and the host, measured on Oracle Database Free 23.26.4 (docker) with expdp/impdp run on the real database and on the simulator: SYSTEM
 * (role DBA) was refused ORA-29289 on DATA_PUMP_DIR because the DBA role did not inherit EXP_FULL_DATABASE/IMP_FULL_DATABASE and those roles held no READ/WRITE on the directory; the
 * job was named after the exported schema (and "HR" by default) instead of the connecting user; expdp with no SCHEMAS exported HR instead of the connecting user's schema; the dump
 * and log files belonged to root instead of oracle; impdp ignored SCHEMAS/TABLES and could not create the remapped target user (real impdp does, from the USER metadata of the dump,
 * when the importer holds CREATE USER); DBA_DATAPUMP_JOBS did not exist (no row once the job is done). Discrimination (git stash of the tracked sources, 8 cases): 7 fall before the fix; the witness is the refusal of a user holding no access to the directory, worded ORA-39087 since 19c was measured (probe-oracle-data-pump-measured-on-19c).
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
const DPDUMP = '/u01/app/oracle/admin/ORCL/dpdump';

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nSET PAGESIZE 1000\n${lines.join('\n')}\nEXIT\nEOF`);
const sh = (command: string) => server.executeCommand(command);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const lab = () => sql('CREATE USER zqp IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;', 'GRANT CREATE SESSION, CREATE TABLE TO zqp;', 'CREATE TABLE zqp.t (a NUMBER PRIMARY KEY, b VARCHAR2(10));', "INSERT INTO zqp.t VALUES (1, 'one');", "INSERT INTO zqp.t VALUES (2, 'two');", 'COMMIT;');

describe('directory access of DBA', () => {
  it('DBA inherits the export and import roles, which hold READ and WRITE on DATA_PUMP_DIR', async () => {
    expect(flat(await sql("SELECT granted_role FROM dba_role_privs WHERE grantee = 'DBA' AND granted_role LIKE '%FULL_DATABASE' ORDER BY 1;"))).toMatch(/DATAPUMP_EXP_FULL_DATABASE DATAPUMP_IMP_FULL_DATABASE EXP_FULL_DATABASE IMP_FULL_DATABASE/);
    expect(flat(await sql("SELECT grantee, privilege FROM dba_tab_privs WHERE table_name = 'DATA_PUMP_DIR' ORDER BY 1, 2;"))).toMatch(/EXP_FULL_DATABASE READ EXP_FULL_DATABASE WRITE IMP_FULL_DATABASE READ IMP_FULL_DATABASE WRITE/);
  });
});

describe('expdp', () => {
  it('SYSTEM exports a schema: job owned by the connecting user, files owned by oracle', async () => {
    await lab();
    const output = await sh('expdp system/oracle schemas=zqp directory=DATA_PUMP_DIR dumpfile=zqp.dmp logfile=zqp.log');
    expect(output).toContain('Starting "SYSTEM"."SYS_EXPORT_SCHEMA_01":');
    expect(output).toContain('. . exported "ZQP"."T"');
    expect(output).toContain('Job "SYSTEM"."SYS_EXPORT_SCHEMA_01" successfully completed');
    expect(output).not.toMatch(/19cc/);
    expect(await sh(`ls -l ${DPDUMP}`)).toMatch(/oracle\s+oinstall.*zqp\.dmp/);
  });

  it('with no SCHEMAS it exports the schema of the connecting user', async () => {
    await lab();
    await sql('GRANT READ, WRITE ON DIRECTORY data_pump_dir TO zqp;');
    const output = await sh('expdp zqp/Pw_12345 directory=DATA_PUMP_DIR dumpfile=own.dmp');
    expect(output).toContain('. . exported "ZQP"."T"');
    expect(output).not.toContain('"HR"');
  });

  it('a user without access to the directory is told that the directory does not exist (witness)', async () => {
    await lab();
    expect(await sh('expdp zqp/Pw_12345 directory=DATA_PUMP_DIR dumpfile=own.dmp')).toContain('ORA-39087: directory name DATA_PUMP_DIR is invalid');
  });
});

describe('impdp', () => {
  const exported = async () => { await lab(); await sh('expdp system/oracle schemas=zqp directory=DATA_PUMP_DIR dumpfile=zqp.dmp'); };

  it('with REMAP_SCHEMA creates the target user and its table, rows and primary key', async () => {
    await exported();
    const output = await sh('impdp system/oracle directory=DATA_PUMP_DIR dumpfile=zqp.dmp remap_schema=zqp:zqq');
    expect(output).toContain('Starting "SYSTEM"."SYS_IMPORT_FULL_01":');
    expect(output).toContain('. . imported "ZQQ"."T"');
    expect(flat(await sql("SELECT username FROM dba_users WHERE username = 'ZQQ';"))).toContain('ZQQ');
    expect(flat(await sql('SELECT COUNT(*) FROM zqq.t;'))).toMatch(/\b2\b/);
    expect(flat(await sql("SELECT constraint_type FROM dba_constraints WHERE owner = 'ZQQ' AND constraint_type = 'P';"))).toContain('P');
    expect(flat(await sql("SELECT privilege FROM dba_sys_privs WHERE grantee = 'ZQQ' ORDER BY 1;"))).toMatch(/CREATE SESSION CREATE TABLE/);
  });

  it('SCHEMAS names the mode SCHEMA and filters what is imported', async () => {
    await exported();
    await sql('CREATE USER zqq IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;');
    const output = await sh('impdp system/oracle directory=DATA_PUMP_DIR dumpfile=zqp.dmp schemas=zqp remap_schema=zqp:zqq');
    expect(output).toContain('"SYS_IMPORT_SCHEMA_01"');
    expect(output).toContain('. . imported "ZQQ"."T"');
    const absent = await sh('impdp system/oracle directory=DATA_PUMP_DIR dumpfile=zqp.dmp schemas=other');
    expect(absent).toContain('ORA-39165: Schema OTHER was not found.');
    expect(absent).not.toContain('. . imported');
  });

  it('an unprivileged importer may not remap a schema', async () => {
    await exported();
    await sql('GRANT CREATE SESSION TO zqp;', "GRANT READ, WRITE ON DIRECTORY data_pump_dir TO zqp;");
    const output = await sh('impdp zqp/Pw_12345 directory=DATA_PUMP_DIR dumpfile=zqp.dmp remap_schema=zqp:zqq');
    expect(output).toContain('ORA-39122: Unprivileged users may not perform REMAP_SCHEMA remappings.');
  });
});

describe('DBA_DATAPUMP_JOBS', () => {
  it('exists and lists nothing once the jobs are done', async () => {
    await lab();
    await sh('expdp system/oracle schemas=zqp directory=DATA_PUMP_DIR dumpfile=zqp.dmp');
    expect(await sql('SELECT owner_name, job_name FROM dba_datapump_jobs;')).toContain('no rows selected');
  });
});

describe('PARALLEL and %U (the announced 19c Enterprise Edition; Oracle Free 23.26.4 refuses PARALLEL with ORA-39094, so only the file-set rules of the Enterprise documentation apply)', () => {
  const multi = async () => {
    await lab();
    await sql('CREATE TABLE zqp.t2 (a NUMBER);', 'INSERT INTO zqp.t2 VALUES (7);', 'CREATE TABLE zqp.t3 (a NUMBER);', 'INSERT INTO zqp.t3 VALUES (8);', 'COMMIT;');
  };

  it('DUMPFILE with %U writes one file per degree of parallelism and lists them all', async () => {
    await multi();
    const output = await sh('expdp system/oracle schemas=zqp directory=DATA_PUMP_DIR dumpfile=par_%U.dmp parallel=3');
    expect(output).toContain(`${DPDUMP}/par_01.dmp`);
    expect(output).toContain(`${DPDUMP}/par_02.dmp`);
    expect(output).toContain(`${DPDUMP}/par_03.dmp`);
    expect(output).not.toContain('par_04.dmp');
    expect(await sh(`ls ${DPDUMP}`)).toMatch(/par_01\.dmp[\s\S]*par_02\.dmp[\s\S]*par_03\.dmp/);
  });

  it('impdp reads the whole file set back through the same %U pattern', async () => {
    await multi();
    await sh('expdp system/oracle schemas=zqp directory=DATA_PUMP_DIR dumpfile=par_%U.dmp parallel=3');
    const output = await sh('impdp system/oracle directory=DATA_PUMP_DIR dumpfile=par_%U.dmp remap_schema=zqp:zqr');
    for (const table of ['T', 'T2', 'T3']) expect(output).toContain(`. . imported "ZQR"."${table}"`);
    expect(flat(await sql('SELECT a FROM zqr.t2;'))).toMatch(/7/);
  });

  it('a file of the set that already exists is refused (witness: ORA-27038 names it)', async () => {
    await multi();
    await sh('expdp system/oracle schemas=zqp directory=DATA_PUMP_DIR dumpfile=par_%U.dmp parallel=2');
    expect(await sh('expdp system/oracle schemas=zqp directory=DATA_PUMP_DIR dumpfile=par_%U.dmp parallel=2')).toMatch(/ORA-27038: created file already exists/);
  });

  it('without %U the single file is the whole set', async () => {
    await multi();
    const output = await sh('expdp system/oracle schemas=zqp directory=DATA_PUMP_DIR dumpfile=one.dmp parallel=3');
    expect(output).toContain(`${DPDUMP}/one.dmp`);
    expect(output).not.toContain('one_02');
  });
});

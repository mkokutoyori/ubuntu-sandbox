/**
 * Measured on Oracle 19.3.0.0.0 EE (OPatch 12.2.0.1.17): $ORACLE_HOME/OPatch/opatch
 * version | lspatches | lspatches -id | lsinventory | apply | rollback | <unknown>, datapatch on an
 * open, mounted, read only and stopped database, DBA_REGISTRY, DBA_REGISTRY_HISTORY,
 * DBA_REGISTRY_SQLPATCH.
 *
 * Before the change neither program existed, DBA_REGISTRY_SQLPATCH was ORA-00942, DBA_REGISTRY listed
 * an APEX component and VERSION_FULL 19.0.0.0.0, and DBA_REGISTRY_HISTORY an upgrade from 18c.
 * 9 cases of 10 fall without it. The one that passes either way is the witness "a bare opatch is not
 * in the PATH", which proves that the account and its shell answer.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const OPATCH = '$ORACLE_HOME/OPatch/opatch';
const DATAPATCH = '$ORACLE_HOME/OPatch/datapatch';

let server: LinuxServer;

const asOracle = (command: string): Promise<string> => server.executeCommand(`su - oracle -c '${command}'`);
const sql = async (statement: string): Promise<string> => {
  await server.executeCommand(`cat > /tmp/q.sql <<'E'\nset pagesize 0 linesize 300 feedback off\n${statement}\nE`);
  return asOracle('sqlplus -s / as sysdba < /tmp/q.sql');
};

beforeEach(() => {
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'db1');
});

describe('the patch tools of the Oracle Home', () => {
  it('a bare opatch is not in the PATH of oracle (witness)', async () => {
    expect(await asOracle('opatch version')).toContain('opatch: command not found');
  });

  it('opatch version and lspatches answer the two patches of the 19.3 home', async () => {
    expect(await asOracle(`${OPATCH} version`)).toBe('OPatch Version: 12.2.0.1.17\n\nOPatch succeeded.');
    expect(await asOracle(`${OPATCH} lspatches`)).toBe(
      '29585399;OCW RELEASE UPDATE 19.3.0.0.0 (29585399)\n29517242;Database Release Update : 19.3.0.0.190416 (29517242)\n\nOPatch succeeded.');
  });

  it('opatch runs from its own directory too, as ./opatch', async () => {
    expect(await asOracle('cd $ORACLE_HOME/OPatch && ./opatch version')).toBe('OPatch Version: 12.2.0.1.17\n\nOPatch succeeded.');
  });

  it('lspatches -id lists the bugs a patch fixes, and refuses a patch that is not there', async () => {
    const update = await asOracle(`${OPATCH} lspatches -id 29517242`);
    expect(update).toContain('unique_patch_id:22862832');
    expect(update.match(/^bug:\d+, /gm)).toHaveLength(545);
    expect(await asOracle(`${OPATCH} lspatches -id 999; echo rc=$?`)).toMatch(/Patch ID 999 is NOT registered in Oracle Home[\s\S]*error code 1\nrc=1/);
  });

  it('lsinventory describes the home, keeps a copy and a log under cfgtoollogs', async () => {
    const inventory = await asOracle(`${OPATCH} lsinventory`);
    expect(inventory).toContain('Installed Top-level Products (1): \n\nOracle Database 19c                                                  19.0.0.0.0');
    expect(inventory).toContain('Interim patches (2) :\n\nPatch  29585399     : applied on Thu Apr 18 07:21:33 UTC 2019\nUnique Patch ID:  22840393');
    const copy = /Lsinventory Output file location : (\S+)/.exec(inventory)?.[1] ?? '';
    expect(await asOracle(`grep -c "Unique Patch ID" ${copy}`)).toBe('2');
    expect(await asOracle('grep -c lsinventory $ORACLE_HOME/cfgtoollogs/opatch/opatch_history.txt')).toBe('1');
  });

  it('an unknown command, a missing patch directory and an absent patch are refused with their codes', async () => {
    expect(await asOracle(`${OPATCH} zorglub; echo rc=$?`)).toMatch(/Unrecognized Command or Option \(zorglub\)[\s\S]*rc=14/);
    expect(await asOracle(`${OPATCH} apply /tmp/rien; echo rc=$?`)).toMatch(/ZOP-50: [\s\S]*rc=135/);
    expect(await asOracle(`${OPATCH} rollback -id 999; echo rc=$?`)).toMatch(/Patch not present in the Oracle Home[\s\S]*rc=135/);
  });

  it('datapatch compares the home and the open database, and has nothing to install', async () => {
    const run = await asOracle(`${DATAPATCH} -verbose; echo rc=$?`);
    expect(run).toMatch(/Binary registry:\n {4}19\.3\.0\.0\.0 Release_Update 190410122720: Installed\n {2}SQL registry:\n {4}Applied 19\.3\.0\.0\.0 Release_Update 190410122720 successfully on /);
    expect(run).toMatch(/No release update patches need to be installed[\s\S]*rc=0/);
    const log = /Log file for this invocation: (\S+)/.exec(run)?.[1] ?? '';
    expect(await asOracle(`grep -c "Gathering database info" ${log}`)).toBe('1');
  });

  it('datapatch refuses a stopped, a mounted and a read only database', async () => {
    await sql('shutdown immediate');
    expect(await asOracle(`${DATAPATCH}; echo rc=$?`)).toMatch(/Database connect failed with: ORA-01034: ORACLE not available\nORA-27101[\s\S]*rc=1/);
    await sql('startup mount');
    expect(await asOracle(`${DATAPATCH}; echo rc=$?`)).toMatch(/Database is MOUNTED but not OPEN\. {2}Please open[\s\S]*rc=1/);
    await sql('alter database open read only;');
    expect(await asOracle(`${DATAPATCH}; echo rc=$?`)).toMatch(/The database or instance is in read only mode[\s\S]*rc=1/);
  });

  it('DBA_REGISTRY_SQLPATCH says the same patch as opatch', async () => {
    expect(await sql("select patch_id||'|'||patch_type||'|'||action||'|'||status||'|'||target_version||'|'||description from dba_registry_sqlpatch;"))
      .toBe('29517242|RU|APPLY|SUCCESS|19.3.0.0.0|Database Release Update : 19.3.0.0.190416 (29517242)');
  });

  it('DBA_REGISTRY and its history describe a 19.3 database that was never upgraded', async () => {
    expect(await sql("select count(*)||'|'||min(version_full)||'|'||max(version_full) from dba_registry;")).toBe('15|19.3.0.0.0|19.3.0.0.0');
    expect(await sql("select comp_id||'|'||status from dba_registry where status <> 'VALID';")).toBe('RAC|OPTION OFF');
    expect(await sql("select action||'|'||version||'|'||comments from dba_registry_history;")).toBe(
      'BOOTSTRAP|19|RDBMS_19.3.0.0.0DBRU_LINUX.X64_190417\nRU_APPLY|19.0.0.0.0|Patch applied on 19.3.0.0.0: Release_Update - 190410122720');
  });
});

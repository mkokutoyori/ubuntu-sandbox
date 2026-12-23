/**
 * Data Pump options, measured on Oracle Database Free 23.26.4 (docker) with expdp/impdp run on both sides: CONTENT, EXCLUDE, INCLUDE and QUERY were parsed by the handler and ignored
 * (every table and every row travelled), an existing dump file was overwritten where Oracle refuses (ORA-39001, ORA-39000, ORA-31641, ORA-27038) unless REUSE_DUMPFILES=Y, TABLE_EXISTS_ACTION
 * SKIP printed ORA-31684 where Oracle prints ORA-39151 and ended "successfully completed" where Oracle ends "completed with 2 error(s)". Discrimination (git stash of the tracked sources, 8 cases): 7 fall before the fix; the witness is the export with no option.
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

beforeEach(async () => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
  await sql('CREATE USER zqa IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;', 'GRANT CREATE SESSION, CREATE TABLE TO zqa;', 'CREATE TABLE zqa.t1 (a NUMBER PRIMARY KEY, b VARCHAR2(10));',
    'CREATE TABLE zqa.t2 (a NUMBER);', 'CREATE TABLE zqa.keep1 (a NUMBER);', "INSERT INTO zqa.t1 VALUES (1, 'one');", "INSERT INTO zqa.t1 VALUES (2, 'two');", "INSERT INTO zqa.t1 VALUES (3, 'three');",
    'INSERT INTO zqa.t2 VALUES (1);', 'INSERT INTO zqa.keep1 VALUES (9);', 'COMMIT;');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const sh = (command: string) => server.executeCommand(command);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const count = async (query: string) => Number(/\d+/.exec((await sql(query)).replace(/-+/g, ''))![0]);
const exp = (options: string, file = 'x.dmp') => sh(`expdp system/oracle schemas=zqa directory=DATA_PUMP_DIR dumpfile=${file} reuse_dumpfiles=y ${options}`);

describe('expdp filters', () => {
  it('without options every table and row is exported (witness)', async () => {
    const output = await exp('');
    expect(output).toContain('. . exported "ZQA"."T1"');
    expect(output).toContain('. . exported "ZQA"."T2"');
    expect(output).toContain('. . exported "ZQA"."KEEP1"');
    expect(flat(output)).toMatch(/"ZQA"\."T1" [\d.]+ KB 3 rows/);
  });

  it('CONTENT=METADATA_ONLY exports no rows and the import recreates empty tables', async () => {
    const output = await exp('content=metadata_only', 'meta.dmp');
    expect(output).not.toContain('. . exported');
    await sh('impdp system/oracle directory=DATA_PUMP_DIR dumpfile=meta.dmp remap_schema=zqa:zqb content=metadata_only');
    expect(await count('SELECT COUNT(*) FROM dba_tables WHERE owner = \'ZQB\';')).toBe(3);
    expect(await count('SELECT COUNT(*) FROM zqb.t1;')).toBe(0);
  });

  it("EXCLUDE=TABLE:\"IN ('T2','KEEP1')\" leaves only T1", async () => {
    const output = await exp("exclude=table:\"IN ('T2','KEEP1')\"");
    expect(output).toContain('. . exported "ZQA"."T1"');
    expect(output).not.toContain('"T2"');
    expect(output).not.toContain('"KEEP1"');
  });

  it("INCLUDE=TABLE:\"LIKE 'T%'\" keeps T1 and T2 only", async () => {
    const output = await exp("include=table:\"LIKE 'T%'\"");
    expect(output).toContain('"ZQA"."T1"');
    expect(output).toContain('"ZQA"."T2"');
    expect(output).not.toContain('KEEP1');
  });

  it('QUERY keeps only the rows the predicate selects', async () => {
    await exp('query=zqa.t1:"WHERE a > 1"', 'q.dmp');
    await sh('impdp system/oracle directory=DATA_PUMP_DIR dumpfile=q.dmp remap_schema=zqa:zqb');
    expect(await count('SELECT COUNT(*) FROM zqb.t1;')).toBe(2);
    expect(await count('SELECT COUNT(*) FROM zqb.t2;')).toBe(1);
  });
});

describe('dump file and TABLE_EXISTS_ACTION', () => {
  it('an existing dump file is refused unless REUSE_DUMPFILES=Y', async () => {
    await exp('', 'once.dmp');
    const again = await sh('expdp system/oracle schemas=zqa directory=DATA_PUMP_DIR dumpfile=once.dmp');
    expect(again).toMatch(/ORA-31641: unable to create dump file ".*once\.dmp"/);
    expect(again).toContain('ORA-27038: created file already exists');
    expect(again).not.toContain('successfully completed');
    expect(await exp('', 'once.dmp')).toContain('successfully completed');
  });

  it('SKIP on existing tables prints ORA-39151 and ends with errors', async () => {
    await exp('', 'skip.dmp');
    const output = await sh('impdp system/oracle directory=DATA_PUMP_DIR dumpfile=skip.dmp');
    expect(output).toContain('ORA-39151: Table "ZQA"."T1" exists. All dependent metadata and data will be skipped due to table_exists_action of skip');
    expect(output).toMatch(/Job "SYSTEM"\."SYS_IMPORT_FULL_01" completed with 4 error\(s\)/);
  });

  it("EXCLUDE on the import keeps the table out (TABLE_EXISTS_ACTION=REPLACE)", async () => {
    await exp('', 'rep.dmp');
    const output = await sh("impdp system/oracle directory=DATA_PUMP_DIR dumpfile=rep.dmp table_exists_action=replace exclude=table:\"= 'T2'\"");
    expect(output).toContain('. . imported "ZQA"."T1"');
    expect(output).not.toContain('"T2"');
  });
});

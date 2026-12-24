/**
 * Tablespaces against Oracle Database Free 23.26.4 (docker), b168 battery: a permanent tablespace is BIGFILE unless SMALLFILE is written (DBA_TABLESPACES.BIGFILE = YES), ADD DATAFILE to it is ORA-32771,
 * a permanent datafile under 784 blocks is ORA-03214, an existing name is ORA-01543 before any size check, and DROP TABLESPACE SYSTEM is ORA-01550.
 * Discrimination (git stash -- src/database): 4 of 6 cases fail before; the witnesses pass either way: ADD DATAFILE to a SMALLFILE tablespace and the existing-name check (already ORA-01543).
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');

const CAPTION = 'ERROR at line 1:';
const refusal = (statement: string, caret: number, message: string) => `${statement}\n${' '.repeat(caret)}*\n${CAPTION}\n${message}`;

describe('tablespaces', () => {
  it('a permanent tablespace is SMALLFILE by default on 19c (BIGFILE on Free 23ai)', async () => {
    const out = await sql('SET PAGESIZE 100 LINESIZE 150', "create tablespace z_ts datafile '/tmp/z_ts01.dbf' size 10m;", "create bigfile tablespace z_sm datafile '/tmp/z_sm01.dbf' size 10m;", "select tablespace_name, bigfile from dba_tablespaces where tablespace_name in ('Z_TS','Z_SM') order by 1;");
    expect(flat(out)).toContain('Z_SM YES Z_TS NO');
  });
  it('ADD DATAFILE to a bigfile tablespace', async () => {
    const statement = "alter tablespace z_ts add datafile '/tmp/z_ts05.dbf' size 20m";
    expect(await sql("create bigfile tablespace z_ts datafile '/tmp/z_ts01.dbf' size 10m;", `${statement};`)).toContain(refusal(statement, 0, 'ORA-32771: cannot add file to bigfile tablespace'));
  });
  it('ADD DATAFILE to a smallfile tablespace', async () => {
    expect(await sql("create smallfile tablespace z_sm datafile '/tmp/z_sm01.dbf' size 10m;", "alter tablespace z_sm add datafile '/tmp/z_sm05.dbf' size 10m;")).toContain('Tablespace altered.');
  });
  it('a datafile below the minimum', async () => {
    const statement = "create bigfile tablespace z_ts3 datafile '/tmp/z_ts03.dbf' size 1m";
    expect(await sql(`${statement};`)).toContain(refusal(statement, 0, 'ORA-03214: File Size specified is smaller than minimum required'));
  });
  it('an existing name is reported before the size', async () => {
    const statement = "create tablespace z_ts datafile '/tmp/z_ts02.dbf' size 1m";
    expect(await sql("create tablespace z_ts datafile '/tmp/z_ts01.dbf' size 10m;", `${statement};`)).toContain(refusal(statement, 0, "ORA-01543: tablespace 'Z_TS' already exists"));
  });
  it('the SYSTEM tablespace cannot be dropped', async () => {
    expect(await sql('drop tablespace system;')).toContain(refusal('drop tablespace system', 0, 'ORA-01550: cannot drop system tablespace'));
  });
});

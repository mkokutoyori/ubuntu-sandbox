/**
 * Tablespace administration against Oracle Database Free 23.26.4 (docker): DBA_TEMP_FREE_SPACE existed nowhere (ORA-00942) - it lists TABLESPACE_NAME, TABLESPACE_SIZE, ALLOCATED_SPACE, FREE_SPACE, SHARED and INST_ID of every temporary
 * tablespace (a 5 MB temp file: 5242880 / 1048576 / 4194304); ORA-00959 on DROP or ALTER TABLESPACE puts its marker under the first character of the statement; ORA-01516 ends with `in the current container`, for a datafile
 * designated by name in ALTER DATABASE DATAFILE ... RESIZE, AUTOEXTEND and OFFLINE alike.
 * Not closed (TODO.md): the free space of a new permanent tablespace (the real one is the file minus 776 blocks of the bigfile default, the simulator reports the whole file), ORA-03214 for a file under 784 blocks (23ai wording and a
 * bigfile default the 19c banner does not share), V$TABLESPACE TS# numbering.
 * Discrimination (git stash -- src/database): 3 of 4 cases fail before; the witness (DBA_TEMP_FILES lists the file) passes either way.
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
const TEMP = "CREATE TEMPORARY TABLESPACE tmpx TEMPFILE '/tmp/oradata/tmpx01.dbf' SIZE 5M;";

describe('tablespace administration', () => {
  it('witness: DBA_TEMP_FILES lists the temp file', async () => {
    expect(flat(await sql(TEMP, "SELECT bytes FROM dba_temp_files WHERE tablespace_name = 'TMPX';"))).toContain('BYTES ---------- 5242880');
  });
  it('DBA_TEMP_FREE_SPACE: size, allocated and free space of a temporary tablespace', async () => {
    const out = flat(await sql(TEMP, "SELECT tablespace_name, tablespace_size, allocated_space, free_space, shared FROM dba_temp_free_space WHERE tablespace_name = 'TMPX';"));
    expect(out).toContain('TMPX 5242880 1048576 4194304 SHARED');
  });
  it('ORA-00959 puts its marker under the first character', async () => {
    const out = await sql('DROP TABLESPACE nonexist;', 'ALTER TABLESPACE nonexist ONLINE;');
    const markers = out.split('\n').filter(line => /^\s*\*\s*$/.test(line));
    expect(markers).toEqual(['*', '*']);
    expect(out).toContain("ORA-00959: tablespace 'NONEXIST' does not exist");
  });
  it('ORA-01516 names the current container', async () => {
    const out = await sql("ALTER DATABASE DATAFILE '/nonexistent' RESIZE 10M;", "ALTER DATABASE DATAFILE '/nonexistent' AUTOEXTEND OFF;");
    expect(flat(out).match(/ORA-01516: nonexistent log file, data file, or temporary file "\/nonexistent" in the current container/g)).toHaveLength(2);
  });
});

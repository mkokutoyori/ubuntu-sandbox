/**
 * Storage commands against Oracle Database Free 23.26.4 (docker), a 40-statement script over tablespaces, datafiles and tempfiles: CREATE TABLESPACE of an existing name printed ORA-00900 with the parser
 * wording (ORA-01543 now, same for RENAME TO an existing name), ALTER DATABASE DATAFILE '<missing>' RESIZE / AUTOEXTEND printed "Database altered." (ORA-01516), ALTER TABLESPACE ... ADD TEMPFILE was refused
 * by the parser (ORA-00900: Expected keyword 'DATAFILE') and the ORA-00959 of ALTER TABLESPACE quoted the name as typed instead of upper-cased.
 * Not closed (TODO.md): the real Free container creates BIGFILE tablespaces by default (ORA-32771 on a second file, V$TABLESPACE.BIGFILE YES) while the simulator keeps smallfile; ORA-03214 (a RESIZE below the
 * minimum the used blocks allow) and the minimum size of an ADD DATAFILE are not modelled.
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; the witness (a valid CREATE TABLESPACE) passes either way.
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
const CREATE = "CREATE TABLESPACE zst DATAFILE '/tmp/zst01.dbf' SIZE 10M;";

describe('tablespace and datafile commands', () => {
  it('witness: a valid CREATE TABLESPACE', async () => { expect(await sql(CREATE)).toContain('Tablespace created.'); });
  it('creating or renaming onto an existing tablespace is ORA-01543', async () => {
    expect(await sql(CREATE, "CREATE TABLESPACE zst DATAFILE '/tmp/zst02.dbf' SIZE 1M;")).toContain("ORA-01543: tablespace 'ZST' already exists");
    expect(await sql(CREATE, "CREATE SMALLFILE TABLESPACE zst2 DATAFILE '/tmp/zst03.dbf' SIZE 1M;", 'ALTER TABLESPACE zst2 RENAME TO zst;')).toContain("ORA-01543: tablespace 'ZST' already exists");
  });
  it('RESIZE and AUTOEXTEND of a datafile that does not exist are ORA-01516', async () => {
    expect(await sql("ALTER DATABASE DATAFILE '/tmp/nofile.dbf' RESIZE 1M;")).toContain('ORA-01516: nonexistent log file, data file, or temporary file "/tmp/nofile.dbf"');
    expect(await sql("ALTER DATABASE DATAFILE '/tmp/nofile.dbf' AUTOEXTEND OFF;")).toContain('ORA-01516');
  });
  it('ALTER TABLESPACE ... ADD TEMPFILE is parsed and adds a tempfile', async () => {
    const text = await sql("CREATE TEMPORARY TABLESPACE ztmp TEMPFILE '/tmp/ztmp01.dbf' SIZE 5M;", "ALTER TABLESPACE ztmp ADD TEMPFILE '/tmp/ztmp02.dbf' SIZE 5M;", "SELECT COUNT(*) FROM dba_temp_files WHERE tablespace_name = 'ZTMP';");
    expect(text).toContain('Tablespace altered.');
    expect(text.replace(/\s+/g, ' ')).toContain('COUNT(*) ---------- 2');
  });
  it('the ORA-00959 of ALTER TABLESPACE names the tablespace in upper case', async () => {
    expect(await sql('ALTER TABLESPACE nosuchts ONLINE;')).toContain("ORA-00959: tablespace 'NOSUCHTS' does not exist");
  });
});

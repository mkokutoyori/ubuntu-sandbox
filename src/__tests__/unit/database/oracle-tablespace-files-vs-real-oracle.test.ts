/**
 * Tablespaces and data files against Oracle Database Free 23.26.4 (docker), a 40-statement battery: ALTER DATABASE DATAFILE ... AUTOEXTEND ON NEXT 2m MAXSIZE 20m keeps the increment and the ceiling (MAXBYTES 20971520, INCREMENT_BY 256 blocks; the simulator
 * kept the flag only and showed the 32 GB default), CREATE TABLE in a READ ONLY tablespace is ORA-01647, and a second tablespace over a file already part of the database is ORA-01537.
 * Discrimination (git stash -- src/database): 3 of 4 cases fail before; the witness (a datafile resized and added to a smallfile tablespace) passes either way.
 * Not closed (TODO.md): ORA-03214 for a RESIZE under the used blocks (Oracle says 135 for a file it could not shrink; the rule is not derivable from the measure), a CREATE TABLESPACE that is BIGFILE by default on this Free (ORA-32771 for a second file).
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
const TS = "CREATE SMALLFILE TABLESPACE z_ts DATAFILE '/tmp/z_ts01.dbf' SIZE 10m;";

describe('tablespaces and data files', () => {
  it('WITNESS: a second file is added and resized', async () => {
    const out = flat(await sql(TS, "ALTER TABLESPACE z_ts ADD DATAFILE '/tmp/z_ts02.dbf' SIZE 5m;", "ALTER DATABASE DATAFILE '/tmp/z_ts02.dbf' RESIZE 8m;", "SELECT bytes FROM dba_data_files WHERE file_name = '/tmp/z_ts02.dbf';"));
    expect(out).toContain('8388608');
  });
  it('AUTOEXTEND ON NEXT 2m MAXSIZE 20m is kept', async () => {
    const out = flat(await sql(TS, "ALTER DATABASE DATAFILE '/tmp/z_ts01.dbf' AUTOEXTEND ON NEXT 2m MAXSIZE 20m;", "SELECT autoextensible || ':' || maxbytes || ':' || increment_by s FROM dba_data_files WHERE file_name = '/tmp/z_ts01.dbf';"));
    expect(out).toContain('YES:20971520:256');
  });
  it('CREATE TABLE in a READ ONLY tablespace is ORA-01647', async () => {
    expect(await sql(TS, 'ALTER TABLESPACE z_ts READ ONLY;', 'CREATE TABLE z_ro (a NUMBER) TABLESPACE z_ts;')).toContain("ORA-01647: tablespace 'Z_TS' is read-only, cannot allocate space in it");
  });
  it('a second tablespace over the same file is ORA-01537', async () => {
    expect(await sql(TS, "CREATE SMALLFILE TABLESPACE z_t2 DATAFILE '/tmp/z_ts01.dbf' SIZE 1m;")).toContain("ORA-01537: cannot add file '/tmp/z_ts01.dbf' - file already part of database");
  });
});

/*
 * Measured on Oracle 19c EE 19.9 (q149-q155): ALTER TABLESPACE AUTOEXTEND/RESIZE are ORA-32773 on a smallfile
 * tablespace and act on the file of a bigfile one; an unknown option is ORA-02142 (it was swallowed as LOGGING);
 * USER_BYTES of DBA_DATA_FILES is the size minus 64K up to 1M and minus 1M above, as DBA_FREE_SPACE already
 * reads it; a table of SYS or SYSTEM has its segment at once and SEGMENT CREATION DEFERRED there is ORA-14224;
 * V$TEMP_SPACE_HEADER reports the 1M header as used. Before the fix 6 of 7 fail; the witness is a user table whose
 * segment stays deferred.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

const flat = (text: string): string => text.replace(/\s+/g, ' ');

describe('tablespace maintenance and segment creation', () => {
  it('witness: a table of an ordinary user has no segment until a row is inserted', async () => {
    const out = await sql('create user c##z_u identified by x quota unlimited on users;', 'create table c##z_u.t (a number);', "select count(*) from dba_segments where owner='C##Z_U';");
    expect(flat(out)).toContain(' 0');
  });
  it('AUTOEXTEND and RESIZE on a smallfile tablespace are ORA-32773', async () => {
    await sql("create tablespace c##z_sf datafile '/tmp/c##z_sf.dbf' size 5m;");
    expect(await sql('alter tablespace c##z_sf autoextend on;')).toContain('ORA-32773: operation not supported for smallfile tablespace C##Z_SF');
    expect(await sql('alter tablespace c##z_sf resize 10m;')).toContain('ORA-32773');
  });
  it('AUTOEXTEND and RESIZE on a bigfile tablespace act on its file', async () => {
    await sql("create bigfile tablespace c##z_bf datafile '/tmp/c##z_bf.dbf' size 20m;", 'alter tablespace c##z_bf autoextend on next 1m maxsize 100m;', 'alter tablespace c##z_bf resize 30m;');
    expect(flat(await sql("select autoextensible||' '||maxbytes||' '||bytes from dba_data_files where tablespace_name='C##Z_BF';"))).toContain('YES 104857600 31457280');
  });
  it('an unknown ALTER TABLESPACE option is ORA-02142', async () => {
    await sql("create tablespace c##z_sf datafile '/tmp/c##z_sf.dbf' size 5m;");
    expect(await sql('alter tablespace c##z_sf garbage;')).toContain('ORA-02142: missing or invalid ALTER TABLESPACE option');
    expect(await sql('alter tablespace c##z_sf autoextend;')).toContain('ORA-02491: missing required keyword ON or OFF in AUTOEXTEND clause');
  });
  it('USER_BYTES keeps 64K for a file up to 1M and 1M above', async () => {
    await sql("create tablespace c##z_a datafile '/tmp/c##z_a.dbf' size 1m;", "create tablespace c##z_b datafile '/tmp/c##z_b.dbf' size 5m;");
    const out = flat(await sql("select tablespace_name||' '||user_bytes from dba_data_files where tablespace_name like 'C##Z_%' order by 1;"));
    expect(out).toContain('C##Z_A 983040');
    expect(out).toContain('C##Z_B 4194304');
  });
  it('a table of SYS has its segment at once and cannot be deferred', async () => {
    await sql('create table sys.c##z_t (a number);');
    expect(flat(await sql("select segment_created from dba_tables where table_name='C##Z_T';"))).toContain('YES');
    expect(await sql('create table sys.c##z_d (a number) segment creation deferred;')).toContain('ORA-14224: Deferred segment creation is not supported for this schema');
  });
  it('V$TEMP_SPACE_HEADER counts the header as used', async () => {
    await sql("create temporary tablespace c##z_tmp tempfile '/tmp/c##z_tmp.dbf' size 5m;");
    expect(flat(await sql("select bytes_used||' '||bytes_free from v$temp_space_header where tablespace_name='C##Z_TMP';"))).toContain('1048576 4194304');
  });
});

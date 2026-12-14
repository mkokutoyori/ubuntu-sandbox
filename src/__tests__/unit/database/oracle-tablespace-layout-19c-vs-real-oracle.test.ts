/*
 * Measured on Oracle 19c EE 19.9 (q94, q95, q96): CREATE TABLESPACE with several datafiles keeps all of them;
 * EXTENT MANAGEMENT LOCAL UNIFORM SIZE n gives extents of n bytes (initial/next/min extent included);
 * DBA_FREE_SPACE reports size minus the 1 MB file header in bytes and BLOCKS, with BLOCK_ID after the used blocks;
 * DBA_EXTENTS carries FILE_ID, BLOCK_ID and RELATIVE_FNO; an existing tablespace is ORA-01543 before ORA-01537.
 * Before the fix 7 of 8 cases fail; the witness is the single-datafile size in DBA_DATA_FILES.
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


const lab = (...lines: string[]) => sql('create user c##z_f identified by x quota unlimited on users;', 'grant create session, create procedure, create table, create trigger to c##z_f;', 'connect c##z_f/x', ...lines);

const ts = (...lines: string[]) => sql('set linesize 200', 'create tablespace c##z_ts datafile \'/tmp/c_z_ts1.dbf\' size 4m, \'/tmp/c_z_ts2.dbf\' size 6m;', ...lines, 'drop tablespace c##z_ts including contents and datafiles;');
const uniform = (...lines: string[]) => sql('set linesize 200', "create tablespace c##z_tu datafile '/tmp/c_z_tu.dbf' size 10m extent management local uniform size 1m;", 'create user c##z_u identified by x quota unlimited on c##z_tu;', ...lines, 'drop user c##z_u cascade;', 'drop tablespace c##z_tu including contents and datafiles;');

describe('tablespace layout against 19c', () => {
  it('datafile size (witness)', async () => {
    const out = await sql("create tablespace c##z_tw datafile '/tmp/c_z_tw.dbf' size 4m;", "select bytes from dba_data_files where tablespace_name='C##Z_TW';", 'drop tablespace c##z_tw including contents and datafiles;');
    expect(out).toContain('4194304');
  });
  it('several datafiles', async () => {
    const out = await ts("select count(*)||':'||sum(bytes) from dba_data_files where tablespace_name='C##Z_TS';");
    expect(out).toContain('2:10485760');
  });
  it('free space bytes and blocks', async () => {
    const out = await ts("select bytes||':'||blocks from dba_free_space where tablespace_name='C##Z_TS' order by file_id;");
    expect(out).toContain('3145728:384\n5242880:640');
  });
  it('free space of a one megabyte file keeps a 64 KB header', async () => {
    const out = await sql("create tablespace c##z_t1 datafile '/tmp/c_z_t1.dbf' size 1m;", "select bytes||':'||block_id from dba_free_space where tablespace_name='C##Z_T1';", 'drop tablespace c##z_t1 including contents and datafiles;');
    expect(out).toContain('983040:8');
  });
  it('uniform extents', async () => {
    const out = await uniform('create table c##z_u.t (a number) tablespace c##z_tu;', 'insert into c##z_u.t values (1);', "select extents||':'||bytes||':'||initial_extent from dba_segments where segment_name='T' and owner='C##Z_U';");
    expect(out).toContain('1:1048576:1048576');
  });
  it('free space after a segment', async () => {
    const out = await uniform('create table c##z_u.t (a number) tablespace c##z_tu;', 'insert into c##z_u.t values (1);', "select block_id||':'||bytes from dba_free_space where tablespace_name='C##Z_TU';");
    expect(out).toContain('256:8388608');
  });
  it('extent file and block ids', async () => {
    const out = await uniform('create table c##z_u.t (a number) tablespace c##z_tu;', 'insert into c##z_u.t values (1);', "select block_id||':'||blocks||':'||(file_id-relative_fno) from dba_extents where segment_name='T' and owner='C##Z_U';");
    expect(out).toContain('128:128:0');
  });
  it('existing tablespace wins over existing file', async () => {
    const out = await ts("create tablespace c##z_ts datafile '/tmp/c_z_ts1.dbf' size 4m;");
    expect(out).toContain('ORA-01543');
    expect(out).not.toContain('ORA-01537');
  });
});

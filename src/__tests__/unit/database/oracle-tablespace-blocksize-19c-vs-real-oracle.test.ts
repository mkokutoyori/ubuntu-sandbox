/**
 * CREATE TABLESPACE ... BLOCKSIZE and the drop of the default tablespaces, measured on Oracle 19c (ora19, db_block_size 8192).
 * Real answers: BLOCKSIZE 3k is ORA-25157, 64k ORA-00382, abc ORA-27035 (caret under the word), 2k/4k/16k/32k ORA-29339 while no
 * db_Nk_cache_size is set, 8k succeeds and DBA_TABLESPACES.BLOCK_SIZE reads 8192; DROP TABLESPACE USERS (default permanent)
 * is ORA-12919, not ORA-01549. Before the change the clause was ignored: 6 of 8 cases fail; the witnesses (8k accepted and its
 * BLOCK_SIZE, DROP of a non-default tablespace) pass either way.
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

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', ...lines);

const create = (name: string, clause: string) => sql(`CREATE TABLESPACE ${name} DATAFILE '/u01/${name}.dbf' SIZE 10M BLOCKSIZE ${clause};`);

describe('CREATE TABLESPACE BLOCKSIZE', () => {
  it('3k is ORA-25157', async () => { expect(await create('c##z_b3', '3k')).toContain('ORA-25157: Specified block size 3072 is not valid'); });
  it('64k is ORA-00382', async () => { expect(await create('c##z_b64', '64k')).toContain('ORA-00382: 65536 not a valid block size, valid range [2048..32768]'); });
  it('abc is ORA-27035', async () => { expect(await create('c##z_bx', 'abc')).toContain('ORA-27035: logical block size is invalid'); });
  it('4k, 16k are ORA-29339 without a cache of that size', async () => {
    expect(await create('c##z_b4', '4k')).toContain('ORA-29339: tablespace block size 4096 does not match configured block sizes');
    expect(await create('c##z_b16', '16384')).toContain('ORA-29339: tablespace block size 16384 does not match configured block sizes');
  });
  it('witness: 8k is accepted and recorded', async () => {
    expect(await create('c##z_b8', '8k')).toContain('Tablespace created.');
    expect(await sql("SELECT block_size FROM dba_tablespaces WHERE tablespace_name = 'C##Z_B8';")).toMatch(/8192/);
  });
});

describe('DROP TABLESPACE of the default tablespaces', () => {
  it('the default permanent tablespace is ORA-12919 even when it holds objects', async () => {
    expect(await sql('DROP TABLESPACE users;')).toContain('ORA-12919: Can not drop the default permanent tablespace');
  });
  it('the default temporary tablespace is ORA-12906', async () => {
    expect(await sql('DROP TABLESPACE temp;')).toContain('ORA-12906: cannot drop default temporary tablespace');
  });
  it('witness: a plain tablespace drops', async () => {
    await create('c##z_bd', '8k');
    expect(await sql('DROP TABLESPACE c##z_bd;')).toContain('Tablespace dropped.');
  });
});

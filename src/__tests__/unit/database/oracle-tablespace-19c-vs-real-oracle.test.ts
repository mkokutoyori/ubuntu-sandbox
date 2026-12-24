/**
 * Tablespaces measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b67: CREATE TABLESPACE is SMALLFILE unless BIGFILE is written (a second datafile can be added), the minimum size is 11 blocks for a smallfile and 784 blocks for a bigfile, both ORA-03214 "File Size specified is smaller than minimum required",
 * a datafile that does not exist with no SIZE is the ORA-01119 / ORA-17610 / ORA-27037 stack, a temporary tablespace as default tablespace of a user is ORA-12910, and ALTER DATABASE DEFAULT TABLESPACE of an unknown name has its caret at column 0.
 * Discrimination (git stash -- src/database): 6 of 7 cases fail before; the witness (a smallfile of 10m is created) passes either way.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\n${lines.join('\n')}\nEXIT\nEOF`);

describe('19c tablespaces', () => {
  it('WITNESS: a 10m smallfile is created', async () => {
    expect(await sql("create tablespace c##z_ts datafile '/tmp/c##z_ts.dbf' size 10m;")).toContain('Tablespace created.');
  });
  it('a second datafile can be added to the default tablespace type', async () => {
    expect(await sql("create tablespace c##z_ts datafile '/tmp/c##z_ts.dbf' size 10m;", "alter tablespace c##z_ts add datafile '/tmp/c##z_ts2.dbf' size 5m;")).not.toContain('ORA-32771');
  });
  it('smallfile minimum size', async () => {
    const out = await sql("create tablespace c##z_a datafile '/tmp/c##z_a.dbf' size 80k;", "create tablespace c##z_b datafile '/tmp/c##z_b.dbf' size 88k;");
    expect(out).toContain('ORA-03214: File Size specified is smaller than minimum required');
    expect(out).toContain('Tablespace created.');
  });
  it('bigfile minimum size', async () => {
    expect(await sql("create bigfile tablespace c##z_a datafile '/tmp/c##z_a.dbf' size 1m;")).toContain('ORA-03214: File Size specified is smaller than minimum required');
  });
  it('no size for a missing file', async () => {
    expect(await sql("create tablespace c##z_a datafile '/tmp/c##z_a.dbf';")).toContain("ORA-01119: error in creating database file '/tmp/c##z_a.dbf'\nORA-17610: file '/tmp/c##z_a.dbf' does not exist and no size specified\nORA-27037: unable to obtain file status\nLinux-x86_64 Error: 2: No such file or directory\nAdditional information: 7");
  });
  it('a temporary tablespace as default tablespace', async () => {
    const out = await sql("create temporary tablespace c##z_tmp tempfile '/tmp/c##z_tmp.dbf' size 5m;", 'create user c##z_u identified by x;', 'alter user c##z_u default tablespace c##z_tmp;');
    expect(out).toContain('alter user c##z_u default tablespace c##z_tmp\n*\nERROR at line 1:\nORA-12910: cannot specify temporary tablespace as default tablespace');
  });
  it('ALTER DATABASE DEFAULT TABLESPACE of an unknown name', async () => {
    expect(await sql('alter database default tablespace nosuch;')).toContain("alter database default tablespace nosuch\n*\nERROR at line 1:\nORA-00959: tablespace 'NOSUCH' does not exist");
  });
});

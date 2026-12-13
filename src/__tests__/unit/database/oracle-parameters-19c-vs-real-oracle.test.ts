/**
 * V$PARAMETER and SHOW PARAMETER measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), batteries b102-b105: the view lists the 447 parameters of 19c (the simulator listed about 80 and accepted 120 names that only exist in 23ai), with the TYPE, DEFAULT_VALUE, ISSES/ISSYS/ISPDB/ISINSTANCE_MODIFIABLE, ISDEPRECATED, ISBASIC, DESCRIPTION and HASH columns of the dictionary; SHOW PARAMETER takes its type from the same table (db_cache_size is a big integer), a size is reported in bytes by the view and in units by SHOW; a 23ai-only parameter is ORA-02065 in ALTER SYSTEM.
 * Discrimination (git stash -- src/database): 4 of 6 cases fail before; the witness (db_block_size is 8192) and the SHOW PARAMETER type of db_cache_size (a non-regression: its stored value 128M already read as a big integer) pass either way.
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
const number = (out: string) => Number(/^\s*(\d+)\s*$/m.exec(out)?.[1]);

describe('parameters vs a real Oracle 19c', () => {
  it('witness: db_block_size is 8192', async () => {
    expect(await sql("select value from v$parameter where name='db_block_size';")).toContain('8192');
  });
  it('the view lists the 447 parameters of 19c', async () => {
    expect(number(await sql('select count(*) from v$parameter;'))).toBe(447);
  });
  it('the dictionary columns carry the 19c metadata', async () => {
    const out = await sql("select isses_modifiable, issys_modifiable, ispdb_modifiable, isdeprecated, default_value from v$parameter where name='cursor_sharing';");
    expect(out).toContain('TRUE');
    expect(out).toContain('IMMEDIATE');
    expect(out).toContain('EXACT');
  });
  it('SHOW PARAMETER takes the type from the table', async () => {
    expect(await sql('show parameter db_cache_size')).toMatch(/db_cache_size\s+big integer/);
  });
  it('the view reports a size in bytes', async () => {
    expect(await sql("select value from v$parameter where name='sga_target';")).toMatch(/\d{9,}/);
  });
  it('a 23ai-only parameter is refused', async () => {
    expect(await sql('alter system set vector_memory_size=0 scope=memory;')).toContain('ORA-02065: illegal option for ALTER SYSTEM');
  });
});

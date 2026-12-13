/**
 * Measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b144: DUMP of a DATE column is "Typ=12 Len=7: 120,124,3,5,1,1,1" (century and year + 100, time + 1), DUMP of a DATE literal or of a date expression is "Typ=13 Len=8: 232,7,3,6,0,0,0,0" (year low and high byte, then month, day, hour, minute, second, 0), INSTRB counts bytes, from either end, and ASCIISTR writes a non-ASCII character as \XXXX.
 * Discrimination (git stash -- src/database): 5 of 6 cases fail before; the witness (DUMP of a string) passes either way.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\nalter session set nls_date_format='YYYY-MM-DD HH24:MI:SS';\n${lines.join('\n')}\nEXIT\nEOF`);
const lab = ['create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', 'create table t (d date);', "insert into t values (date '2024-03-05');"];

describe('19c DUMP of dates, INSTRB, ASCIISTR', () => {
  it('WITNESS: DUMP of a string', async () => {
    expect(await sql("select dump('abc') from dual;")).toContain('Typ=96 Len=3: 97,98,99');
  });

  it('DUMP of a DATE column is Typ=12', async () => {
    expect(await sql(...lab, 'select dump(d) from t;')).toContain('Typ=12 Len=7: 120,124,3,5,1,1,1');
  });

  it('DUMP of a date expression is Typ=13', async () => {
    const out = await sql(...lab, 'select dump(d + 1), dump(trunc(d)) from t;');
    expect(out).toContain('Typ=13 Len=8: 232,7,3,6,0,0,0,0');
    expect(out).toContain('Typ=13 Len=8: 232,7,3,5,0,0,0,0');
  });

  it('DUMP of a DATE literal is Typ=13', async () => {
    expect(await sql("select dump(date '2024-01-01') from dual;")).toContain('Typ=13 Len=8: 232,7,1,1,0,0,0,0');
  });

  it('INSTRB searches forwards, backwards and by occurrence', async () => {
    expect((await sql("select instrb('abcabc','c',1,2), instrb('abcabc','c',-1), instrb('abcabc','c',-1,2), instrb('abc','z') from dual;")).replace(/\s+/g, ' ').trim()).toBe('Session altered. 6 6 3 0');
  });

  it('ASCIISTR escapes a non-ASCII character', async () => {
    expect(await sql("select asciistr(unistr('\\00e9')) from dual;")).toContain('\\00E9');
  });
});

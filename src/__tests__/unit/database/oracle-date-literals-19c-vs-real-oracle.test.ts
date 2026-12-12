/**
 * Text against a DATE measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b81: a DATE column compared with a text that is not in NLS_DATE_FORMAT is ORA-01858 with the caret under the literal (the simulator compared without converting and answered no rows), and the same text inserted into a DATE column puts the caret under the literal too.
 * Discrimination (git stash -- src/database): 2 of 3 cases fail before; the witness (a well-formed date text) passes either way.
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

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x',
  'create table t (id number, v varchar2(10), d date);', "insert into t values (1,'a',date '2020-01-01');", ...lines);

describe('19c text against a DATE', () => {
  it('WITNESS: a well-formed text compares', async () => {
    expect(await lab("select count(*) from t where d = '01-JAN-20';")).toContain('         1');
  });
  it('a malformed text in a comparison', async () => {
    expect(await lab("select * from t where d = 'x';")).toContain("select * from t where d = 'x'\n" + ' '.repeat(26) + '*\nERROR at line 1:\nORA-01858: a non-numeric character was found where a numeric was expected');
  });
  it('a malformed text inserted', async () => {
    expect(await lab("insert into t values (3,'x','notadate');")).toContain("insert into t values (3,'x','notadate')\n" + ' '.repeat(28) + '*\nERROR at line 1:\nORA-01858');
  });
});

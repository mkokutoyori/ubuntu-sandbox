/**
 * SQL functions measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b66: EXTRACT(HOUR FROM <DATE column>) is ORA-30076 (caret under the source), TO_NUMBER with a format puts the ORA-01722 caret under the text argument,
 * REGEXP_LIKE in a select list is ORA-00904 (it is a condition, not a function of the SQL expression grammar).
 * Discrimination (git stash -- src/database): 3 of 4 cases fail before; the witness (REGEXP_LIKE in a WHERE) passes either way.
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

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', 'create table t (d date);', "insert into t values (date '2020-01-01');", ...lines);

describe('19c SQL functions', () => {
  it('WITNESS: REGEXP_LIKE in a WHERE keeps the row', async () => {
    expect(await lab("select count(*) from t where regexp_like('abc','^a');")).toContain('         1');
  });
  it('EXTRACT of a time field from a DATE column', async () => {
    expect(await lab('select extract(hour from d) from t;')).toContain('select extract(hour from d) from t\n' + ' '.repeat(25) + '*\nERROR at line 1:\nORA-30076: invalid extract field for extract source');
  });
  it('TO_NUMBER with a format', async () => {
    expect(await lab("select to_number('1','9'), to_number('abc','999') from dual;")).toContain("select to_number('1','9'), to_number('abc','999') from dual\n" + ' '.repeat(37) + '*\nERROR at line 1:\nORA-01722: invalid number');
  });
  it('REGEXP_LIKE in a select list', async () => {
    expect(await lab("select regexp_like('abc','^a') from dual;")).toContain("select regexp_like('abc','^a') from dual\n" + ' '.repeat(7) + '*\nERROR at line 1:\nORA-00904: "REGEXP_LIKE": invalid identifier');
  });
});

/**
 * Measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), batteries b63/b64: two SQL statements typed on ONE line are a single statement for SQL*Plus (only a trailing ';' ends it), so the server answers ORA-00933 with the caret under the inner ';';
 * a FORCE view over `select *` of a missing table lists ORA-54039 before ORA-00942 in USER_ERRORS.
 * Discrimination (git stash -- src/database): 2 of 3 cases fail before; the witness (a statement with a trailing ';') passes either way.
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

describe('19c one-line statements and star views', () => {
  it('WITNESS: a statement with a trailing terminator runs', async () => {
    expect(await sql('select 1 from dual;')).toContain('         1');
  });
  it('two statements on one line', async () => {
    const out = await sql('select 1 from dual; select 2 from dual;');
    expect(out).toContain('select 1 from dual; select 2 from dual\n                  *\nERROR at line 1:\nORA-00933: SQL command not properly ended');
    expect(out).not.toContain('         2');
  });
  it('USER_ERRORS of a FORCE view over select *', async () => {
    const out = await sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create view to c##z_t;', 'connect c##z_t/x', 'create force view v as select * from nosuch;', "select text from user_errors where name='V' order by sequence;");
    expect(out).toContain('ORA-54039: table must have at least one column that is not invisible\nORA-00942: table or view does not exist');
  });
});

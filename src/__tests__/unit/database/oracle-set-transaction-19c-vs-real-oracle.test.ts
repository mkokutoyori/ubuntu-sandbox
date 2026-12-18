/*
 * Measured on Oracle 19c (q349): SET TRANSACTION is accepted after LOCK TABLE (a lock is not a statement that starts the
 * transaction) but a second SET TRANSACTION, `use rollback segment` included, is ORA-01453; ORA-02003 for an unknown
 * USERENV parameter has its caret on the table of the FROM clause. 3 of 4 cases fail before; the witness (SET TRANSACTION
 * after an insert) passes either way.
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


const sql = async (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

const lab = ['create user u identified by x quota unlimited on users;', 'grant create session, create table to u;', 'connect u/x', 'create table t (id number);'];

describe('SET TRANSACTION and USERENV errors', () => {
  it('accepted after LOCK TABLE', async () => {
    const out = await sql(...lab, 'lock table t in exclusive mode;', 'set transaction read only;');
    expect(out).toContain('Transaction set.');
    expect(out).not.toContain('ORA-01453');
  });
  it('a second SET TRANSACTION with a rollback segment', async () => {
    expect(await sql(...lab, "set transaction name 'x';", 'set transaction use rollback segment rbs;')).toContain('ORA-01453');
  });
  it('USERENV caret', async () => {
    const out = await sql(...lab, "select sys_context('USERENV', 'NOPE_PARAM') from dual;");
    const lines = out.split('\n');
    const at = lines.findIndex(line => line.startsWith('select sys_context'));
    expect(lines[at + 1].indexOf('*')).toBe(lines[at].indexOf('dual'));
  });
  it('witness: after an insert', async () => {
    expect(await sql(...lab, 'insert into t values (1);', 'set transaction read only;')).toContain('ORA-01453');
  });
});

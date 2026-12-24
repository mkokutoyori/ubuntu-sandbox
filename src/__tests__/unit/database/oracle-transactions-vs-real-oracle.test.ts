/**
 * Transactions and locks against Oracle Database Free 23.26.4 (docker). V$TRANSACTION.USED_UREC / USED_UBLK stayed 0 for every DML; Oracle counts undo records per statement: an INSERT is 1 table record plus
 * one per index (a batch of rows is still 1 + indexes), a DELETE is 1 + indexes x rows, an UPDATE of non-indexed columns is 1 for the whole statement, an UPDATE that changes an indexed column is rows x (1 + 2
 * per touched index); measured on 9 statements (2, 6, 1, 9, 2, 1, 3, 4, 8) and ROLLBACK TO SAVEPOINT gives the earlier count back. LOCK TABLE opens a transaction, so the next ROLLBACK releases its TM lock
 * (it stayed held, then merged into the lock of the following SELECT ... FOR UPDATE, which showed mode 6 instead of 3). ALTER SYSTEM KILL SESSION of an unknown session is ORA-00030 when the SID is within SESSIONS (322) and ORA-00026 beyond it or malformed (it printed ORA-00031 "no
 * such session", which Oracle keeps for a session already marked for kill), and DBMS_TRANSACTION.LOCAL_TRANSACTION_ID is NULL outside a transaction and 'usn.slot.sqn' inside, the same triple as V$TRANSACTION (ORA-00904 before).
 * Discrimination (git stash -- src/database): 13 of 14 cases fail before; the witness (no transaction, no V$TRANSACTION row) passes either way.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const SETUP = ['CREATE TABLE zx1 (a NUMBER PRIMARY KEY, b NUMBER);', 'CREATE TABLE zx2 (a NUMBER, b NUMBER);', 'INSERT INTO zx1 SELECT LEVEL, LEVEL FROM dual CONNECT BY LEVEL <= 10;', 'INSERT INTO zx2 SELECT LEVEL, LEVEL FROM dual CONNECT BY LEVEL <= 10;', 'COMMIT;'];
const urec = async (...statements: string[]): Promise<number> => {
  const text = await sql(...SETUP, ...statements, 'SELECT used_urec FROM v$transaction;');
  return Number(/USED_UREC\s+-+\s+(\d+)/.exec(text)?.[1]);
};
const flat = (text: string) => text.replace(/\s+/g, ' ');

describe('V$TRANSACTION undo records', () => {
  it('witness: no transaction, no row', async () => {
    expect(flat(await sql(...SETUP, 'SELECT COUNT(*) FROM v$transaction;'))).toContain('COUNT(*) ---------- 0');
  });
  it.each([
    [['DELETE FROM zx1 WHERE a = 1;'], 2], [['DELETE FROM zx1 WHERE a <= 5;'], 6], [['DELETE FROM zx2 WHERE a <= 5;'], 1],
    [['UPDATE zx1 SET a = a + 100 WHERE a <= 3;'], 9], [['INSERT INTO zx1 SELECT LEVEL + 100, 1 FROM dual CONNECT BY LEVEL <= 5;'], 2],
    [['UPDATE zx1 SET b = b + 1 WHERE a <= 5;'], 1], [['UPDATE zx1 SET a = a + 100 WHERE a = 1;'], 3],
    [["INSERT INTO zx1 VALUES (101, 1);", "INSERT INTO zx1 VALUES (102, 1);"], 4],
    [['INSERT INTO zx1 SELECT LEVEL + 100, 1 FROM dual CONNECT BY LEVEL <= 5;', 'DELETE FROM zx1 WHERE a > 100;'], 8],
  ])('%j counts %i undo records', async (statements, expected) => { expect(await urec(...statements)).toBe(expected); });
  it('ROLLBACK TO SAVEPOINT gives the earlier count back', async () => {
    expect(await urec('INSERT INTO zx1 VALUES (101, 1);', 'SAVEPOINT s1;', 'UPDATE zx1 SET a = a + 100 WHERE a = 1;', 'ROLLBACK TO s1;')).toBe(2);
  });
});

describe('locks, kill session, local transaction id', () => {
  it('ROLLBACK after LOCK TABLE releases the TM lock; a following FOR UPDATE holds mode 3', async () => {
    const text = flat(await sql(...SETUP, 'LOCK TABLE zx1 IN EXCLUSIVE MODE;', 'ROLLBACK;', "SELECT COUNT(*) FROM v$lock WHERE sid = SYS_CONTEXT('USERENV','SID') AND type = 'TM';", 'SELECT a FROM zx1 WHERE a = 1 FOR UPDATE NOWAIT;', 'SELECT locked_mode FROM v$locked_object;'));
    expect(text).toContain('COUNT(*) ---------- 0');
    expect(text).toContain('LOCKED_MODE ----------- 3');
  });
  it('KILL SESSION of an unknown session is ORA-00026 beyond SESSIONS and ORA-00030 inside it', async () => {
    expect(await sql("ALTER SYSTEM KILL SESSION '99999,1';")).toContain('ORA-00026: missing or invalid session ID');
    expect(await sql("ALTER SYSTEM KILL SESSION '142,12345';")).toContain('ORA-00030: User session ID does not exist.');
  });
  it('DBMS_TRANSACTION.LOCAL_TRANSACTION_ID follows the transaction and V$TRANSACTION', async () => {
    const text = flat(await sql(...SETUP, "SELECT CASE WHEN dbms_transaction.local_transaction_id IS NULL THEN 'TRUE' ELSE 'FALSE' END t FROM dual;", 'INSERT INTO zx2 VALUES (99, 99);', "SELECT CASE WHEN dbms_transaction.local_transaction_id IS NULL THEN 'TRUE' ELSE 'FALSE' END t FROM dual;", "SELECT CASE WHEN dbms_transaction.local_transaction_id = xidusn || '.' || xidslot || '.' || xidsqn THEN 'TRUE' ELSE 'FALSE' END same FROM v$transaction;"));
    expect(text).toMatch(/T -+ TRUE/);
    expect(text).toMatch(/T -+ FALSE/);
    expect(text).toMatch(/SAME -+ TRUE/);
  });
});

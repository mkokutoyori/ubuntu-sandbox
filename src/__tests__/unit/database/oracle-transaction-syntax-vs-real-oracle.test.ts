/**
 * Transaction control against Oracle Database Free 23.26.4 (docker): COMMIT WORK, COMMIT COMMENT '...' and COMMIT WRITE [IMMEDIATE|BATCH] [WAIT|NOWAIT] were syntax errors (the failed COMMIT left the transaction open, so a following
 * SET TRANSACTION answered ORA-01453), ROLLBACK WORK too; `SET TRANSACTION NAME 'x'` was swallowed - it begins the transaction and V$TRANSACTION.NAME reads it back; ALTER SESSION SET ISOLATION_LEVEL accepted anything (ORA-02183 with the
 * marker one column in, and `READ COMMITTED` was read as the single word READ); the ORA-01456 text is "insert/delete/update" (slashes, 19c); the heading of a package function written without parentheses is its last name
 * (`select dbms_transaction.local_transaction_id from dual` prints LOCAL_TRANSACTION_ID).
 * Not closed (TODO.md): ISOLATION LEVEL SERIALIZABLE does not change what a statement sees; COMMENT and WRITE are accepted and have no observable effect (as for a local transaction on Oracle); V$TRANSACTION lacks 40 columns.
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before; the witness (a plain COMMIT) passes either way.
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
const flat = (text: string) => text.replace(/\s+/g, ' ');
const LAB = ['CREATE TABLE t (a NUMBER);', 'INSERT INTO t VALUES (1);'];

describe('COMMIT and ROLLBACK forms', () => {
  it('witness: a plain COMMIT', async () => {
    expect(await sql(...LAB, 'COMMIT;')).toContain('Commit complete.');
  });
  it('COMMIT WORK, COMMIT COMMENT and COMMIT WRITE', async () => {
    const out = await sql(...LAB, 'COMMIT WORK;', 'INSERT INTO t VALUES (2);', "COMMIT COMMENT 'hello';", 'INSERT INTO t VALUES (3);', 'COMMIT WRITE BATCH NOWAIT;', 'INSERT INTO t VALUES (4);', 'COMMIT WRITE IMMEDIATE WAIT;');
    expect(out.match(/Commit complete\./g)).toHaveLength(4);
    expect(out).not.toContain('ORA-00900');
  });
  it('ROLLBACK WORK', async () => {
    expect(flat(await sql(...LAB, 'COMMIT;', 'INSERT INTO t VALUES (2);', 'ROLLBACK WORK;', 'SELECT COUNT(*) FROM t;'))).toContain('Rollback complete. COUNT(*) ---------- 1');
  });
  it('a COMMIT form is a complete transaction end: SET TRANSACTION follows', async () => {
    const out = await sql(...LAB, "COMMIT COMMENT 'x';", 'SET TRANSACTION READ ONLY;');
    expect(out).toContain('Transaction set.');
    expect(out).not.toContain('ORA-01453');
  });
});

describe('SET TRANSACTION and isolation level', () => {
  it('SET TRANSACTION NAME is read back by V$TRANSACTION once the transaction holds undo, and not before (19c)', async () => {
    expect(flat(await sql('COLUMN name FORMAT a10', ...LAB, 'COMMIT;', "SET TRANSACTION NAME 'tx1';", 'SELECT name FROM v$transaction;'))).toContain('no rows selected');
    expect(flat(await sql('COLUMN name FORMAT a10', ...LAB, 'COMMIT;', "SET TRANSACTION NAME 'tx1';", 'INSERT INTO t VALUES (9);', 'SELECT name FROM v$transaction;'))).toContain('NAME ---------- tx1');
  });
  it('ORA-01456 names its three verbs with slashes', async () => {
    const asOrdinaryUser = await sql('CREATE USER z_ro IDENTIFIED BY z_ro QUOTA UNLIMITED ON users;', 'GRANT CREATE SESSION, CREATE TABLE TO z_ro;', 'CONNECT z_ro/z_ro', ...LAB, 'COMMIT;', 'SET TRANSACTION READ ONLY;', 'INSERT INTO t VALUES (2);');
    expect(flat(asOrdinaryUser)).toContain('ORA-01456: may not perform insert/delete/update operation inside a READ ONLY transaction');
  });
  it('ALTER SESSION SET ISOLATION_LEVEL accepts READ COMMITTED, refuses SERIALIZABLE for SYS and the rest', async () => {
    const out = await sql('ALTER SESSION SET ISOLATION_LEVEL = SERIALIZABLE;', 'ALTER SESSION SET ISOLATION_LEVEL = READ COMMITTED;', 'ALTER SESSION SET ISOLATION_LEVEL = nonsense;');
    expect(out.match(/Session altered\./g)).toHaveLength(1);
    expect(out).toContain('ERROR:\nORA-08178: illegal SERIALIZABLE clause specified for user INTERNAL');
    expect(out).toContain('ALTER SESSION SET ISOLATION_LEVEL = nonsense\n'+' '.repeat(36)+'*\nERROR at line 1:\nORA-02183: valid options: ISOLATION_LEVEL { SERIALIZABLE | READ COMMITTED }');
  });
  it('a package function without parentheses is headed by its last name', async () => {
    expect(await sql('SELECT dbms_transaction.local_transaction_id FROM dual;')).toMatch(/^LOCAL_TRANSACTION_ID/m);
  });
});

/**
 * Transactions and locks against V$TRANSACTION, V$LOCK, V$LOCKED_OBJECT, V$MYSTAT and V$SESSION, measured on Oracle Database Free 23.26.4 (docker) with one script run on both sides:
 * the lock views numbered the locked table with a private counter (50023) instead of its DBA_OBJECTS.OBJECT_ID, V$LOCK never listed the TX lock of an open transaction, V$MYSTAT.SID
 * named another session than V$SESSION, a SET TRANSACTION READ ONLY appeared in V$TRANSACTION (Oracle gives it no undo segment) and a VARCHAR2(2) column kept the header TYPE where
 * SQL*Plus cuts it to the column width (TY).
 * Discrimination (git stash of the tracked sources): see the commit message.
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

beforeEach(async () => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
  await sql('CREATE USER zzl IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;', 'CREATE TABLE zzl.t (a NUMBER PRIMARY KEY, b VARCHAR2(10));');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const count = (text: string) => Number(/COUNT\(\*\)\s+-+\s+(\d+)/.exec(text)![1]);

describe('locks of an open transaction', () => {
  it('V$LOCKED_OBJECT joins DBA_OBJECTS on the table it locks', async () => {
    const out = await sql('INSERT INTO zzl.t VALUES (1, \'a\');',
      "SELECT o.object_name, lo.locked_mode FROM v$locked_object lo JOIN dba_objects o ON o.object_id = lo.object_id WHERE o.owner = 'ZZL';");
    expect(flat(out)).toMatch(/OBJECT_NAME LOCKED_MODE -+ -+ T 3/);
  });

  it('V$LOCK lists the TM lock and the TX lock of the transaction', async () => {
    const out = await sql('INSERT INTO zzl.t VALUES (1, \'a\');',
      "SELECT type, lmode, request FROM v$lock WHERE type IN ('TM', 'TX') AND sid = (SELECT sid FROM v$mystat WHERE ROWNUM = 1) ORDER BY type;");
    expect(flat(out)).toMatch(/TY LMODE REQUEST -+ -+ -+ TM 3 0 TX 6 0/);
  });

  it('commit releases both (witness)', async () => {
    const out = await sql('INSERT INTO zzl.t VALUES (1, \'a\');', 'COMMIT;', 'SELECT COUNT(*) FROM v$locked_object;');
    expect(count(out)).toBe(0);
    expect(count(await sql("SELECT COUNT(*) FROM v$lock WHERE type = 'TX';"))).toBe(0);
  });
});

describe('the current session', () => {
  it('V$MYSTAT.SID is a row of V$SESSION', async () => {
    const out = await sql('SELECT COUNT(*) FROM v$session WHERE sid = (SELECT sid FROM v$mystat WHERE ROWNUM = 1);');
    expect(count(out)).toBe(1);
  });
});

describe('SET TRANSACTION READ ONLY', () => {
  it('has no undo segment, so no row in V$TRANSACTION', async () => {
    const out = await sql('SET TRANSACTION READ ONLY;', 'SELECT COUNT(*) FROM v$transaction;');
    expect(count(out)).toBe(0);
  });

  it('a read-write transaction does show one (witness)', async () => {
    const out = await sql('INSERT INTO zzl.t VALUES (1, \'a\');', 'SELECT COUNT(*) FROM v$transaction;');
    expect(count(out)).toBe(1);
  });
});

describe('SQL*Plus column headers', () => {
  it('cuts the header of a VARCHAR2(2) column to its width', async () => {
    const out = await sql('INSERT INTO zzl.t VALUES (1, \'a\');', "SELECT DISTINCT type FROM v$lock WHERE type = 'TM';");
    expect(out).toMatch(/^TY\s*$/m);
    expect(out).toMatch(/^TM\s*$/m);
  });
});

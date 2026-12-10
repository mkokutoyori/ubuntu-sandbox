/**
 * Transaction control against Oracle Database Free 23.26.4 (docker), b112 battery: a SAVEPOINT alone does not start a transaction (SET TRANSACTION may follow it), every SET TRANSACTION form starts one (a second one is ORA-01453),
 * COMMIT FORCE / ROLLBACK FORCE of an id nobody prepared is ORA-02058 (it was a syntax error), and SYS is not bound by a READ ONLY transaction (the INSERT works) while SET TRANSACTION ISOLATION LEVEL SERIALIZABLE
 * is ORA-08178 "for user INTERNAL".
 * Discrimination (git stash -- src/database): 6 of 7 cases fail before; the witness (a plain SET TRANSACTION READ ONLY at the start of a transaction) passes either way.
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
describe('transaction control', () => {
  it('WITNESS: SET TRANSACTION READ ONLY at the start', async () => {
    expect(await sql('COMMIT;', 'SET TRANSACTION READ ONLY;')).toContain('Transaction set.');
  });
  it('a SAVEPOINT alone does not start a transaction', async () => {
    const out = await sql('COMMIT;', 'SAVEPOINT s1;', 'SET TRANSACTION READ ONLY;');
    expect(out).toContain('Savepoint created.');
    expect(out).toContain('Transaction set.');
    expect(out).not.toContain('ORA-01453');
  });
  it('SET TRANSACTION READ WRITE starts the transaction', async () => {
    const out = await sql('COMMIT;', 'SET TRANSACTION READ WRITE;', "SET TRANSACTION NAME 'tx1';");
    expect(out).toContain('ORA-01453: SET TRANSACTION must be first statement of transaction');
  });
  it('COMMIT FORCE of an unknown id is ORA-02058', async () => {
    expect(await sql("COMMIT FORCE '1.2.3';")).toContain('ORA-02058: no prepared transaction found with ID 1.2.3');
  });
  it('ROLLBACK FORCE of an unknown id is ORA-02058', async () => {
    expect(await sql("ROLLBACK FORCE '1.2.3';")).toContain('ORA-02058: no prepared transaction found with ID 1.2.3');
  });
  it('SYS may write inside a READ ONLY transaction', async () => {
    const out = await sql('CREATE TABLE z_tx (a NUMBER);', 'COMMIT;', 'SET TRANSACTION READ ONLY;', 'INSERT INTO z_tx VALUES (9);');
    expect(out).toContain('1 row created.');
    expect(out).not.toContain('ORA-01456');
  });
  it('SYS cannot ask for SERIALIZABLE', async () => {
    expect(await sql('COMMIT;', 'SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;')).toContain('ORA-08178: illegal SERIALIZABLE clause specified for user INTERNAL');
  });
});

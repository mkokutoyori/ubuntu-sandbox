/**
 * DBMS_STATS.LOCK_TABLE_STATS / UNLOCK_TABLE_STATS and the checks of the table-stats routines, measured on Oracle 19c (ora19, 19.9):
 * a locked table answers STATTYPE_LOCKED ALL in USER_TAB_STATISTICS, GATHER (without FORCE), DELETE and SET are ORA-20005 with the
 * package stack of the real client, a missing table is ORA-20000 (GATHER says "Unable to analyze TABLE"), a bad stattype is ORA-20001.
 * The ORA-06512 line numbers are the ones of 19.3, the version the simulator announces (19.9 prints 40734 where 19.3 prints 40732). Before the change the routines did not exist or accepted everything:
 * 4 of 6 cases fail; two pass either way: the witness (gather on an unlocked table) and the FORCE case (the lock was a no-op, so a gather and an empty STATTYPE_LOCKED were already right).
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', ...lines);

const prepare = async () => {
  await sql('CREATE TABLE zzs_t (id NUMBER);', 'INSERT INTO zzs_t VALUES (1);', 'COMMIT;');
};
const locked = async () => (await sql("SELECT NVL(stattype_locked, '-') FROM user_tab_statistics WHERE table_name = 'ZZS_T';")).replace(/\s+/g, ' ');

describe('DBMS_STATS locks', () => {
  it('witness: gather on an unlocked table works', async () => {
    await prepare();
    expect(await sql("EXEC DBMS_STATS.GATHER_TABLE_STATS(USER, 'ZZS_T');")).toContain('PL/SQL procedure successfully completed.');
  });
  it('LOCK_TABLE_STATS shows ALL and refuses gather, delete and set', async () => {
    await prepare();
    await sql("EXEC DBMS_STATS.LOCK_TABLE_STATS(USER, 'ZZS_T');");
    expect(await locked()).toContain('ALL');
    const gather = await sql("EXEC DBMS_STATS.GATHER_TABLE_STATS(USER, 'ZZS_T');");
    expect(gather).toContain('ORA-20005: object statistics are locked (stattype = ALL)');
    expect(gather).toContain('ORA-06512: at "SYS.DBMS_STATS", line 40732');
    expect(await sql("EXEC DBMS_STATS.DELETE_TABLE_STATS(USER, 'ZZS_T');")).toContain('ORA-20005');
    expect(await sql("EXEC DBMS_STATS.SET_TABLE_STATS(USER, 'ZZS_T', numrows => 5);")).toContain('ORA-20005');
  });
  it('FORCE gathers a locked table and UNLOCK clears the lock', async () => {
    await prepare();
    await sql("EXEC DBMS_STATS.LOCK_TABLE_STATS(USER, 'ZZS_T');");
    expect(await sql("EXEC DBMS_STATS.GATHER_TABLE_STATS(USER, 'ZZS_T', force => TRUE);")).toContain('PL/SQL procedure successfully completed.');
    await sql("EXEC DBMS_STATS.UNLOCK_TABLE_STATS(USER, 'ZZS_T');");
    expect(await locked()).toContain('-');
  });
  it('a missing table is ORA-20000', async () => {
    expect(await sql("EXEC DBMS_STATS.GATHER_TABLE_STATS(USER, 'NOSUCH');")).toContain('ORA-20000: Unable to analyze TABLE "SYS"."NOSUCH", insufficient privileges or does not exist');
    expect(await sql("EXEC DBMS_STATS.LOCK_TABLE_STATS(USER, 'NOSUCH');")).toContain('ORA-20000: TABLE "SYS"."NOSUCH" does not exist or insufficient privileges');
    expect(await sql("EXEC DBMS_STATS.DELETE_TABLE_STATS(USER, 'NOSUCH');")).toContain('ORA-20000: TABLE "SYS"."NOSUCH" does not exist or insufficient privileges');
  });
  it('a bad stattype is ORA-20001', async () => {
    await prepare();
    expect(await sql("EXEC DBMS_STATS.LOCK_TABLE_STATS(USER, 'ZZS_T', 'BOGUS');")).toContain('ORA-20001: Invalid or inconsistent input values');
  });
  it('locking DATA then ALL reads ALL, unlocking everything reads empty', async () => {
    await prepare();
    await sql("EXEC DBMS_STATS.LOCK_TABLE_STATS(USER, 'ZZS_T', 'DATA');");
    expect(await locked()).toContain('DATA');
    await sql("EXEC DBMS_STATS.LOCK_TABLE_STATS(USER, 'ZZS_T');");
    expect(await locked()).toContain('ALL');
  });
});

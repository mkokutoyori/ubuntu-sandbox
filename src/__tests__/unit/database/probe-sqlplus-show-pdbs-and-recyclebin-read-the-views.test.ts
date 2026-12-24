/**
 * Probe — SHOW PDBS and SHOW RECYCLEBIN answer what V$PDBS and
 * USER_RECYCLEBIN answer, because they ARE those queries.
 *
 * Measured before the change: SHOW PDBS answered `SP2-0158: unknown SHOW
 * option "pdbs"` while V$PDBS listed the pluggable databases; inside a PDB
 * V$PDBS still listed every PDB; `SELECT ... FROM recyclebin` answered
 * ORA-00942 while SHOW RECYCLEBIN listed the dropped tables, which it read
 * from the catalogue with its own sort (oldest drop first) and its own
 * rendering of the drop time; `_PRIVILEGE` was empty for every
 * administrative connection but SYSDBA; a SYSOPER connection read every
 * fixed view.
 *
 * Measured on the real clients (captures kept outside the repository):
 * Oracle Free 23.26 (a CDB) for SHOW PDBS: a blank line, then
 * `    CON_ID CON_NAME                       OPEN MODE  RESTRICTED`, the
 * dashes 10/30/10/10 and one row per PDB (the capture prints under SET TAB
 * ON; expanded to spaces it is the text below), only the current PDB from
 * inside a PDB, where V$PDBS also returns that PDB alone; SYSDBA,
 * SYSBACKUP and SYSDG get the table; SYSOPER (user PUBLIC) and SYSKM get
 * `ERROR:`, ORA-00942 on V_$PDBS and `SP2-1545: This feature requires
 * Database availability.`; an ordinary user, even with the DBA role or
 * SELECT on V_$PDBS, gets `SP2-0382: The SHOW PDBS command is not
 * available`. Oracle 19c 19.3 (a non-CDB) for the rest: SP2-0640 then
 * SP2-0641 under /nolog, SP2-0382 for an ordinary user, `DEFINE _PRIVILEGE
 * = "AS SYSBACKUP" (CHAR)` (and AS SYSOPER, AS SYSDBA), the RECYCLEBIN
 * public synonym of SYS.USER_RECYCLEBIN, SHOW RECYCLEBIN sorted by
 * original name then the most recent drop first (two drops in the same
 * second keep their drop order), CREATETIME the creation time of the dropped
 * table where the simulator wrote the drop time (`2026-12-19:20:39:44
 * 2026-12-19:20:39:47` for a table dropped three seconds after its
 * creation), and ORA-00942 on V$INSTANCE, V$SESSION and V$DATABASE for a
 * SYSOPER connection.
 *
 * Discrimination with `git stash push -- src/database`: 11 of the 13 cases
 * fail before the change. Pass either way: the WITNESS (SHOW RECYCLEBIN of a
 * user who dropped nothing prints nothing, as on 19c), and "lists what the
 * view lists" (structural: SHOW RECYCLEBIN and DBA_RECYCLEBIN each rendered
 * the drop time with the same expression; the case now guards that SHOW
 * reads the view rather than a second rendering).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ShellFactory } from '@/shell/ShellFactory';
import { reinstallDefaultShells } from '@/shell/registerDefaults';
import type { IShell } from '@/shell/IShell';

reinstallDefaultShells();

const at = (time: string): number => Date.parse(`2026-12-19T${time}Z`);

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'DB');
  server.getSystemClock().set(at('20:23:50'));
});

const launch = (line: string): IShell => ShellFactory.create('sqlplus', { device: server, user: 'oracle', launchLine: line } as never);
const type = async (shell: IShell, line: string): Promise<string[]> => [...(await shell.processLine(line)).output];
const typeAll = async (shell: IShell, lines: readonly string[]): Promise<void> => { for (const line of lines) await type(shell, line); };

const PDBS_HEADER = [
  '    CON_ID CON_NAME                       OPEN MODE  RESTRICTED',
  '---------- ------------------------------ ---------- ----------',
];
const SEED_ROW = '         2 PDB$SEED                       READ ONLY  NO';
const PDB_ROW = '         3 ORCLPDB1                       READ WRITE NO';

async function userWithDroppedTables(): Promise<IShell> {
  const dba = launch('sqlplus / as sysdba');
  await typeAll(dba, ['CREATE USER rbu IDENTIFIED BY rbu;', 'GRANT CREATE SESSION, CREATE TABLE, UNLIMITED TABLESPACE, DBA TO rbu;']);
  await type(dba, 'CONNECT rbu/rbu');
  return dba;
}

describe('SHOW PDBS is the V$PDBS query of an administrative connection', () => {
  it('lists every PDB from the root, after a blank line', async () => {
    const dba = launch('sqlplus / as sysdba');
    expect(await type(dba, 'SHOW PDBS')).toEqual(['', ...PDBS_HEADER, SEED_ROW, PDB_ROW]);
  });

  it('lists the current PDB alone from inside it, as V$PDBS then does', async () => {
    const dba = launch('sqlplus / as sysdba');
    await type(dba, 'ALTER SESSION SET CONTAINER = ORCLPDB1;');
    expect(await type(dba, 'SHOW PDBS')).toEqual(['', ...PDBS_HEADER, PDB_ROW]);
    expect((await type(dba, 'SELECT con_id FROM v$pdbs;')).filter((line) => /^\s+\d+$/.test(line)).map((line) => line.trim())).toEqual(['3']);
  });

  it('answers a SYSBACKUP connection with the table', async () => {
    const backup = launch('sqlplus / as sysbackup');
    expect(await type(backup, 'SHOW PDBS')).toEqual(['', ...PDBS_HEADER, SEED_ROW, PDB_ROW]);
  });

  it('runs the query for SYSOPER, which may not read V$PDBS', async () => {
    const operator = launch('sqlplus / as sysoper');
    expect(await type(operator, 'SHOW PDBS')).toEqual(['ERROR:', 'ORA-00942: table or view does not exist', 'SP2-1545: This feature requires Database availability.']);
  });

  it('is not available to an ordinary connection, even one holding DBA', async () => {
    const user = await userWithDroppedTables();
    expect(await type(user, 'SHOW PDBS')).toEqual(['SP2-0382: The SHOW PDBS command is not available']);
  });

  it('requires a connection', async () => {
    const nolog = launch('sqlplus /nolog');
    expect(await type(nolog, 'SHOW PDBS')).toEqual(['SP2-0640: Not connected', 'SP2-0641: "SHOW PDBS" requires connection to server']);
  });
});

describe('the connection privilege the client remembers', () => {
  it('names every administrative privilege in _PRIVILEGE', async () => {
    expect(await type(launch('sqlplus / as sysbackup'), 'DEFINE _PRIVILEGE')).toEqual(['DEFINE _PRIVILEGE      = "AS SYSBACKUP" (CHAR)']);
    expect(await type(launch('sqlplus / as sysoper'), 'DEFINE _PRIVILEGE')).toEqual(['DEFINE _PRIVILEGE      = "AS SYSOPER" (CHAR)']);
  });

  it('gives a SYSOPER connection no fixed view', async () => {
    const operator = launch('sqlplus / as sysoper');
    expect(await type(operator, 'SELECT status FROM v$instance;')).toContain('ORA-00942: table or view does not exist');
  });
});

describe('SHOW RECYCLEBIN is the USER_RECYCLEBIN query', () => {
  it('reads RECYCLEBIN, the public synonym of USER_RECYCLEBIN', async () => {
    const user = await userWithDroppedTables();
    await typeAll(user, ['CREATE TABLE t1 (a NUMBER);', 'DROP TABLE t1;']);
    const viaSynonym = await type(user, 'SELECT original_name, type FROM recyclebin;');
    expect(viaSynonym).not.toContain('ORA-00942: table or view does not exist');
    expect(viaSynonym).toEqual(await type(user, 'SELECT original_name, type FROM user_recyclebin;'));
  });

  it('puts the most recent drop of a name first', async () => {
    const user = await userWithDroppedTables();
    await typeAll(user, ['CREATE TABLE t1 (a NUMBER);', 'DROP TABLE t1;']);
    server.getSystemClock().set(at('20:23:58'));
    await typeAll(user, ['CREATE TABLE t1 (b NUMBER);', 'DROP TABLE t1;', 'CREATE TABLE t0 (c NUMBER);', 'DROP TABLE t0;']);
    const rows = (await type(user, 'SHOW RECYCLEBIN')).slice(2).map((line) => [line.slice(0, 16).trim(), line.slice(61)]);
    expect(rows).toEqual([['T0', '2026-12-19:20:23:58'], ['T1', '2026-12-19:20:23:58'], ['T1', '2026-12-19:20:23:50']]);
  });

  it('lists what the view lists, with the drop time the view renders', async () => {
    const user = await userWithDroppedTables();
    await typeAll(user, ['CREATE TABLE t1 (a NUMBER);', 'DROP TABLE t1;']);
    const shown = (await type(user, 'SHOW RECYCLEBIN'))[2];
    const [binName, droptime] = (await type(user, "SELECT object_name || ' ' || droptime FROM user_recyclebin WHERE type = 'TABLE';"))
      .find((line) => line.startsWith('BIN$'))!.split(' ');
    expect(shown).toBe(`T1               ${binName} TABLE        ${droptime}`);
  });

  it('keeps the creation time of the dropped table apart from its drop time', async () => {
    const user = await userWithDroppedTables();
    await type(user, 'CREATE TABLE t1 (a NUMBER);');
    server.getSystemClock().set(at('20:23:53'));
    await type(user, 'DROP TABLE t1;');
    expect(await type(user, 'SELECT createtime, droptime FROM user_recyclebin;')).toContain('2026-12-19:20:23:50 2026-12-19:20:23:53');
  });

  it('WITNESS — prints nothing for a user who dropped nothing', async () => {
    const user = await userWithDroppedTables();
    expect(await type(user, 'SHOW RECYCLEBIN')).toEqual([]);
  });
});

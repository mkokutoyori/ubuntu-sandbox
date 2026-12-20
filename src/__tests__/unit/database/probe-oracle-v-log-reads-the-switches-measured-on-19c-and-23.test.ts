/**
 * V$LOG, V$ARCHIVED_LOG and V$LOG_HISTORY describe the same log switches, measured on Oracle 19c (container ora19, non-CDB ORCLCDB, NOARCHIVELOG) and 23.26 FREE
 * (container ora, ARCHIVELOG). A group opens at a switch and closes at the next one: the CURRENT group has the FIRST_CHANGE# and FIRST_TIME of the switch that
 * opened it, NEXT_CHANGE# 9295429630892703743 (9.2954E+18 under the default NUMWIDTH) and no NEXT_TIME; an INACTIVE group of sequence n carries the FIRST_CHANGE#,
 * FIRST_TIME, NEXT_CHANGE# and NEXT_TIME of the V$ARCHIVED_LOG row of sequence n (23.26: group 2, sequence 11, 4752258 2026-12-19 16:16:14 / 5798060 20:22:23
 * in both views) and of its V$LOG_HISTORY row, and its NEXT_CHANGE# is the FIRST_CHANGE# of the next group. V$LOG_HISTORY records every switch, archived or not:
 * the 19c database runs NOARCHIVELOG, has no V$ARCHIVED_LOG row, and lists sequences 16 to 18 there; its INACTIVE groups say ARCHIVED NO. A group added by
 * `alter database add logfile` (19c, group 9, dropped afterwards) is UNUSED with SEQUENCE# 0, ARCHIVED YES, FIRST_CHANGE# 0, NEXT_CHANGE# 0 and no times.
 * The simulator printed 100 + SEQUENCE# and 101 + SEQUENCE# with the constant 2026-01-01 for every group, ARCHIVED NO for an UNUSED group of a NOARCHIVELOG
 * database, and built V$LOG_HISTORY from the archived logs, so a NOARCHIVELOG database had no history.
 * Discriminated with git stash on src/database: 4 of the 5 cases fall; the one that passes either way is the WITNESS (the status cycle of the groups across
 * switches, CURRENT then ACTIVE or INACTIVE, which the change does not touch).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { SimulationClock, installSimulationClock, __resetSimulationClock } from '@/events/SimulationClock';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

const MEASURED_START_MS = Date.UTC(2026, 11, 19, 16, 16, 14);

function lab() {
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); resetAllOracleInstances();
  const clock = installSimulationClock(new SimulationClock({ startPump: () => () => undefined, originMs: MEASURED_START_MS }));
  const server = new LinuxServer('linux-server', 'DB1');
  const sql = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']).subShell;
  const say = (statement: string): string => sql.processLine(statement).output.join('\n');
  const rows = (statement: string): string[][] => {
    say('SET PAGESIZE 0 FEEDBACK OFF LINESIZE 400');
    say("ALTER SESSION SET NLS_DATE_FORMAT='YYYY-MM-DD HH24:MI:SS';");
    return say(statement).split('\n').map(row => row.trim()).filter(row => row !== '').map(row => row.split('|'));
  };
  const switches = async (count: number): Promise<void> => {
    for (let index = 0; index < count; index++) {
      await clock.advance(3_600_000);
      say('ALTER SYSTEM SWITCH LOGFILE;');
    }
  };
  const archivelogMode = (): void => {
    for (const line of ['SHUTDOWN IMMEDIATE;', 'STARTUP MOUNT;', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) say(line);
  };
  const groups = (): string[][] => rows("select group# || '|' || sequence# || '|' || archived || '|' || status || '|' || first_change# || '|' || first_time || '|' || next_change# || '|' || next_time from v$log order by sequence#;");
  return { say, rows, switches, archivelogMode, groups };
}

afterEach(() => { __resetSimulationClock(); });

describe('V$LOG, V$ARCHIVED_LOG and V$LOG_HISTORY read the same switches', () => {
  it('the CURRENT group opens at the last switch, has no NEXT_TIME and the measured NEXT_CHANGE#', async () => {
    const { say, switches, groups } = lab();
    await switches(2);
    const all = groups();
    const current = all.find(group => group[3] === 'CURRENT')!;
    const previous = all.find(group => Number(group[1]) === Number(current[1]) - 1)!;
    expect([current[4], current[5]]).toEqual([previous[6], previous[7]]);
    expect(current[7]).toBe('');
    expect(say("select next_change# from v$log where status = 'CURRENT';")).toContain('9.2954E+18');
  });

  it('a switched-out group carries the V$ARCHIVED_LOG and V$LOG_HISTORY values of its sequence, and chains to the next group', async () => {
    const { rows, switches, archivelogMode, groups } = lab();
    archivelogMode();
    await switches(3);
    const closed = groups().filter(group => group[3] !== 'CURRENT' && group[3] !== 'UNUSED');
    expect(closed.length).toBeGreaterThanOrEqual(2);
    for (const [, sequence, archived, , firstChange, firstTime, nextChange, nextTime] of closed) {
      expect(archived).toBe('YES');
      expect(rows(`select first_change# || '|' || first_time || '|' || next_change# || '|' || next_time from v$archived_log where sequence# = ${sequence};`)).toEqual([[firstChange, firstTime, nextChange, nextTime]]);
      expect(rows(`select first_change# || '|' || first_time || '|' || next_change# from v$log_history where sequence# = ${sequence};`)).toEqual([[firstChange, firstTime, nextChange]]);
    }
    const all = groups();
    for (let index = 1; index < all.length; index++) expect(all[index][4]).toBe(all[index - 1][6]);
  });

  it('a NOARCHIVELOG database keeps the history of every switch, with no archived log, and its groups are not archived', async () => {
    const { rows, switches, groups } = lab();
    await switches(3);
    expect(rows("select count(*) from v$archived_log;")).toEqual([['0']]);
    const history = rows("select sequence# || '|' || first_change# || '|' || next_change# from v$log_history order by sequence#;");
    expect(history.map(([sequence]) => Number(sequence))).toEqual([1, 2, 3]);
    for (let index = 1; index < history.length; index++) expect(history[index][1]).toBe(history[index - 1][2]);
    expect(groups().filter(group => group[3] === 'INACTIVE' || group[3] === 'ACTIVE').map(group => group[2])).toEqual(['NO', 'NO']);
  });

  it('a group never written is UNUSED with sequence 0, ARCHIVED YES, zero SCNs and no times', () => {
    const { say, groups } = lab();
    say("ALTER DATABASE ADD LOGFILE GROUP 9 '/tmp/redo09.log' SIZE 50M;");
    const unused = groups().filter(group => group[3] === 'UNUSED');
    expect(unused.map(group => group[0])).toContain('9');
    for (const group of unused) expect(group.slice(1)).toEqual(['0', 'YES', 'UNUSED', '0', '', '0', '']);
  });

  it('WITNESS: the groups go CURRENT then ACTIVE or INACTIVE as the switches turn', async () => {
    const { switches, groups } = lab();
    const before = groups().find(group => group[3] === 'CURRENT')![0];
    await switches(1);
    const after = groups();
    expect(after.find(group => group[3] === 'CURRENT')![0]).not.toBe(before);
    expect(['ACTIVE', 'INACTIVE']).toContain(after.find(group => group[0] === before)![3]);
  });
});

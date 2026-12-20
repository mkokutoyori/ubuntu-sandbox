/**
 * OPEN RESETLOGS, measured on Oracle 19c (a throwaway copy of container ora19, ORCLCDB, put in ARCHIVELOG, three opens with RESETLOGS after
 * `recover database until cancel`). Before the open, group 1 held sequence 22 (CURRENT); after it:
 * - V$LOG: group 1 CURRENT, SEQUENCE# 1, FIRST_CHANGE# and FIRST_TIME = V$DATABASE.RESETLOGS_CHANGE# and RESETLOGS_TIME (3505374, 07:22:01); groups 2 and 3
 *   UNUSED, SEQUENCE# 0, ARCHIVED YES, 0 / no time. The second open was made while group 2 was CURRENT and group 1 came back CURRENT again.
 * - the log that was current is archived under the OLD incarnation: /…/arch/1_22_1251791253.dbf, RESETLOGS_CHANGE# 1920977 and RESETLOGS_ID 1251791253 of the
 *   parent, NEXT_CHANGE# 3505374 (the new RESETLOGS_CHANGE#), STAMP 1252480921 (the new RESETLOGS_ID: same second). V$LOG_HISTORY gets no row for it (21 rows
 *   before and after; the same for sequence 2 at the second open).
 * - the next switch archives 1_1_1252480921.dbf and adds the V$LOG_HISTORY row of sequence 1 with RESETLOGS_CHANGE# 3505374.
 * - V$DATABASE_INCARNATION (columns of `desc` on 19c): the new incarnation is CURRENT, the previous one PARENT, PRIOR_RESETLOGS_CHANGE#/TIME and
 *   PRIOR_INCARNATION# point at it, the first incarnation has 0 / no time / 0, RESETLOGS_ID is the stamp of RESETLOGS_TIME, CON_ID 0, and
 *   FLASHBACK_DATABASE_ALLOWED is NO with flashback off; with flashback on, the CURRENT incarnation says YES, and after another RESETLOGS the parent during
 *   which flashback was on keeps YES while older ones say NO.
 * - ARCHIVE LOG LIST: oldest, next and current sequence 1.
 * The simulator kept the sequence (V$LOG still read sequence 4 CURRENT and INACTIVE groups), archived the old current log at the next switch under the NEW
 * RESETLOGS_ID with a V$LOG_HISTORY row, and had no V$DATABASE_INCARNATION (ORA-00942).
 * Once sequences restart, two incarnations hold the same sequence numbers. Measured on the same 19c copy with five incarnations: LIST ARCHIVELOG SEQUENCE 1,
 * FROM SEQUENCE 1 and UNTIL SEQUENCE 25 list only the log of the current incarnation (1_1_1252481295.dbf), CROSSCHECK ARCHIVELOG SEQUENCE 1 checks that one
 * log, BACKUP ARCHIVELOG SEQUENCE 2 fails with RMAN-20242 when only a parent incarnation holds sequence 2, while LIST ARCHIVELOG ALL, FROM SCN 1 and BACKUP
 * ARCHIVELOG ALL take the logs of every incarnation (LIST ARCHIVELOG FROM SCN is not accepted by the simulator yet, recorded in TODO). So UNTIL SEQUENCE names the log of the current incarnation, and a backed-up log is the same log only with
 * the same low SCN, else BACKUP ... NOT BACKED UP skips the new sequence 1 and UNTIL SEQUENCE 2 reads the old sequence 2.
 * Discriminated with git stash on src/database and src/terminal: 8 of the 9 cases fall; the one that passes either way is the WITNESS (an OPEN RESETLOGS after
 * RECOVER DATABASE UNTIL CANCEL is accepted and creates a new incarnation in RMAN's LIST INCARNATION, which the change does not touch).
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

const MEASURED_START_MS = Date.UTC(2026, 11, 20, 7, 20, 54);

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
      await clock.advance(60_000);
      say('ALTER SYSTEM SWITCH LOGFILE;');
    }
  };
  const archivelogMode = (): void => {
    for (const line of ['SHUTDOWN IMMEDIATE;', 'STARTUP MOUNT;', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) say(line);
  };
  const openResetlogs = async (): Promise<string> => {
    for (const line of ['SHUTDOWN IMMEDIATE;', 'STARTUP MOUNT;', 'RECOVER DATABASE UNTIL CANCEL']) say(line);
    await clock.advance(60_000);
    return say('ALTER DATABASE OPEN RESETLOGS;');
  };
  const rman = (script: string): Promise<string> =>
    server.executeCommand(`printf '%s\\n' ${script.split('\n').map(line => `"${line}"`).join(' ')} | rman target /`);
  const groups = (): string[][] => rows("select group# || '|' || sequence# || '|' || archived || '|' || status || '|' || first_change# || '|' || first_time from v$log order by group#;");
  const database = (): string[] => rows("select resetlogs_change# || '|' || resetlogs_time from v$database;")[0];
  const archived = (): string[][] => rows("select stamp || '|' || name || '|' || sequence# || '|' || resetlogs_change# || '|' || resetlogs_id || '|' || first_change# || '|' || next_change# from v$archived_log order by recid;");
  const history = (): string[][] => rows("select sequence# || '|' || first_change# || '|' || next_change# || '|' || resetlogs_change# from v$log_history order by recid;");
  const incarnations = (): string[][] => rows("select incarnation# || '|' || resetlogs_change# || '|' || resetlogs_time || '|' || prior_resetlogs_change# || '|' || prior_resetlogs_time || '|' || status || '|' || resetlogs_id || '|' || prior_incarnation# || '|' || flashback_database_allowed || '|' || con_id from v$database_incarnation order by incarnation#;");
  return { say, rows, switches, archivelogMode, openResetlogs, rman, groups, database, archived, history, incarnations };
}

afterEach(() => { __resetSimulationClock(); });

describe('OPEN RESETLOGS restarts the log sequence under a new incarnation', () => {
  it('restarts the online logs at sequence 1 in group 1, the other groups UNUSED', async () => {
    const { switches, archivelogMode, openResetlogs, groups, database } = lab();
    archivelogMode();
    await switches(4);
    await openResetlogs();
    const [resetChange, resetTime] = database();
    expect(groups()).toEqual([
      ['1', '1', 'NO', 'CURRENT', resetChange, resetTime],
      ['2', '0', 'YES', 'UNUSED', '0', ''],
      ['3', '0', 'YES', 'UNUSED', '0', ''],
    ]);
  });

  it('archives the log that was current under the old incarnation, without a V$LOG_HISTORY row', async () => {
    const { switches, archivelogMode, openResetlogs, archived, history, incarnations } = lab();
    archivelogMode();
    await switches(3);
    const historyBefore = history();
    await openResetlogs();
    const [parent, current] = incarnations();
    const last = archived()[archived().length - 1];
    expect(last[2]).toBe('4');
    expect(last[1]).toMatch(new RegExp(`/1_4_${parent[6]}\\.dbf$`));
    expect([last[3], last[4], last[6], last[0]]).toEqual([parent[1], parent[6], current[1], current[6]]);
    expect(history()).toEqual(historyBefore);
  });

  it('archives sequence 1 under the new RESETLOGS_ID at the next switch and records it in V$LOG_HISTORY', async () => {
    const { switches, archivelogMode, openResetlogs, archived, history, incarnations } = lab();
    archivelogMode();
    await switches(2);
    await openResetlogs();
    await switches(1);
    const current = incarnations()[1];
    const last = archived()[archived().length - 1];
    expect([last[2], last[4], last[5]]).toEqual(['1', current[6], current[1]]);
    expect(last[1]).toMatch(new RegExp(`/1_1_${current[6]}\\.dbf$`));
    expect(history()[history().length - 1]).toEqual(['1', current[1], last[6], current[1]]);
  });

  it('lists the incarnations in V$DATABASE_INCARNATION with the 19c columns', async () => {
    const { say, archivelogMode, openResetlogs, incarnations, database } = lab();
    archivelogMode();
    await openResetlogs();
    const [first, second] = incarnations();
    const [resetChange, resetTime] = database();
    expect(first).toEqual(['1', '1', first[2], '0', '', 'PARENT', first[6], '0', 'NO', '0']);
    expect(second).toEqual(['2', resetChange, resetTime, '1', first[2], 'CURRENT', second[6], '1', 'NO', '0']);
    expect(Number(second[6])).toBeGreaterThan(Number(first[6]));
    say('SET PAGESIZE 100 FEEDBACK ON');
    expect(say('select * from v$database_incarnation;').split('\n')[1]).toMatch(/^INCARNATION# RESETLOGS_CHANGE# RESETLOGS_TIME\s+PRIOR_RESETLOGS_CHANGE# PRIOR_RESETLOGS_TIM STATUS  RESETLOGS_ID PRIOR_INCARNATION# FLASHBACK_DATABASE_ALLOWED\s+CON_ID$/);
  });

  it('says YES in FLASHBACK_DATABASE_ALLOWED for the incarnations the flashback logs reach', async () => {
    const { say, archivelogMode, openResetlogs, incarnations } = lab();
    archivelogMode();
    await openResetlogs();
    say('ALTER DATABASE FLASHBACK ON;');
    say('CREATE TABLE system.marks (id NUMBER);');
    say('INSERT INTO system.marks VALUES (1);');
    say('COMMIT;');
    expect(incarnations().map(row => [row[5], row[8]])).toEqual([['PARENT', 'NO'], ['CURRENT', 'YES']]);
    await openResetlogs();
    expect(incarnations().map(row => [row[5], row[8]])).toEqual([['PARENT', 'NO'], ['PARENT', 'YES'], ['CURRENT', 'YES']]);
  });

  it('counts ARCHIVE LOG LIST from sequence 1 again', async () => {
    const { say, switches, archivelogMode, openResetlogs } = lab();
    archivelogMode();
    await switches(3);
    await openResetlogs();
    const list = say('ARCHIVE LOG LIST');
    expect(list).toMatch(/^Oldest online log sequence\s+1$/m);
    expect(list).toMatch(/^Next log sequence to archive\s+1$/m);
    expect(list).toMatch(/^Current log sequence\s+1$/m);
  });

  it('backs up the new sequence 1 although the sequence 1 of the parent incarnation is backed up, and reads UNTIL SEQUENCE in the current incarnation', async () => {
    const { switches, archivelogMode, openResetlogs, rman } = lab();
    archivelogMode();
    await switches(2);
    await rman('backup archivelog all;');
    await openResetlogs();
    await rman('backup database;');
    await switches(3);
    const again = await rman('backup archivelog all not backed up 1 times;');
    const recids = [...again.matchAll(/input archived log thread=1 sequence=(\d+) RECID=(\d+)/g)].map(match => `${match[1]}:${match[2]}`);
    expect(recids).toEqual(['4:4', '1:5', '2:6', '3:7', '4:8']);
    const until = await rman('run { set until sequence 2 thread 1; restore database preview; }');
    expect(until).toMatch(/List of Backup Sets/);
    expect(until).not.toMatch(/RMAN-20208/);
  });

  it('reads SEQUENCE, FROM SEQUENCE and UNTIL SEQUENCE in the current incarnation, ALL in every incarnation', async () => {
    const { switches, archivelogMode, openResetlogs, rman, incarnations } = lab();
    archivelogMode();
    await switches(3);
    await openResetlogs();
    await switches(1);
    const current = incarnations()[1][6];
    const names = (listing: string): string[] => [...listing.matchAll(/Name: \S+\/(1_\d+_\d+)\.dbf/g)].map(match => match[1]);
    const parent = incarnations()[0][6];
    const everyLog = [`1_1_${parent}`, `1_2_${parent}`, `1_3_${parent}`, `1_4_${parent}`, `1_1_${current}`];
    expect(names(await rman('list archivelog sequence 1;'))).toEqual([`1_1_${current}`]);
    expect(names(await rman('list archivelog from sequence 1;'))).toEqual([`1_1_${current}`]);
    expect(names(await rman('list archivelog until sequence 25;'))).toEqual([`1_1_${current}`]);
    expect(names(await rman('list archivelog all;'))).toEqual(everyLog);
    expect(await rman('crosscheck archivelog sequence 1;')).toMatch(/^Crosschecked 1 objects$/m);
    expect(await rman('backup archivelog sequence 2;')).toMatch(/RMAN-20242: specification does not match any archived log in the repository/);
  });

  it('WITNESS: an OPEN RESETLOGS after RECOVER DATABASE UNTIL CANCEL is accepted and RMAN lists the new incarnation', async () => {
    const { archivelogMode, openResetlogs, rman } = lab();
    archivelogMode();
    expect(await openResetlogs()).toMatch(/Database altered\./);
    expect(await rman('list incarnation;')).toMatch(/^2\s+2\s+\S+\s+\d+\s+CURRENT\s+\d+/m);
  });
});

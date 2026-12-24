/**
 * The SCN forms of an archived log range, measured with RMAN 19.9.1 on a throwaway ARCHIVELOG copy of the 19c container (five incarnations, eight
 * archived logs: sequences 19-22 of incarnation 2, 1-2 of incarnation 3, 1 of incarnation 4, 1 of incarnation 5):
 * - LIST ARCHIVELOG FROM SCN n keeps the logs whose NEXT_CHANGE# is greater than n (FROM SCN 3504486, the NEXT_CHANGE# of sequence 20, starts at
 *   sequence 21; FROM SCN 3504485 starts at 20), whatever their incarnation;
 * - UNTIL SCN m keeps the logs whose FIRST_CHANGE# is lower than m (UNTIL SCN 3504486, the FIRST_CHANGE# of sequence 21, stops at 20; UNTIL SCN 3506415
 *   takes sequence 1 of incarnation 4, whose FIRST_CHANGE# is 3506414, and not the one of incarnation 5);
 * - FROM n UNTIL m with m not above n lists the log holding n (FROM 3504486 UNTIL 3504486 and FROM 3504487 UNTIL 3504486 both list sequence 21, whose
 *   range is 3504486-3504519), so the upper bound acts as at least n + 1; SCN BETWEEN a AND b lists what FROM a UNTIL b lists;
 * - nothing in range: `specification does not match any archived log in the repository` (LIST, CROSSCHECK), `... any backup ...` (LIST BACKUP OF);
 * - LIST BACKUP OF ARCHIVELOG narrows the rows of each set by their Low SCN, LIST COPY OF ARCHIVELOG, CROSSCHECK, CHANGE ... UNAVAILABLE and RESTORE ...
 *   PREVIEW select the same logs;
 * - THREAD after an SCN range is a syntax error, `found "thread"` (a keyword, no RMAN-01008): after LIST ARCHIVELOG FROM SCN 1 the expected words are
 *   `all, backed, completed, device, for, guid, incarnation, like, recoverable, tag, until, ;` (no `until` after a closed range), after CROSSCHECK
 *   ARCHIVELOG FROM SCN 1 `all, backed, completed, device, guid, incarnation, like, tag, until, ;`; BACKUP ARCHIVELOG FROM SCN 1 THREAD 1 is refused too;
 * - `list archivelog from scn 1 until 5` is `found "integer": expecting one of: "scn"` at column 34, `list archivelog scn between 1` is `found ";":
 *   expecting one of: "and"` at column 30.
 * The simulator refused every SCN form of LIST, CROSSCHECK, DELETE and CHANGE as an unknown command, took FROM SCN as NEXT_CHANGE# >= n and UNTIL SCN as
 * FIRST_CHANGE# <= m where it read them (BACKUP and RESTORE ARCHIVELOG), ignored UNTIL SCN in BACKUP ARCHIVELOG, accepted THREAD after an SCN range in
 * BACKUP and RESTORE, and printed `thread` as a bad identifier.
 * Discriminated with git stash on src/terminal: every case falls but the WITNESS (LIST ARCHIVELOG ALL lists the logs of every incarnation and FROM
 * SEQUENCE those of the current one, which the change does not touch).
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

interface Log { readonly first: number; readonly next: number }

async function lab() {
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); resetAllOracleInstances();
  const clock = installSimulationClock(new SimulationClock({ startPump: () => () => undefined, originMs: Date.UTC(2026, 11, 20, 7, 20, 54) }));
  const server = new LinuxServer('linux-server', 'DB1');
  const sql = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']).subShell;
  const say = (statement: string): string => sql.processLine(statement).output.join('\n');
  const switches = async (count: number): Promise<void> => {
    for (let index = 0; index < count; index++) { await clock.advance(60_000); say('ALTER SYSTEM SWITCH LOGFILE;'); }
  };
  for (const line of ['SHUTDOWN IMMEDIATE;', 'STARTUP MOUNT;', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) say(line);
  await switches(4);
  for (const line of ['SHUTDOWN IMMEDIATE;', 'STARTUP MOUNT;', 'RECOVER DATABASE UNTIL CANCEL']) say(line);
  await clock.advance(60_000);
  say('ALTER DATABASE OPEN RESETLOGS;');
  await switches(2);
  say('SET PAGESIZE 0 FEEDBACK OFF LINESIZE 400');
  const logs: Log[] = say("select first_change# || '|' || next_change# from v$archived_log order by recid;")
    .split('\n').map(row => row.trim()).filter(row => row !== '').map(row => { const [first, next] = row.split('|').map(Number); return { first, next }; });
  const rman = (statement: string): Promise<string> => server.executeCommand(`printf '%s\\n' "${statement}" | rman target /`);
  const keys = async (statement: string): Promise<number[]> =>
    [...(await rman(statement)).matchAll(/^(\d+)\s+1\s+\d+\s+[AUX]\s/gm)].map(match => Number(match[1]));
  return { logs, rman, keys };
}

afterEach(() => { __resetSimulationClock(); });

describe('SCN ranges of archived logs', () => {
  it('FROM SCN n keeps the logs whose NEXT_CHANGE# is above n, in every incarnation', async () => {
    const { logs, keys } = await lab();
    expect(logs).toHaveLength(7);
    expect(await keys(`list archivelog from scn ${logs[1].next};`)).toEqual([3, 4, 5, 6, 7]);
    expect(await keys(`list archivelog from scn ${logs[1].next - 1};`)).toEqual([2, 3, 4, 5, 6, 7]);
  });

  it('UNTIL SCN m keeps the logs whose FIRST_CHANGE# is below m, in every incarnation', async () => {
    const { logs, keys } = await lab();
    expect(await keys(`list archivelog until scn ${logs[2].first};`)).toEqual([1, 2]);
    expect(await keys(`list archivelog until scn ${logs[2].first + 1};`)).toEqual([1, 2, 3]);
    expect(await keys(`list archivelog until scn ${logs[5].first + 1};`)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('a window that does not rise above FROM SCN lists the log holding it, and SCN BETWEEN is FROM ... UNTIL', async () => {
    const { logs, keys, rman } = await lab();
    expect(await keys(`list archivelog from scn ${logs[2].first} until scn ${logs[2].first};`)).toEqual([3]);
    expect(await keys(`list archivelog from scn ${logs[3].first} until scn ${logs[2].first};`)).toEqual([4]);
    expect(await keys(`list archivelog scn between ${logs[0].next} and ${logs[1].next};`)).toEqual([2]);
    expect(await keys(`list archivelog from scn ${logs[0].next} until scn ${logs[1].next};`)).toEqual([2]);
    expect(await rman('list archivelog from scn 99999999;')).toContain('specification does not match any archived log in the repository');
  });

  it('BACKUP, LIST BACKUP OF, LIST COPY OF, CROSSCHECK, CHANGE and RESTORE PREVIEW read the same window', async () => {
    const { logs, keys, rman } = await lab();
    const backup = await rman(`backup archivelog from scn ${logs[1].next} until scn ${logs[3].next};`);
    expect([...backup.matchAll(/input archived log thread=1 sequence=(\d+)/g)].map(match => Number(match[1]))).toEqual([3, 4]);
    const listed = await rman(`list backup of archivelog until scn ${logs[3].first};`);
    expect([...listed.matchAll(/^ {2}1 {4}(\d+)\s+(\d+)\s/gm)].map(match => [Number(match[1]), Number(match[2])])).toEqual([[3, logs[2].first]]);
    expect(await rman('list backup of archivelog from scn 99999999;')).toContain('specification does not match any backup in the repository');
    expect(await keys(`list copy of archivelog from scn ${logs[4].next};`)).toEqual([6, 7]);
    const crosscheck = await rman(`crosscheck archivelog scn between ${logs[0].next} and ${logs[1].next};`);
    expect(crosscheck).toContain('Crosschecked 1 objects');
    expect(crosscheck).toMatch(/archived log file name=\S+\/1_2_\d+\.dbf RECID=2 /);
    const changed = await rman(`change archivelog from scn ${logs[5].next} unavailable;`);
    expect(changed).toContain('Changed 1 objects to UNAVAILABLE status');
    expect(changed).toMatch(/RECID=7 /);
    expect(await keys(`restore archivelog scn between ${logs[0].next} and ${logs[1].next} preview;`)).toEqual([2]);
  });

  it('THREAD after an SCN range is a syntax error on the keyword, and BACKUP does not run it', async () => {
    const { rman } = await lab();
    const list = await rman('list archivelog from scn 1 thread 1;');
    expect(list).toContain('RMAN-01009: syntax error: found "thread": expecting one of: "all, backed, completed, device, for, guid, incarnation, like, recoverable, tag, until, ;"');
    expect(list).toContain('RMAN-01007: at line 1 column 28 file: standard input');
    expect(list).not.toContain('RMAN-01008');
    expect(await rman('list archivelog until scn 5 thread 1;')).toContain('found "thread": expecting one of: "all, backed, completed, device, for, guid, incarnation, like, recoverable, tag, ;"');
    expect(await rman('crosscheck archivelog from scn 1 thread 1;')).toContain('found "thread": expecting one of: "all, backed, completed, device, guid, incarnation, like, tag, until, ;"');
    const backup = await rman('backup archivelog from scn 1 thread 1;');
    expect(backup).toContain('RMAN-01009: syntax error');
    expect(backup).not.toContain('Starting backup');
    const restore = await rman('restore archivelog from scn 1 thread 1 preview;');
    expect(restore).toContain('RMAN-01009: syntax error');
    expect(restore).not.toContain('Starting restore');
  });

  it('an SCN range cut short names the word it expected', async () => {
    const { rman } = await lab();
    const until = await rman('list archivelog from scn 1 until 5;');
    expect(until).toContain('RMAN-01009: syntax error: found "integer": expecting one of: "scn"');
    expect(until).toContain('RMAN-01007: at line 1 column 34 file: standard input');
    const between = await rman('list archivelog scn between 1;');
    expect(between).toContain('RMAN-01009: syntax error: found ";": expecting one of: "and"');
    expect(between).toContain('RMAN-01007: at line 1 column 30 file: standard input');
  });

  it('WITNESS: LIST ARCHIVELOG ALL lists every incarnation and FROM SEQUENCE the current one', async () => {
    const { keys } = await lab();
    expect(await keys('list archivelog all;')).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(await keys('list archivelog from sequence 1;')).toEqual([6, 7]);
  });
});

/**
 * An Oracle STAMP is one number computed one way, measured on Oracle 19c (container ora19, RMAN 19.9.1, non-CDB ORCLCDB) and 23.26 FREE (container ora): the
 * stamp of a wall time is ((((((year-1988)*12+month0)*31+day-1)*24+hour)*60+minute)*60+second, over the machine's wall clock. 19c: V$BACKUP_SET STAMP 1252446764
 * for COMPLETION_TIME 2026-12-19 21:52:44, SET_STAMP 1252446763 for START_TIME 21:52:43, V$BACKUP_PIECE carries both, `delete noprompt backup tag` prints
 * `RECID=1 STAMP=1252446764`, FORMAT '/tmp/st_%s_%t_%U' named the piece st_3_1252447193_035adkup_1_1 for SET_COUNT 3, SET_STAMP 1252447193 (and set 1 of stamp
 * 1252446763 was 015adkhb): %t is SET_STAMP and %u is the base-32 of (SET_COUNT mod 1024)·2^30 + SET_STAMP mod 2^30 on eight digits. 23.26: V$ARCHIVED_LOG STAMP
 * 1252441345 for COMPLETION_TIME 20:22:25, V$LOG_HISTORY STAMP 1252441343 for the NEXT_TIME 20:22:23 of the same sequence, `validate archivelog` prints
 * `input archived log thread=1 sequence=11 RECID=11 STAMP=1252441345` (the RECID/STAMP of the V$ARCHIVED_LOG row), FIRST_TIME of a sequence is the NEXT_TIME of the
 * previous one, RESETLOGS_CHANGE#/RESETLOGS_TIME of both views are V$DATABASE's and RESETLOGS_ID 1246941607 is the stamp of RESETLOGS_TIME 2026-10-18 04:40:07.
 * RMAN 23.26 changed the piece name, and the simulator follows the 19c it announces: the same FORMAT gave st_2_1797718422_02mc0lol_2_1_1 for SET_STAMP 1252448021
 * (%U = %u_%s_%p_%c, %t = Unix seconds of the start). The simulator had four answers: the views Unix seconds (SESSION_STAMP and V$LOG_HISTORY raw milliseconds), RMAN seconds since 1988-01-01 UTC, the archived log
 * lines of RMAN the Unix time of the command, %t Unix seconds and %u a base-36 slice; V$ARCHIVED_LOG had no STAMP and NEXT_TIME = COMPLETION_TIME = FIRST_TIME,
 * V$LOG_HISTORY a RESETLOGS_TIME of 2026-01-01, V$BACKUP_PIECE numbered its rows where RMAN prints the piece key, and %U carried the set number.
 * Discriminated with git stash on src/terminal and src/database: 6 of the 8 cases fall. Two pass either way, by construction: the structural case (the definition
 * reproduces the five captured pairs, it reads no simulator code) and the WITNESS (V$BACKUP_PIECE and V$BACKUP_DATAFILE join V$BACKUP_SET on SET_STAMP and
 * SET_COUNT and LIST BACKUP names the piece V$BACKUP_PIECE lists, which held with any unit as long as the three views shared it).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';
import { SimulationClock, installSimulationClock, __resetSimulationClock } from '@/events/SimulationClock';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

const MEASURED_START_MS = Date.UTC(2026, 11, 19, 21, 52, 43);

function stampOf(wall: string): number {
  const [year, month, day, hour, minute, second] = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(wall)!.slice(1).map(Number);
  return (((((year - 1988) * 12 + month - 1) * 31 + day - 1) * 24 + hour) * 60 + minute) * 60 + second;
}

function shortNameOf(setCount: number, setStamp: number): string {
  return ((setCount % 1024) * 2 ** 30 + setStamp % 2 ** 30).toString(32).padStart(8, '0');
}

async function lab(zone?: string) {
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); resetAllOracleInstances();
  installSimulationClock(new SimulationClock({ startPump: () => () => undefined, originMs: MEASURED_START_MS }));
  const server = new LinuxServer('linux-server', 'DB1');
  if (zone !== undefined) await server.executeCommand(`timedatectl set-timezone ${zone}`);
  const sql = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']).subShell;
  const rows = (statement: string): string[][] => {
    sql.processLine('SET PAGESIZE 0 FEEDBACK OFF LINESIZE 400');
    sql.processLine("ALTER SESSION SET NLS_DATE_FORMAT='YYYY-MM-DD HH24:MI:SS';");
    return sql.processLine(statement).output.join('\n').split('\n').map(row => row.trim()).filter(row => row !== '').map(row => row.split('|'));
  };
  const rman = (...lines: string[]): string => {
    const shell = ReactiveRmanSubShell.create(server, ['target', '/']).subShell;
    return lines.map(line => shell.processLine(line).output.join('\n')).join('\n');
  };
  const archivelogMode = (): void => {
    for (const line of ['SHUTDOWN IMMEDIATE;', 'STARTUP MOUNT;', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;', 'ALTER SYSTEM SWITCH LOGFILE;', 'ALTER SYSTEM SWITCH LOGFILE;', 'ALTER SYSTEM SWITCH LOGFILE;']) sql.processLine(line);
  };
  return { rows, rman, archivelogMode };
}

afterEach(() => { __resetSimulationClock(); });

describe('an Oracle STAMP is the stamp of a wall time, wherever it is printed', () => {
  it('structural: the measured definition reproduces the five captured pairs', () => {
    expect(stampOf('2026-12-19 21:52:44')).toBe(1252446764);
    expect(stampOf('2026-12-19 21:52:43')).toBe(1252446763);
    expect(stampOf('2026-12-19 20:22:25')).toBe(1252441345);
    expect(stampOf('2026-12-19 20:22:23')).toBe(1252441343);
    expect(stampOf('2026-10-18 04:40:07')).toBe(1246941607);
    expect([shortNameOf(1, 1252446763), shortNameOf(3, 1252447193)]).toEqual(['015adkhb', '035adkup']);
  });

  it('V$BACKUP_SET STAMP and SET_STAMP are the stamps of COMPLETION_TIME and START_TIME', async () => {
    const { rows, rman } = await lab();
    rman("backup current controlfile tag 'STAMPTEST';");
    const sets = rows("select stamp || '|' || set_stamp || '|' || completion_time || '|' || start_time from v$backup_set order by recid;");
    expect(sets.length).toBeGreaterThan(0);
    for (const [stamp, setStamp, completion, start] of sets) {
      expect(Number(stamp)).toBe(stampOf(completion));
      expect(Number(setStamp)).toBe(stampOf(start));
    }
  });

  it('DELETE prints the RECID and STAMP V$BACKUP_PIECE lists for the piece', async () => {
    const { rows, rman } = await lab();
    rman("backup current controlfile tag 'STAMPTEST';");
    const pieces = rows("select recid || '|' || stamp || '|' || handle || '|' || completion_time from v$backup_piece where tag = 'STAMPTEST';");
    expect(pieces).toHaveLength(1);
    const [recid, stamp, handle, completion] = pieces[0];
    expect(Number(stamp)).toBe(stampOf(completion));
    expect(rman("delete noprompt backup tag 'STAMPTEST';")).toContain(`backup piece handle=${handle} RECID=${recid} STAMP=${stamp}`);
  });

  it('FORMAT %t is SET_STAMP and %u packs SET_COUNT and SET_STAMP in base 32', async () => {
    const { rows, rman } = await lab();
    rman("backup current controlfile format '/tmp/st_%s_%t_%U' tag 'FMTPROBE';");
    const [[setCount, setStamp, handle]] = rows("select s.set_count || '|' || s.set_stamp || '|' || p.handle from v$backup_set s join v$backup_piece p on p.set_stamp = s.set_stamp and p.set_count = s.set_count where p.tag = 'FMTPROBE';");
    expect(handle).toBe(`/tmp/st_${setCount}_${setStamp}_${shortNameOf(Number(setCount), Number(setStamp))}_1_1`);
  });

  it('V$ARCHIVED_LOG STAMP is the stamp of COMPLETION_TIME, and VALIDATE prints that RECID and STAMP', async () => {
    const { rows, rman, archivelogMode } = await lab();
    archivelogMode();
    const logs = rows("select sequence# || '|' || recid || '|' || stamp || '|' || completion_time from v$archived_log order by recid;");
    expect(logs.length).toBeGreaterThanOrEqual(3);
    for (const [, , stamp, completion] of logs) expect(Number(stamp)).toBe(stampOf(completion));
    const printed = rman('validate archivelog all;');
    for (const [sequence, recid, stamp] of logs) expect(printed).toContain(`input archived log thread=1 sequence=${sequence} RECID=${recid} STAMP=${stamp}`);
  });

  it('V$LOG_HISTORY STAMP is the stamp of NEXT_TIME, sequences chain their times, RESETLOGS is the one of V$DATABASE', async () => {
    const { rows, archivelogMode } = await lab();
    archivelogMode();
    const archived = rows("select sequence# || '|' || first_time || '|' || next_time || '|' || resetlogs_change# || '|' || resetlogs_time || '|' || resetlogs_id from v$archived_log order by recid;");
    const history = rows("select sequence# || '|' || stamp || '|' || first_time || '|' || resetlogs_change# || '|' || resetlogs_time from v$log_history order by recid;");
    const [[resetlogsChange, resetlogsTime]] = rows("select resetlogs_change# || '|' || resetlogs_time from v$database;");
    expect(history).toHaveLength(archived.length);
    archived.forEach(([sequence, firstTime, nextTime, change, time, resetlogsId], index) => {
      if (index > 0) expect(firstTime).toBe(archived[index - 1][2]);
      expect([change, time, Number(resetlogsId)]).toEqual([resetlogsChange, resetlogsTime, stampOf(resetlogsTime)]);
      expect(history[index]).toEqual([sequence, String(stampOf(nextTime)), firstTime, resetlogsChange, resetlogsTime]);
    });
  });

  it('on a machine in Africa/Douala the stamps follow the wall clock, in the views and in RMAN alike', async () => {
    const { rows, rman } = await lab('Africa/Douala');
    rman("backup current controlfile tag 'STAMPTEST';");
    const [[recid, stamp, completion]] = rows("select recid || '|' || stamp || '|' || completion_time from v$backup_piece where tag = 'STAMPTEST';");
    const [[sysdate]] = rows('select sysdate from dual;');
    expect(completion.slice(0, 13)).toBe(sysdate.slice(0, 13));
    expect(Number(stamp)).toBe(stampOf(completion));
    expect(rman("delete noprompt backup tag 'STAMPTEST';")).toContain(`RECID=${recid} STAMP=${stamp}`);
  });

  it('WITNESS: V$BACKUP_PIECE and V$BACKUP_DATAFILE join V$BACKUP_SET, and LIST BACKUP names the piece', async () => {
    const { rows, rman } = await lab();
    rman("backup current controlfile tag 'STAMPTEST';");
    const joined = rows("select p.handle || '|' || d.file# from v$backup_set s join v$backup_piece p on p.set_stamp = s.set_stamp and p.set_count = s.set_count join v$backup_datafile d on d.set_stamp = s.set_stamp and d.set_count = s.set_count where p.tag = 'STAMPTEST';");
    expect(joined).toHaveLength(1);
    expect(rman('list backup of controlfile;')).toContain(`Piece Name: ${joined[0][0]}`);
  });
});

/*
 * Probe: what SQL*Plus prints around STARTUP and SHUTDOWN, and how it lays out a row wider than LINESIZE, measured on the Oracle Free reference
 * (SQL*Plus 23.26.4.0.0, captures d1, l1-l4 of 10 December 2026; the 19c image was no longer on the machine, and 23ai adds a "Help:" line under each
 * error that 19c does not print, so the error blocks below keep the 19c form: the message, then two blank lines).
 *   - STARTUP and SHUTDOWN print their report with no blank line before or after it, and print it under SET FEEDBACK OFF too (the simulator framed it with
 *     blank lines like "Table created." and dropped it when FEEDBACK was OFF);
 *   - SHUTDOWN ABORT prints "ORACLE instance shut down." alone (the simulator also printed "Database closed." and "Database dismounted.");
 *   - SHUTDOWN on a mounted database prints ORA-01109 then "Database dismounted.", on a started instance ORA-01507, each followed by the two blank lines of an
 *     error block (the simulator printed neither error);
 *   - a STARTUP whose mount step fails ends on ORA-00205 and the two blank lines; STARTUP on a running instance prints ORA-01081 alone, without blank lines;
 *   - STARTUP RESTRICT prints "Database opened." and nothing after it (the simulator added "Database opened in restricted mode.");
 *   - SHUTDOWN of a stopped instance is "ERROR:" then ORA-01034 (the simulator framed the ORA-01034 line with blank lines); the ORA-27101 and the lines after it
 *     are recorded in TODO.md [sqlplus-logon-banner-rest];
 *   - STARTUP and SHUTDOWN typed by an account connected without SYSDBA or SYSOPER are ORA-01031 (the simulator let SYSTEM shut the database down).
 * The capture the report came from was SELECT * FROM ALL_USERS at LINESIZE 80 and DESCRIBE ALL_USERS at LINESIZE 1000: the reference lays them out the way the
 * simulator does (each record cut over four lines with its four heading lines, a page per record at PAGESIZE 14, and a DESCRIBE whose Name column takes the
 * width LINESIZE gives it: 41/8/28 at 80, 65/8/44 at 120, 113/8/76 at 200, 593/8/396 at 1000). The CREATED column is 18 wide on 23ai and 9 on 19c, where the
 * simulator was measured before; those layout cases are witnesses.
 * Discriminated with git stash on src: 13 of 16 cases fall before the change. The three that pass either way are witnesses: the wide-row layout, the DESCRIBE
 * widths, and SHOW SGA, whose SGA block is now the one STARTUP prints rather than a second writing of it.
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

const CLOSED = ['Database closed.', 'Database dismounted.', 'ORACLE instance shut down.'];

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'DB');
});

const sqlplus = (line = 'sqlplus / as sysdba'): IShell => ShellFactory.create('sqlplus', { device: server, user: 'oracle', launchLine: line } as never);
const type = async (shell: IShell, line: string): Promise<string[]> => [...(await shell.processLine(line)).output];
const underlines = (lines: readonly string[]): number[][] => lines
  .filter((line) => /^ ?-+( -+)*$/.test(line))
  .map((line) => line.trim().split(' ').map((group) => group.length));

describe('STARTUP and SHUTDOWN report', () => {
  it('SHUTDOWN IMMEDIATE prints its three lines and no blank line', async () => {
    expect(await type(sqlplus(), 'SHUTDOWN IMMEDIATE')).toEqual(CLOSED);
  });

  it('STARTUP prints the started line, a blank line, the SGA block SHOW SGA prints, mounted and opened, and nothing after', async () => {
    const shell = sqlplus();
    const sga = await type(shell, 'SHOW SGA');
    await type(shell, 'SHUTDOWN IMMEDIATE');
    expect(await type(shell, 'STARTUP')).toEqual(['ORACLE instance started.', '', ...sga.slice(1), 'Database mounted.', 'Database opened.']);
  });

  it('SET FEEDBACK OFF does not silence the report', async () => {
    const shell = sqlplus();
    await type(shell, 'SET FEEDBACK OFF');
    expect(await type(shell, 'SHUTDOWN IMMEDIATE')).toEqual(CLOSED);
  });

  it('SHUTDOWN ABORT prints the instance line alone', async () => {
    expect(await type(sqlplus(), 'SHUTDOWN ABORT')).toEqual(['ORACLE instance shut down.']);
  });

  it('SHUTDOWN of a mounted database: ORA-01109 as an error block, then dismounted', async () => {
    const shell = sqlplus();
    await type(shell, 'SHUTDOWN IMMEDIATE');
    await type(shell, 'STARTUP MOUNT');
    expect(await type(shell, 'SHUTDOWN IMMEDIATE')).toEqual([
      'ORA-01109: database not open', '', '', 'Database dismounted.', 'ORACLE instance shut down.',
    ]);
  });

  it('SHUTDOWN of a started instance: ORA-01507 as an error block', async () => {
    const shell = sqlplus();
    await type(shell, 'SHUTDOWN IMMEDIATE');
    await type(shell, 'STARTUP NOMOUNT');
    expect(await type(shell, 'SHUTDOWN IMMEDIATE')).toEqual(['ORA-01507: database not mounted', '', '', 'ORACLE instance shut down.']);
  });

  it('a STARTUP whose mount step fails ends on ORA-00205 and the error block', async () => {
    const shell = sqlplus();
    await type(shell, 'SHUTDOWN IMMEDIATE');
    await server.executeCommand('rm -f /u01/app/oracle/oradata/ORCL/control01.ctl /u01/app/oracle/oradata/ORCL/control02.ctl');
    const out = await type(shell, 'STARTUP');
    expect(out.slice(-3)).toEqual(['ORA-00205: error in identifying control file, check alert log for more info', '', '']);
  });

  it('STARTUP on a running instance prints ORA-01081 alone', async () => {
    expect(await type(sqlplus(), 'STARTUP')).toEqual(['ORA-01081: cannot start already-running ORACLE - shut it down first']);
  });

  it('STARTUP RESTRICT ends on Database opened.', async () => {
    const shell = sqlplus();
    await type(shell, 'SHUTDOWN IMMEDIATE');
    expect((await type(shell, 'STARTUP RESTRICT')).at(-1)).toBe('Database opened.');
  });

  it('SHUTDOWN of a stopped instance is ERROR: then ORA-01034', async () => {
    const shell = sqlplus();
    await type(shell, 'SHUTDOWN ABORT');
    expect(await type(shell, 'SHUTDOWN IMMEDIATE')).toEqual(['ERROR:', 'ORA-01034: ORACLE not available', '', '']);
  });

  it('witness: SHOW SGA prints a blank line and the SGA block', async () => {
    expect(await type(sqlplus(), 'SHOW SGA')).toEqual([
      '', expect.stringMatching(/^Total System Global Area +\d+ bytes$/),
      ...['Fixed Size', 'Variable Size', 'Database Buffers', 'Redo Buffers'].map((area) => expect.stringMatching(new RegExp(`^${area} +\\d+ bytes$`))),
    ]);
  });
});

describe('STARTUP and SHUTDOWN need SYSDBA or SYSOPER', () => {
  it('SHUTDOWN typed by SYSTEM is ORA-01031', async () => {
    expect(await type(sqlplus('sqlplus system/oracle'), 'SHUTDOWN IMMEDIATE')).toEqual(['ORA-01031: insufficient privileges', '', '']);
  });

  it('STARTUP typed by SYSTEM is ORA-01031', async () => {
    expect(await type(sqlplus('sqlplus system/oracle'), 'STARTUP')).toEqual(['ORA-01031: insufficient privileges', '', '']);
  });

  it('the database is still open after the refusal', async () => {
    const shell = sqlplus('sqlplus system/oracle');
    await type(shell, 'SHUTDOWN IMMEDIATE');
    expect(await type(shell, 'SELECT status FROM v$instance;')).toContain('OPEN');
  });
});

describe('the rows of the report the capture came from', () => {
  it('witness: SELECT * FROM ALL_USERS at LINESIZE 80 cuts each record over four lines, a page per record', async () => {
    const out = await type(sqlplus(), 'SELECT * FROM all_users WHERE rownum <= 3;');
    expect(underlines(out)).toEqual(Array.from({ length: 3 }, () => [[80], [10, 9, 3, 1, 3], [80], [3, 3, 3, 3, 3, 3]]).flat());
    expect(out.filter((line) => line === 'USERNAME')).toHaveLength(3);
  });

  it('witness: DESCRIBE gives its Name column the width LINESIZE leaves', async () => {
    const shell = sqlplus();
    const widths: number[][] = [];
    for (const linesize of [80, 120, 200, 1000]) {
      await type(shell, `SET LINESIZE ${linesize}`);
      widths.push(...underlines(await type(shell, 'DESCRIBE all_users')));
    }
    expect(widths).toEqual([[41, 8, 28], [65, 8, 44], [113, 8, 76], [593, 8, 396]]);
  });
});

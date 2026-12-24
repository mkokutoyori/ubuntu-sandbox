/**
 * STARTUP, SHUTDOWN and ALTER DATABASE OPEN as typed in RMAN, measured on RMAN 23.26.4 (container ora, pty transcripts): the first SHUTDOWN of a session prints `using target database control file
 * instead of recovery catalog`; STARTUP of a stopped instance prints `connected to target database (not started)` first (not STARTUP FORCE), then `Oracle instance started`, `database mounted`
 * and `database opened` as far as it goes, then a blank line, `Total System Global Area` with its number right-aligned to column 38, a blank line and the four other SGA lines; `ALTER DATABASE OPEN`
 * prints `Statement processed` only (the simulator also printed `database opened`, and the SGA lines came before `database mounted` with a different alignment).
 * Discriminated with git stash on src/terminal: 4 of the 5 cases fall; the STARTUP FORCE case passes either way (it is the witness that the connect line is not printed for FORCE).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
});

function session() {
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  return { lines: (line: string): string[] => created.subShell.processLine(line).output };
}

describe('instance control output', () => {
  it('the first SHUTDOWN of a session prints the repository notice', () => {
    const lines = session().lines('SHUTDOWN IMMEDIATE;');
    expect(lines.slice(0, 4)).toEqual(['using target database control file instead of recovery catalog', 'database closed', 'database dismounted', 'Oracle instance shut down']);
  });

  it('STARTUP MOUNT after a shutdown prints the connect line, the states, then the SGA block with a right-aligned number', () => {
    const s = session();
    s.lines('SHUTDOWN IMMEDIATE;');
    const lines = s.lines('STARTUP MOUNT;');
    expect(lines.slice(0, 4)).toEqual(['connected to target database (not started)', 'Oracle instance started', 'database mounted', '']);
    expect(lines[4]).toMatch(/^Total System Global Area {2,}\d+ bytes$/);
    expect(lines[4].length - ' bytes'.length).toBe(38);
    expect(lines[5]).toBe('');
    expect(lines.slice(6).map(line => line.split(' ')[0])).toEqual(['Fixed', 'Variable', 'Database', 'Redo']);
    expect(lines.slice(6).every(line => line.length - ' bytes'.length === 38)).toBe(true);
  });

  it('STARTUP prints database opened between database mounted and the SGA block', () => {
    const s = session();
    s.lines('SHUTDOWN IMMEDIATE;');
    const lines = s.lines('STARTUP;');
    expect(lines.slice(0, 5)).toEqual(['connected to target database (not started)', 'Oracle instance started', 'database mounted', 'database opened', '']);
  });

  it('STARTUP FORCE does not print the connect line', () => {
    const s = session();
    s.lines('SHUTDOWN IMMEDIATE;');
    expect(s.lines('STARTUP FORCE;')[0]).toBe('Oracle instance started');
  });

  it('STARTUP MOUNT stops at MOUNT and ALTER DATABASE OPEN prints Statement processed only', () => {
    const s = session();
    s.lines('SHUTDOWN IMMEDIATE;');
    expect(s.lines('STARTUP MOUNT;')).not.toContain('database opened');
    expect(s.lines('ALTER DATABASE OPEN;')).toEqual(['Statement processed']);
  });
});

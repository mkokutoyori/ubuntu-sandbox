/**
 * SET statements and channel handling inside a RUN block, measured on RMAN 23.26.4 (container ora, FREE).
 * `set until scn|time|sequence` answers `executing command: SET until clause` (19.3, the release the simulator announces; RMAN 23 adds the kind between parentheses) (a double-quoted time is accepted); `set newname` answers `executing command: SET NEWNAME`,
 * `set maxcorrupt` answers `SET MAX CORRUPT` followed by the repository notice (first repository command), `set backup copies`, `set archivelog destination`, `set autolocate`, `set nocfau` are accepted;
 * `set echo`, `set decryption`, `set encryption` are RMAN-03032 inside a block; `set dbid` on a mounted or open target is `executing command: SET DBID` then RMAN-03002 + RMAN-06188;
 * a second `allocate channel c1` in one block prints the first allocation and the release, then RMAN-03002 + RMAN-06013; `release channel` of an unknown alias prints nothing.
 * Discriminated with git stash on src/terminal: 16 of the 17 cases fall; the single witness (set command id answers its line) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const batch = (line: string): string => lab.prod.executeShellCommandSync(`printf '${line.replace(/'/g, "'\\''").replace(/%/g, '%%')}\\n' | rman target /`);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
});

describe('SET in a RUN block', () => {
  it('WITNESS — set command id answers its line', () => {
    expect(batch("run { set command id to 'abc'; }")).toContain('executing command: SET COMMAND ID');
  });
  it.each([
    ['set until scn 5', 'executing command: SET until clause\n'],
    ['set until time "sysdate"', 'executing command: SET until clause\n'],
    ['set until sequence 1', 'executing command: SET until clause\n'],
    ["set newname for datafile 1 to '/tmp/x.dbf'", 'executing command: SET NEWNAME'],
    ['set backup copies 2', 'executing command: SET BACKUP COPIES'],
    ["set archivelog destination to '/tmp'", 'executing command: SET ARCHIVELOG DESTINATION'],
    ['set autolocate on', 'executing command: SET autolocate'],
    ['set nocfau', 'executing command: SET NOCFAU'],
  ])('%s', (statement, line) => {
    const out = batch(`run { ${statement}; }`);
    expect(out).toContain(line);
    expect(out).not.toContain('RMAN-00569');
  });
  it('set maxcorrupt prints the repository notice after its line', () => {
    expect(batch('run { set maxcorrupt for datafile 1 to 5; }')).toContain('executing command: SET MAX CORRUPT\nusing target database control file instead of recovery catalog');
  });
  it.each(['set echo on', 'set echo off', "set decryption identified by 'x'", "set encryption on identified by 'x'"])('%s is refused in a block', (statement) => {
    expect(batch(`run { ${statement}; }`)).toContain('RMAN-03032: this option of set command needs to be used outside of a run block');
  });
  it('set dbid on an open target fails', () => {
    const out = batch('run { set dbid 5; }');
    expect(out).toMatch(/executing command: SET DBID\nRMAN-00571[\s\S]*RMAN-03002: failure of set command at [^\n]+\nRMAN-06188: cannot use command when connected to a mounted target database/);
  });
  it('a duplicate channel identifier fails after the first allocation', () => {
    const out = batch('run { allocate channel c1 device type disk; allocate channel c1 device type disk; }');
    expect(out).toMatch(/allocated channel: c1\nchannel c1: SID=\d+ device type=DISK\n\nreleased channel: c1\nRMAN-00571[\s\S]*RMAN-03002: failure of allocate command at [^\n]+\nRMAN-06013: duplicate channel identifier found: c1/);
  });
  it('releasing an unknown channel prints nothing', () => {
    expect(batch('run { release channel nosuch; }')).not.toContain('released channel');
  });
});

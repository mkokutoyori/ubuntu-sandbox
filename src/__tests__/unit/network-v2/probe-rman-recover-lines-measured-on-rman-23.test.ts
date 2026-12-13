/**
 * RECOVER after a RESTORE, measured on RMAN 23.26.4 (a throwaway container started from the image of `ora`; ARCHIVELOG, a full backup, three log switches, then `recover database` on a mounted database and `recover tablespace users` on a
 * tablespace taken offline immediate): the output is `starting media recovery`, one `archived log for thread 1 with sequence N is already on disk as file P` per log on disk, `recovery status time_needed <yyyy-mm-dd hh24:mi:ss, the time of the
 * restored backup>`, `archived log file name=<path of the first log> thread=1 sequence=N`, then `media recovery complete, elapsed time:`. There is no `recovering tablespace USERS` line (the simulator printed one). Which log the real tool
 * names on the last-but-one line is the first one in both transcripts (three logs on disk each time); the simulator names the first one too, without a second transcript to prove the rule.
 * Discriminated with git stash on src/terminal: 2 of the 3 cases fall; the one that passes either way is the witness (the log lines themselves).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  rman('backup database;');
  for (let index = 0; index < 3; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
});

const RECOVER_TABLESPACE = `run { sql "alter tablespace users offline immediate"; restore tablespace users; recover tablespace users; }`;

describe('recover after restore', () => {
  it('witness: the logs on disk are named one per line', () => {
    expect(rman(RECOVER_TABLESPACE).match(/archived log for thread 1 with sequence \d+ is already on disk as file \S+/g)?.length).toBe(3);
  });
  it('names the time of the restored backup and the first log applied', () => {
    const out = rman(RECOVER_TABLESPACE);
    expect(out).toMatch(/recovery status time_needed \d{4}-\d\d-\d\d \d\d:\d\d:\d\d\narchived log file name=\S+ thread=1 sequence=1\nmedia recovery complete, elapsed time: \d\d:\d\d:\d\d\n/);
    expect(out.indexOf('is already on disk as file')).toBeLessThan(out.indexOf('recovery status time_needed'));
  });
  it('prints no recovering tablespace line', () => {
    expect(rman(RECOVER_TABLESPACE)).not.toContain('recovering tablespace');
  });
});

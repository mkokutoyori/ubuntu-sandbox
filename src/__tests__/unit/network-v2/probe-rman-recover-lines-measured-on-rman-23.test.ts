/**
 * RECOVER after a RESTORE, measured on RMAN 23.26.4 (a throwaway container started from the image of `ora`; ARCHIVELOG, a full backup, three log switches, then `recover database` on a mounted database and `recover tablespace users` on a
 * tablespace taken offline immediate): the output is `starting media recovery`, one `archived log for thread 1 with sequence N is already on disk as file P` per log on disk, `recovery status time_needed <yyyy-mm-dd hh24:mi:ss, the time of the
 * restored backup>`, `archived log file name=<path of the first log> thread=1 sequence=N`, then `media recovery complete, elapsed time:`. Measured again on 19.3 EE, the version of the banner: no `recovery status` line, and `archived log file name=` for every log that is no longer in an online group. There is no `recovering tablespace USERS` line (the simulator printed one). 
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
  it('names the logs that left the online groups, and no other', () => {
    const out = rman(RECOVER_TABLESPACE);
    expect(out).toMatch(/\narchived log file name=\S+ thread=1 sequence=1\nmedia recovery complete, elapsed time: \d\d:\d\d:\d\d\nFinished recover at /);
    expect(out).not.toContain('recovery status time_needed');
  });
  it('prints no recovering tablespace line', () => {
    expect(rman(RECOVER_TABLESPACE)).not.toContain('recovering tablespace');
  });
});

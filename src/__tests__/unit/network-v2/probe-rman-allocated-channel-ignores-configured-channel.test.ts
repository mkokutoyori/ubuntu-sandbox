/*
 * Probe: a channel opened by ALLOCATE CHANNEL does not take the CONFIGURE CHANNEL settings. Measured on the lab of the RMAN book while writing chapter 7:
 * after `CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/sauvegardes/%d_%T_%U.bkp';`, `RUN { ALLOCATE CHANNEL c1 DEVICE TYPE DISK; BACKUP DATAFILE 4; }` wrote
 * its piece in /sauvegardes, where the 19c Backup and Recovery User's Guide (Configuring the RMAN Environment, "RUN { ALLOCATE CHANNEL c1 DEVICE TYPE
 * DISK; BACKUP TABLESPACE users; }") says: "RMAN uses only the disk channel that you manually allocated within the RUN command, overriding any defaults set by
 * using CONFIGURE DEVICE TYPE, CONFIGURE DEFAULT DEVICE, or CONFIGURE CHANNEL settings." The configured FORMAT, MAXPIECESIZE and RATE now apply to
 * automatic channels only (channelSettingsInForce, read by BACKUP and VALIDATE); an allocated channel uses what its own ALLOCATE says.
 *
 * Discriminated with git stash on src/terminal: 2 of 4 cases fall before the fix (the configured FORMAT and the configured MAXPIECESIZE given to an allocated
 * channel). Pass either way: the WITNESS (an automatic channel takes the configured FORMAT, which proves the configuration is stored and read) and the
 * allocated channel's own FORMAT, a non-regression of the measured ALLOCATE options.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  const lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT']) lab.sql(lab.prod, statement);
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
  run('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
  run("CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/tmp/conf_%U.bkp';");
});

const handles = (out: string): string[] => [...out.matchAll(/piece handle=(\S+)/g)].map(match => match[1]);

describe('CONFIGURE CHANNEL is for automatic channels only', () => {
  it('WITNESS: an automatic channel takes the configured FORMAT', () => {
    expect(handles(run("BACKUP DATAFILE 4 TAG 'AUTO';"))).toEqual([expect.stringMatching(/^\/tmp\/conf_\w{8}_1_1\.bkp$/)]);
  });

  it('an allocated channel without FORMAT does not take the configured one', () => {
    const out = run("RUN { ALLOCATE CHANNEL c1 DEVICE TYPE DISK; BACKUP DATAFILE 4 TAG 'MANUEL'; }");
    expect(handles(out)).toHaveLength(1);
    expect(handles(out)[0]).not.toContain('/tmp/conf_');
    expect(out).toContain('released channel: c1');
  });

  it('an allocated channel keeps its own FORMAT', () => {
    const out = run("RUN { ALLOCATE CHANNEL c1 DEVICE TYPE DISK FORMAT '/tmp/own_%U.bkp'; BACKUP DATAFILE 4 TAG 'PROPRE'; }");
    expect(handles(out)).toEqual([expect.stringMatching(/^\/tmp\/own_\w{8}_1_1\.bkp$/)]);
  });

  it('an allocated channel does not take the configured MAXPIECESIZE', () => {
    run('CONFIGURE CHANNEL DEVICE TYPE DISK MAXPIECESIZE 5M;');
    const out = run("RUN { ALLOCATE CHANNEL c1 DEVICE TYPE DISK; BACKUP DATAFILE 4 TAG 'ENTIER'; }");
    expect(handles(out)).toHaveLength(1);
  });
});

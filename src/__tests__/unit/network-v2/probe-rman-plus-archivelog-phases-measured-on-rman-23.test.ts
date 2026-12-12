/**
 * BACKUP ... PLUS ARCHIVELOG measured on RMAN 23.26.4 (container ora, ARCHIVELOG, seven logs; measured through `backup validate database plus archivelog`, which runs the same three phases).
 * The compound form is THREE commands, each with its own `Starting backup` / `Finished backup`: (1) `current log archived` and the backup of the archived logs, (2) the datafile backup sets, (3) a new
 * `current log archived` and a backup of only the logs that appeared since (one log, sequence 60 there). The simulator ran the database first and the logs last, in one pass, and a NOT BACKED UP clause on an
 * archived log job leaked the datafile set announcement (`starting full datafile backup set`) into the log backup.
 * `backup validate database plus archivelog` stays `unknown command` (TODO.md).
 * Discriminated with git stash on src/terminal: all 4 cases fall (before the change the logs were backed up only after the database, so even the first-phase witness fell).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;
let out: string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  for (let index = 0; index < 3; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  out = shell.processLine('BACKUP DATABASE PLUS ARCHIVELOG;').output.join('\n');
});

describe('BACKUP DATABASE PLUS ARCHIVELOG', () => {
  it('is three commands with their own banners', () => {
    expect(out.match(/^Starting backup at /gm)?.length).toBe(3);
    expect(out.match(/^Finished backup at /gm)?.length).toBe(3);
  });

  it('backs up the logs, then the database, then the logs again', () => {
    const logs = [...out.matchAll(/starting archived log backup set/g)].map(match => match.index ?? 0);
    const datafiles = [...out.matchAll(/starting full datafile backup set/g)].map(match => match.index ?? 0);
    expect(logs.length).toBe(2);
    expect(datafiles.length).toBe(1);
    expect(logs[0]).toBeLessThan(datafiles[0]);
    expect(datafiles[0]).toBeLessThan(logs[1]);
  });

  it('the last phase only backs up the log that appeared since, without a datafile announcement', () => {
    const last = out.slice(out.lastIndexOf('Starting backup at '));
    expect(last).toContain('current log archived');
    expect(last.match(/input archived log thread=/g)?.length).toBe(1);
    expect(last).not.toContain('datafile backup set');
  });

  it('the first phase backs up every log', () => {
    const first = out.slice(0, out.indexOf('Finished backup at '));
    expect(first.match(/input archived log thread=/g)?.length).toBeGreaterThanOrEqual(3);
  });
});

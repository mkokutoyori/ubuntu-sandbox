/**
 * FLASHBACK DATABASE in RMAN, measured on RMAN 23.26.4 (a throwaway container started from the image of `ora`; ARCHIVELOG, with Flashback logging first OFF then ON): `flashback database to scn|before scn|time|sequence|restore point ...`
 * prints `Starting flashback at`, the channel lines, then for PREVIEW (and `validate header`): `Flashback database logging is not on.` while logging is OFF, `Not enough flashback database log data to do FLASHBACK.` when logging is ON
 * and the target is older than the oldest flashback log, and nothing when the data is there; an unknown restore point is RMAN-03002 + RMAN-06749, a non-guaranteed restore point with logging OFF RMAN-06756, a sequence the repository does not know
 * RMAN-20206, a time that is not a date ORA-01858 + its Help line (the container words it `A non-numeric character was found instead of a numeric character.`; the simulator keeps the catalogue text of ORACLE_ERRORS, the 19c wording); the real run prints `starting media recovery` then `media recovery complete, elapsed time: 00:00:01`, or `media recovery failed` and the ORA
 * error behind RMAN-03002 (ORA-38757 on an open database); when the logs do not reach the target RMAN 19.3, the version the simulator announces, answers RMAN-06796 before any media recovery (transcript p44). The simulator answered `unknown command`. The elapsed time is the container's, the simulator prints 00:00:01 too.
 * Discriminated with git stash on src/terminal: 10 of the 11 cases fall; the one that passes either way is the lab witness (the database is in ARCHIVELOG mode with Flashback logging on).
 * The product announces itself as 19.3, whose RMAN prints no `Help:` line and no long ORA-12154 text (no such line in the 19.3 captures; texts of its oraus.msg): both were dropped from the expectations.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const batch = (line: string): string => lab.prod.executeShellCommandSync(`printf '${line.replace(/'/g, "'\\''").replace(/%/g, '%%')}\n' | rman target /`);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
});

const flashbackOn = (): void => {
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE FLASHBACK ON;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
};

describe('logging off', () => {
  it.each(['flashback database to scn 5 preview', 'flashback database to before scn 5 preview', 'flashback database to scn 5 validate header'])('%s', (typed) => {
    const out = batch(`${typed};`);
    expect(out).toContain('Starting flashback at');
    expect(out).toContain('Flashback database logging is not on.');
    expect(out).toContain('Finished flashback at');
  });
  it('an unknown restore point', () => {
    const out = batch('flashback database to restore point nosuch preview;');
    expect(out).toContain('RMAN-03002: failure of flashback command at');
    expect(out).toContain('RMAN-06749: restore point NOSUCH does not exist.');
  });
  it('a non-guaranteed restore point', () => {
    lab.sql(lab.prod, 'CREATE RESTORE POINT RP1;');
    expect(batch('flashback database to restore point rp1 preview;')).toContain('RMAN-06756: cannot flashback database to non-guaranteed restore point RP1 when flashback is off');
  });
  it('a sequence the repository does not know, and a time that is not a date', () => {
    expect(batch('flashback database to sequence 99 preview;')).toContain('RMAN-20206: log sequence not found in the repository');
    const out = batch("flashback database to time 'x' preview;");
    expect(out).toContain('ORA-01858: ');
    expect(out).not.toContain('Help: ');
  });
});

describe('logging on', () => {
  beforeEach(() => { flashbackOn(); });
  it('witness: the lab database is in ARCHIVELOG mode with Flashback logging on', () => {
    expect(lab.sql(lab.prod, 'SELECT flashback_on FROM v$database;')).toContain('YES');
  });
  it('a target older than the oldest flashback log is "Not enough flashback database log data"', () => {
    expect(batch('flashback database to scn 5 preview;')).toContain('Not enough flashback database log data to do FLASHBACK.');
  });
  it('the run on an open database fails ORA-38757 behind "media recovery failed"', () => {
    const out = batch('flashback database to scn 5;');
    expect(out).toContain('starting media recovery\nmedia recovery failed');
    expect(out).toContain('RMAN-03002: failure of flashback command at');
    expect(out).toContain('ORA-38757: Database must be mounted and not open to FLASHBACK.');
  });
  it('the run on a mounted database reaches a restore point', () => {
    lab.sql(lab.prod, 'CREATE TABLE t0 (x NUMBER);');
    lab.sql(lab.prod, 'CREATE RESTORE POINT RP1;');
    lab.sql(lab.prod, 'CREATE TABLE t1 (x NUMBER);');
    for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT']) lab.sql(lab.prod, statement);
    const out = batch('flashback database to restore point rp1;');
    expect(out).toContain('starting media recovery\nmedia recovery complete, elapsed time: 00:00:01');
    expect(out).toContain('Finished flashback at');
  });
  it('the run on a mounted database whose logs do not reach the target fails RMAN-06796', () => {
    for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT']) lab.sql(lab.prod, statement);
    expect(batch('flashback database to scn 5;')).toContain('RMAN-06796: Not enough flashback database log data to do FLASHBACK.');
  });
});

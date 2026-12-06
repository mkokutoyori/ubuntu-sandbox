/**
 * Measured on RMAN 23.26.4 (Docker container `ora`): `LIST OBSOLETE` does not exist (it is REPORT OBSOLETE): RMAN-00558, RMAN-01009 `found "obsolete": expecting one of: "all, archivelog,
 * backed, backuppiece, backupset, backup, blocking, completed, connected_users, controlfilecopy, copy, datafilecopy, db_unique_name, device, expired, foreign, global, guid, incarnation, like,
 * proxy, preplugin, raftlog, recoverable, restore, script, tag, waiting"`, RMAN-01007 `at line 1 column 6`. The simulator had invented the command. REPORT OBSOLETE prints the two retention
 * policy lines only when no policy is given (`REPORT OBSOLETE REDUNDANCY 5` and `... RECOVERY WINDOW OF n DAYS` print none), and says `no obsolete backups found` alone, without the
 * `Report of obsolete backups and copies` title and the table header, when nothing is obsolete.
 * Not measured: the plain form with nothing obsolete (the container always holds obsolete sets under the default policy); the simulator prints the two policy lines then the message.
 * Discriminated with git stash on src: 3 of the 4 cases fall; the witness that passes either way is REPORT OBSOLETE listing an obsolete set under its title.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
});

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));

describe('LIST OBSOLETE', () => {
  it('is a parse error naming the LIST keywords, at column 6', () => {
    const out = rman('LIST OBSOLETE;');
    expect(out).toContain('RMAN-00558: error encountered while parsing input commands');
    expect(out).toContain('RMAN-01009: syntax error: found "obsolete": expecting one of: "all, archivelog, backed, backuppiece, backupset, backup, blocking, completed, connected_users, controlfilecopy, copy, datafilecopy, db_unique_name, device, expired, foreign, global, guid, incarnation, like, proxy, preplugin, raftlog, recoverable, restore, script, tag, waiting"');
    expect(out).toContain('RMAN-01007: at line 1 column 6 file: standard input');
  });
});

describe('REPORT OBSOLETE', () => {
  it('with an explicit policy and nothing obsolete prints the message alone', () => {
    rman("BACKUP DATAFILE 4 TAG 'ONE';");
    const out = rman('REPORT OBSOLETE REDUNDANCY 5;');
    expect(out).toContain('using target database control file instead of recovery catalog\nno obsolete backups found');
    expect(out).not.toContain('Report of obsolete backups and copies');
    expect(out).not.toContain('RMAN retention policy');
  });

  it('without a policy prints the two retention lines then the message', () => {
    const out = rman('REPORT OBSOLETE;');
    expect(out).toContain('RMAN retention policy will be applied to the command\nRMAN retention policy is set to redundancy 1\nno obsolete backups found');
    expect(out).not.toContain('Report of obsolete backups and copies');
  });

  it('TEMOIN — lists an obsolete set under its title', () => {
    const out = rman("BACKUP DATAFILE 4 TAG 'ONE';", "BACKUP DATAFILE 4 TAG 'TWO';", 'REPORT OBSOLETE;');
    expect(out).toContain('Report of obsolete backups and copies');
    expect(out).toContain('Backup Set');
  });
});

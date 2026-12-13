/**
 * LIST BACKUPSET without keys is a synonym of LIST BACKUP, measured on RMAN 23.26.4 (container ora, FREE): `list backupset;`, `list backupset of database|controlfile|spfile|archivelog all`, `list backupset by file|by backup`,
 * `list backupset device type disk` and `list backupset of database summary` print what the LIST BACKUP form prints (the repository notice aside); `list backupset 1,2` stays the keyed list. The simulator answered `unknown command` to the
 * keyless forms. Discriminated with git stash on src/terminal: the 6 synonym cases fall; the keyed list and the LIST BACKUP witness pass either way (non-regression and lab soundness).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const batch = (line: string): string => lab.prod.executeShellCommandSync(`printf '${line.replace(/'/g, "'\\''").replace(/%/g, '%%')}\n' | rman target /`);
const withoutEcho = (out: string): string => out.replace(/^RMAN> list .*$/m, 'RMAN> list').replace(/Production on .*$/m, 'Production');

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  batch('backup database;');
});

describe('LIST BACKUPSET synonym', () => {
  it('witness: LIST BACKUP lists the set', () => {
    expect(batch('list backup;')).toContain('List of Backup Sets');
  });
  it.each(['', ' of database', ' of controlfile', ' of spfile', ' by file', ' of database summary'])('list backupset%s answers like list backup', (tail) => {
    expect(withoutEcho(batch(`list backupset${tail};`))).toBe(withoutEcho(batch(`list backup${tail};`)));
    expect(batch(`list backupset${tail};`)).not.toContain('unknown command');
  });
  it('keeps the keyed list (an unknown key is a lookup failure, not a syntax error)', () => {
    const out = batch('list backupset 1;');
    expect(out).toContain('RMAN-20215');
    expect(out).not.toContain('RMAN-01007');
  });
});

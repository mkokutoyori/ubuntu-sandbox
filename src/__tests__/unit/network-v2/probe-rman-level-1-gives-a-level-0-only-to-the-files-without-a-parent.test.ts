/**
 * A level 1 gives a level 0 only to the datafiles that have no level 0, and every incremental set says its own level. The 19c BACKUP reference says "a level 0
 * backup must exist for each data file in the BACKUP command" and "if no level 0 backup exists, then RMAN makes a level 0 backup automatically": the rule is per
 * datafile, and a backup set carries one incremental level, so a level 1 of two files, one of which has no level 0, writes a level 0 set for that file and a level 1
 * set for the other. The order of the two sets in the job is not sourced; the level 0 set comes first here. Backup optimization skips identical files before any set
 * opens ("skipping datafile N; already backed up n time(s)"), and the set that follows is the incremental set, not a full one.
 * Measured before the fix, on the book lab (Le Refuge, backups on an NFS share): one datafile without a level 0 turned the whole level 1 into a level 0, the file
 * that had a parent included; a level 0 under backup optimization printed an empty "starting incremental level 0 datafile backup set" header, the skip line, then
 * a "starting full datafile backup set" header for the files it did back up; AS COMPRESSED BACKUPSET was accepted on an incremental and ignored, the set neither
 * compressed nor said so; and a level 1 with nothing to
 * back up weighed 8 491 bytes on the share instead of its one block, because the piece carried its datafile image as plain JSON longer than the piece, and NFS keeps
 * the bytes written where a local file keeps the declared size.
 * Discriminated with git stash on src/terminal: 6 of 8 cases fall. Pass either way: the witness (a level 1 whose file has its level 0 opens one level 1 set and names
 * no orphan), which proves the lab takes incrementals, and the read-back case (the datafile image in a level 1 piece reads back with a good checksum), which held
 * with the plain JSON payload too and now proves the deflated one loses nothing.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join, resolve } from 'path';
import { restoreProductionDefaults } from '../../support/productionDefaults';
import { useNetworkStore } from '@/store/networkStore';
import { importTopology, type TopologyExport } from '@/store/topologySerializer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import type { Equipment } from '@/network';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { runTutorial, type TutorialStep } from '@/labs/tutorial/engine';
import { oracleStepBuilders } from '@/labs/tutorial/oracleSteps';
import { BACKUP_EXPORT, BACKUP_MOUNT, HOSTS } from '@/labs/rmanZeroToHero/plan';
import { readBackupPieceImage, renderBackupPieceImage } from '@/terminal/subshells/rman/core/BackupPieceImage';

const LAB_FILE = join(resolve(process.cwd(), 'tutoriels/rman-de-zero-a-heros'), 'labs/refuge.json');
const ORA = HOSTS.oracle.device;
const SAUV = HOSTS.backup.device;
const { root, sql, rman } = oracleStepBuilders(ORA);
const BLOCK = 8192;

let devices: Map<string, Equipment>;
let counter = 0;

async function play(step: (id: string) => TutorialStep): Promise<string> {
  const run = await runTutorial(devices, [step(`probe-${++counter}`)]);
  return run.records[0].output;
}
const rmanOut = (script: string) => play((id) => rman(id, script, [/./]));
const sqlOut = (script: string) => play((id) => sql(id, script, [/./]));
const shellOn = (device: string, command: string) => play((id) => root(id, device, command, [/./]));
const handles = (output: string) => [...output.matchAll(/piece handle=(\S+)/g)].map((match) => match[1]).filter((handle) => !handle.includes('/autobackup/') && !handle.includes('/c-'));
const onShare = (handle: string) => handle.replace(`${BACKUP_MOUNT}/`, `${BACKUP_EXPORT}/`);
const sizeOnShare = async (handle: string) => Number((await shellOn(SAUV, `ls -l ${onShare(handle)}`)).trim().split(/\s+/)[4]);
const levelsOfLastRecords = async (count: number) => {
  const out = await sqlOut(`SELECT file#, incremental_level FROM (SELECT file#, incremental_level, recid FROM v$backup_datafile WHERE file# > 0 ORDER BY recid DESC) WHERE ROWNUM <= ${count} ORDER BY file#;`);
  return [...out.matchAll(/^\s+(\d+)\s+(\d+)\s*$/gm)].map((match) => `${match[1]}:${match[2]}`);
};

beforeEach(async () => {
  __setDefaultScheduler(new VirtualTimeScheduler());
  restoreProductionDefaults();
  resetAllOracleInstances();
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.reset();
  useNetworkStore.getState().clearAll();
  const topology = JSON.parse(readFileSync(LAB_FILE, 'utf8')) as TopologyExport;
  const result = await importTopology(topology);
  useNetworkStore.getState().replaceTopology(result.deviceInstances, result.connections);
  devices = new Map([...useNetworkStore.getState().deviceInstances.values()].map((device) => [device.getName(), device]));
  await shellOn(ORA, 'mount -a');
  await sqlOut('SHUTDOWN IMMEDIATE\nSTARTUP MOUNT\nALTER DATABASE ARCHIVELOG;\nALTER DATABASE OPEN;');
  await rmanOut(`CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '${BACKUP_MOUNT}/%U';`);
}, 120_000);

describe('a level 1 gives a level 0 only to the files without a parent', () => {
  it('WITNESS: a level 1 whose file has its level 0 opens one level 1 set and names no orphan', async () => {
    await rmanOut('BACKUP INCREMENTAL LEVEL 0 TABLESPACE users;');
    const out = await rmanOut('BACKUP INCREMENTAL LEVEL 1 TABLESPACE users;');
    expect(out).toMatch(/^channel ORA_DISK_1: starting incremental level 1 datafile backup set$/m);
    expect(out).not.toMatch(/no parent backup/);
  }, 120_000);

  it('a level 1 of two files, one without a level 0: a level 0 set for that file, a level 1 set for the other', async () => {
    await rmanOut('BACKUP INCREMENTAL LEVEL 0 TABLESPACE users;');
    const out = await rmanOut('BACKUP INCREMENTAL LEVEL 1 TABLESPACE users, refuge_data;');
    expect(out.match(/no parent backup or copy of datafile \d+ found/g)).toEqual(['no parent backup or copy of datafile 5 found']);
    expect(out).toMatch(/^channel ORA_DISK_1: starting incremental level 0 datafile backup set\nchannel ORA_DISK_1: specifying datafile\(s\) in backup set\ninput datafile file number=00005 /m);
    expect(out).toMatch(/^channel ORA_DISK_1: starting incremental level 1 datafile backup set\nchannel ORA_DISK_1: specifying datafile\(s\) in backup set\ninput datafile file number=00004 /m);
    expect(await levelsOfLastRecords(2)).toEqual(['4:1', '5:0']);
  }, 120_000);

  it('both sets of a split level 1 carry the one tag of the command', async () => {
    await rmanOut('BACKUP INCREMENTAL LEVEL 0 TABLESPACE users;');
    const out = await rmanOut("BACKUP INCREMENTAL LEVEL 1 TABLESPACE users, refuge_data TAG 'semaine';");
    expect(out.match(/piece handle=\S+ tag=(\S+)/g)?.filter((line) => !line.includes('/c-')).map((line) => line.split('tag=')[1])).toEqual(['SEMAINE', 'SEMAINE']);
  }, 120_000);

  it('a level 0 under backup optimization skips the read-only file, then opens an incremental level 0 set and no full one', async () => {
    await rmanOut('CONFIGURE BACKUP OPTIMIZATION ON;');
    await sqlOut('ALTER TABLESPACE refuge_data READ ONLY;');
    await rmanOut('BACKUP TABLESPACE refuge_data;');
    await rmanOut('BACKUP TABLESPACE refuge_data;');
    const out = await rmanOut('BACKUP INCREMENTAL LEVEL 0 DATABASE;');
    expect(out).toMatch(/^skipping datafile 5; already backed up 2 time\(s\)\nchannel ORA_DISK_1: starting incremental level 0 datafile backup set$/m);
    expect(out.match(/starting .*datafile backup set/g)).toEqual(['starting incremental level 0 datafile backup set']);
  }, 120_000);

  it('AS COMPRESSED BACKUPSET compresses an incremental set, which says so and weighs less', async () => {
    const plain = await rmanOut('BACKUP INCREMENTAL LEVEL 0 TABLESPACE users;');
    const out = await rmanOut('BACKUP AS COMPRESSED BACKUPSET INCREMENTAL LEVEL 0 TABLESPACE users;');
    expect(out).toMatch(/^channel ORA_DISK_1: starting compressed incremental level 0 datafile backup set$/m);
    expect(await sizeOnShare(handles(out)[0])).toBeLessThan(await sizeOnShare(handles(plain)[0]));
    expect(await rmanOut('LIST BACKUP OF TABLESPACE users SUMMARY;')).toMatch(/^\d+\s+B\s+0\s+A\s+DISK\s+\S+\s+1\s+1\s+YES\s+/m);
  }, 120_000);

  it('a level 1 with nothing to back up weighs one block on the NFS share, as V$BACKUP_DATAFILE says', async () => {
    await rmanOut('BACKUP INCREMENTAL LEVEL 0 TABLESPACE refuge_data;');
    const out = await rmanOut('BACKUP INCREMENTAL LEVEL 1 TABLESPACE refuge_data;');
    expect(await sizeOnShare(handles(out)[0])).toBe(BLOCK);
    expect(await sqlOut('SELECT blocks FROM v$backup_datafile WHERE recid = (SELECT MAX(recid) FROM v$backup_datafile WHERE file# = 5);')).toMatch(/^\s+1\s*$/m);
  }, 120_000);

  it('the datafile image held by a level 1 piece on the share reads back with a good checksum', async () => {
    await rmanOut('BACKUP INCREMENTAL LEVEL 0 TABLESPACE refuge_data;');
    await sqlOut("INSERT INTO refuge.dons VALUES (900, 'Sonde', 1, DATE '2026-04-01');\nCOMMIT;");
    const out = await rmanOut('BACKUP INCREMENTAL LEVEL 1 TABLESPACE refuge_data;');
    const read = readBackupPieceImage(await shellOn(SAUV, `cat ${onShare(handles(out)[0])}`));
    expect(read?.checksumOk).toBe(true);
    expect(Object.keys(read?.image.datafiles ?? {}).some((path) => path.endsWith('/refuge01.dbf'))).toBe(true);
  }, 120_000);

  it('a payload longer than its piece is deflated to fit, reads back whole, and a damaged one fails its checksum', () => {
    const image = { datafiles: { '/u01/a.dbf': 'x'.repeat(4000) } };
    const deflated = renderBackupPieceImage('[ORACLE RMAN BACKUP PIECE - 512 bytes]', image, 512);
    expect(new TextEncoder().encode(deflated).length).toBeLessThanOrEqual(512);
    expect(readBackupPieceImage(deflated)?.image.datafiles).toEqual(image.datafiles);
    const damaged = deflated.replace(/(DEFLATE \S{10})\S/, '$1!');
    expect(readBackupPieceImage(damaged)?.checksumOk).toBe(false);
  });
});

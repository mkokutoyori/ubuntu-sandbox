/*
 * Probe: what RMAN reads back over an NFS mount, counted in bytes on the backup server's port. Chapters 16 and 17 of the RMAN book took 17 s per RESTORE
 * and 8 s per RECOVER in the lab: testing that a piece exists read the whole piece over the wire (it is a LOOKUP and a GETATTR, RFC 1813 3.3.1 and
 * 3.3.3), and a recovery opened every archived log backup of the repository, even those whose logs all end before the restored checkpoint, although the
 * repository records the SCN range of every log (V$BACKUP_REDOLOG).
 *
 * Discriminated with git stash on src/terminal and src/network: 3 of 4 fall before: the recovery (206 kB read back, more than the 193 kB piece of
 * old logs), the restore (3.2 times the piece, 2.1 after) and RESTORE ARCHIVELOG, which answered RMAN-20242 because it only searched the logs still
 * catalogued on disk, not those the backup sets hold. Passes either way: the WITNESS.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { Equipment } from '@/network';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { Logger } from '@/network/core/Logger';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { useNetworkStore } from '@/store/networkStore';
import { buildRefuge, type RefugeLab } from '@/labs/rmanZeroToHero/build';
import { BACKUP_MOUNT, HOSTS } from '@/labs/rmanZeroToHero/plan';
import { restoreProductionDefaults } from '../../support/productionDefaults';

let lab: RefugeLab;
let database: Equipment;
let backupServer: Equipment;
let commandFiles = 0;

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
  lab = await buildRefuge();
  database = lab.devices.get(HOSTS.oracle.device) as Equipment;
  backupServer = lab.devices.get(HOSTS.backup.device) as Equipment;
  await lab.bench.shell(database, 'mount -a');
  await lab.bench.writeFile(database, '/home/oracle/archivelog.sql', 'SHUTDOWN IMMEDIATE\nSTARTUP MOUNT\nALTER DATABASE ARCHIVELOG;\nALTER DATABASE OPEN;\nEXIT');
  await lab.bench.shell(database, 'su - oracle -c "sqlplus -s / as sysdba @/home/oracle/archivelog.sql"');
});

async function rman(...statements: string[]): Promise<string> {
  const path = `/home/oracle/probe_${++commandFiles}.rman`;
  await lab.bench.writeFile(database, path, statements.join('\n'));
  return lab.bench.shell(database, `su - oracle -c "rman target / cmdfile=${path}"`);
}

const piece = async (output: string): Promise<number> => {
  const handle = /piece handle=(\S+)/.exec(output)?.[1] ?? '';
  return Number((await lab.bench.shell(database, `cat ${handle} | wc -c`)).trim());
};
const sentByServer = (): number => backupServer.getPorts().reduce((total, port) => total + port.getCounters().bytesOut, 0);
const readBack = async (...statements: string[]): Promise<{ bytes: number; output: string }> => {
  const before = sentByServer();
  const output = await rman(...statements);
  return { bytes: sentByServer() - before, output };
};
const busyDay = async (): Promise<void> => {
  await lab.bench.writeFile(database, '/home/oracle/day.sql', [
    'CREATE TABLE system.visite (n NUMBER, note VARCHAR2(60)) TABLESPACE users;',
    "INSERT INTO system.visite SELECT level, 'une visite du refuge, un samedi de mai' FROM dual CONNECT BY level <= 3000;",
    'COMMIT;', 'ALTER SYSTEM SWITCH LOGFILE;', 'EXIT',
  ].join('\n'));
  await lab.bench.shell(database, 'su - oracle -c "sqlplus -s / as sysdba @/home/oracle/day.sql"');
};

describe('what RMAN reads back from an NFS mount', () => {
  it('a recovery leaves alone the archived log backups older than the restored file', async () => {
    await busyDay();
    const logs = await piece(await rman(`BACKUP ARCHIVELOG ALL FORMAT '${BACKUP_MOUNT}/arch_%U' DELETE INPUT;`));
    expect(logs).toBeGreaterThan(50_000);
    await rman("BACKUP DATAFILE 4 FORMAT '/home/oracle/%U';");
    const recovery = await readBack('ALTER DATABASE DATAFILE 4 OFFLINE;', 'RESTORE DATAFILE 4;', 'RECOVER DATAFILE 4;', 'ALTER DATABASE DATAFILE 4 ONLINE;');
    expect(recovery.output).toContain('media recovery complete');
    expect(recovery.bytes).toBeLessThan(logs / 2);
  });

  it('a restore reads the piece it needs a few times, not once per question', async () => {
    await busyDay();
    const size = await piece(await rman(`BACKUP DATAFILE 4 FORMAT '${BACKUP_MOUNT}/%U';`));
    const restore = await readBack('ALTER DATABASE DATAFILE 4 OFFLINE;', 'RESTORE DATAFILE 4;');
    expect(restore.output).toContain('Finished restore at');
    expect(restore.bytes / size).toBeLessThan(2.5);
  });

  it('WITNESS: a restore from the mount does carry the piece', async () => {
    await busyDay();
    const size = await piece(await rman(`BACKUP DATAFILE 4 FORMAT '${BACKUP_MOUNT}/%U';`));
    const restore = await readBack('ALTER DATABASE DATAFILE 4 OFFLINE;', 'RESTORE DATAFILE 4;');
    expect(restore.bytes).toBeGreaterThan(size);
  });
});

describe('RESTORE ARCHIVELOG after DELETE INPUT', () => {
  it('finds the logs in the backup sets and puts the files back', async () => {
    await busyDay();
    const backup = await rman(`BACKUP ARCHIVELOG ALL FORMAT '${BACKUP_MOUNT}/arch_%U' DELETE INPUT;`);
    const deleted = [...backup.matchAll(/^archived log file name=(\S+) RECID=/gm)].map((match) => match[1]);
    expect(deleted.length).toBeGreaterThan(0);
    expect(await lab.bench.shell(database, `ls ${deleted[0]}`)).toMatch(/No such file/);
    const output = await rman('RESTORE ARCHIVELOG ALL;');
    expect(output).toMatch(/channel ORA_DISK_1: SID=\d+ device type=DISK\n\nchannel ORA_DISK_1: starting archived log restore to default destination\nchannel ORA_DISK_1: restoring archived log\narchived log thread=1 sequence=\d+\n/);
    expect(output).toMatch(/channel ORA_DISK_1: restored backup piece 1\nchannel ORA_DISK_1: restore complete, elapsed time: \d\d:\d\d:\d\d\nFinished restore at/);
    expect(await lab.bench.shell(database, `ls ${deleted.join(' ')}`)).not.toMatch(/No such file/);
  });
});

/*
 * Probe: an RMAN backup written to an NFS mount, measured on the lab of the RMAN book (chapter 6: SRV-ORA writes to /sauvegardes, exported by SRV-SAUV).
 * Three defects, each seen in the book's transcript:
 * - a FORMAT without %U that names a piece already on disk overwrote it in silence; RMAN refuses to create a file that exists (ORA-19504 then ORA-27038
 *   "created file already exists", Additional information: 1, the stack measured on RMAN 23.26 for an image copy in
 *   probe-rman-datafilecopy-name-and-archivelog-uncatalog-measured-on-rman-23), and the first piece stays as it was;
 * - the piece that crossed the NFS mount arrived as the few bytes the simulator materialises, mode 0644, while the same piece in a local directory keeps
 *   the size RMAN reports and the mode 0640 the oracle umask gives: the remote mount port now carries the create mode (NFSv3 CREATE sattr3) and the
 *   declared size (a SETATTR size after the WRITE, the file extended sparsely as truncate does);
 * - the elapsed time of a backup was spent on the database server's clock only, so the backup server stamped the piece minutes before the time RMAN
 *   printed; a backup now lets time pass for the whole network (PathClock.wait, as sleep does).
 *
 * Discriminated with git stash on src/terminal and src/network: 4 of 6 fall before the fix (the refusal, the untouched first piece, the size and mode on
 * the server, the server's clock). Pass either way: the WITNESS (a %U piece lands in the export, seen from the server) proves the lab and its mount are
 * sound, and the image copy to an existing name was already refused: a non-regression of the check now shared with backup pieces.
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
import { BACKUP_EXPORT, BACKUP_MOUNT, HOSTS } from '@/labs/rmanZeroToHero/plan';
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

const listing = (device: Equipment, directory: string): Promise<string> => lab.bench.shell(device, `ls -l ${directory}`);
const entry = (text: string, name: string): string[] => (text.split('\n').find((line) => line.endsWith(` ${name}`)) ?? '').split(/\s+/);

describe('RMAN pieces written to an NFS mount', () => {
  it('WITNESS: a %U piece lands in the export, seen from the backup server', async () => {
    const output = await rman(`BACKUP DATAFILE 4 FORMAT '${BACKUP_MOUNT}/users_%U';`);
    const handle = /piece handle=(\S+)/.exec(output)?.[1] ?? '';
    expect(handle.startsWith(`${BACKUP_MOUNT}/users_`)).toBe(true);
    expect(await listing(backupServer, BACKUP_EXPORT)).toContain(handle.slice(BACKUP_MOUNT.length + 1));
  });

  it('a fixed name already on disk is refused with ORA-19504 then ORA-27038', async () => {
    await rman(`BACKUP DATAFILE 4 FORMAT '${BACKUP_MOUNT}/users.bkp';`);
    const output = await rman(`BACKUP DATAFILE 4 FORMAT '${BACKUP_MOUNT}/users.bkp';`);
    expect(output).toMatch(/^RMAN-03009: failure of backup command on ORA_DISK_1 channel at /m);
    expect(output).toContain(`ORA-19504: failed to create file "${BACKUP_MOUNT}/users.bkp"`);
    expect(output).toMatch(/^ORA-27038: created file already exists\nAdditional information: 1$/m);
    expect(output).not.toContain('Finished backup at');
  });

  it('the first piece of that name is left as it was', async () => {
    await rman(`BACKUP DATAFILE 4 FORMAT '${BACKUP_MOUNT}/users.bkp';`);
    const before = entry(await listing(backupServer, BACKUP_EXPORT), 'users.bkp');
    await rman(`BACKUP DATAFILE 4 FORMAT '${BACKUP_MOUNT}/users.bkp';`);
    expect(entry(await listing(backupServer, BACKUP_EXPORT), 'users.bkp')).toEqual(before);
    const summary = await rman('LIST BACKUP OF DATAFILE 4;');
    expect(summary.match(/Piece Name: \/sauvegardes\/users\.bkp/g)).toHaveLength(1);
  });

  it('an image copy to an existing name is refused the same way', async () => {
    await lab.bench.shell(database, `su - oracle -c "touch ${BACKUP_MOUNT}/users.dbf"`);
    const output = await rman(`BACKUP AS COPY DATAFILE 4 FORMAT '${BACKUP_MOUNT}/users.dbf';`);
    expect(output).toContain(`ORA-19504: failed to create file "${BACKUP_MOUNT}/users.dbf"`);
    expect(output).toMatch(/^ORA-27038: created file already exists$/m);
  });

  it('the piece keeps on the server the size and the 0640 mode it has on a local disk', async () => {
    await rman(`BACKUP DATAFILE 4 FORMAT '/home/oracle/local_%U';`, `BACKUP DATAFILE 4 FORMAT '${BACKUP_MOUNT}/remote_%U';`);
    const local = (await listing(database, '/home/oracle')).split('\n').find((line) => / local_\S+$/.test(line))!.split(/\s+/);
    const remote = (await listing(backupServer, BACKUP_EXPORT)).split('\n').find((line) => / remote_\S+$/.test(line))!.split(/\s+/);
    expect(local[0]).toBe('-rw-r-----');
    expect(remote[0]).toBe(local[0]);
    expect(Number(remote[4])).toBe(Number(local[4]));
    expect(Number(remote[4])).toBeGreaterThan(1 << 20);
  });

  it('the time a backup takes passes on the backup server too', async () => {
    const clock = async (): Promise<number> => Number((await lab.bench.shell(backupServer, 'date +%s')).trim());
    const before = await clock();
    const output = await rman(`BACKUP DATABASE FORMAT '${BACKUP_MOUNT}/%U';`);
    const elapsed = [...output.matchAll(/elapsed time: (\d{2}):(\d{2}):(\d{2})/g)]
      .reduce((total, match) => total + Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]), 0);
    expect(elapsed).toBeGreaterThan(10);
    expect((await clock()) - before).toBeGreaterThanOrEqual(elapsed);
  });
});

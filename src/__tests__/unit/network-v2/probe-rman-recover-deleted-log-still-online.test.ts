/*
 * Probe: RECOVER when the archived log was backed up with DELETE INPUT while its online redo group is still there, which is the state of every
 * database the evening after its archived log backup. The archived file is gone, the group is not overwritten yet: the committed change is in the
 * online log and must be applied. Found by the Lumiere Boutique tutorial, whose UPDATE came back undone after RESTORE and RECOVER with no error.
 *
 * Cause: the file access RMAN uses answered "read, empty" for a file that does not exist, so the deleted archived log stood as a redo source without
 * a record and hid the online group that carries it.
 *
 * Discriminated by putting the former readFile back: the first case falls (the balance reads 100 instead of 95). Passes either way: the WITNESS,
 * whose archived log is still on disk.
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
  await lab.bench.shell(database, 'mount -a');
  await lab.bench.writeFile(database, '/home/oracle/archivelog.sql', 'SHUTDOWN IMMEDIATE\nSTARTUP MOUNT\nALTER DATABASE ARCHIVELOG;\nALTER DATABASE OPEN;\nEXIT');
  await lab.bench.shell(database, 'su - oracle -c "sqlplus -s / as sysdba @/home/oracle/archivelog.sql"');
});

async function rman(...statements: string[]): Promise<string> {
  const path = `/home/oracle/probe_${++commandFiles}.rman`;
  await lab.bench.writeFile(database, path, statements.join('\n'));
  return lab.bench.shell(database, `su - oracle -c "rman target / cmdfile=${path}"`);
}

async function sql(...statements: string[]): Promise<string> {
  const path = `/home/oracle/probe_${++commandFiles}.sql`;
  await lab.bench.writeFile(database, path, [...statements, 'EXIT'].join('\n'));
  return lab.bench.shell(database, `su - oracle -c "sqlplus -s / as sysdba @${path}"`);
}

const recoveredBalance = async (deleteInput: string): Promise<string> => {
  await sql('CREATE TABLE system.solde (n NUMBER, montant NUMBER) TABLESPACE users;', 'INSERT INTO system.solde VALUES (1, 100);', 'COMMIT;', 'ALTER SYSTEM SWITCH LOGFILE;');
  await rman("BACKUP DATAFILE 4 FORMAT '/home/oracle/%U';");
  await sql('UPDATE system.solde SET montant = montant - 5;', 'COMMIT;', 'ALTER SYSTEM SWITCH LOGFILE;');
  await rman(`BACKUP ARCHIVELOG ALL FORMAT '/home/oracle/arch_%U'${deleteInput};`);
  await sql('SHUTDOWN ABORT');
  await lab.bench.shell(database, 'rm /u01/app/oracle/oradata/ORCL/users01.dbf');
  const recovery = await rman('STARTUP MOUNT;', 'RESTORE DATAFILE 4;', 'RECOVER DATAFILE 4;', 'ALTER DATABASE OPEN;');
  expect(recovery).toContain('media recovery complete');
  return sql('SELECT montant FROM system.solde;');
};

describe('recovering through a log that is only left online', () => {
  it('applies the committed change of an archived log deleted after its backup', async () => {
    expect(await recoveredBalance(' DELETE INPUT')).toMatch(/^\s+95$/m);
  });

  it('WITNESS: applies it from the archived log when the file is kept', async () => {
    expect(await recoveredBalance('')).toMatch(/^\s+95$/m);
  });
});

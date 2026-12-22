/*
 * Probe: CONFIGURE ARCHIVELOG DELETION POLICY TO BACKED UP n TIMES TO DEVICE TYPE … is evaluated. Measured on the lab of the RMAN book: the policy was
 * stored and shown by SHOW, and read by nothing; DELETE ARCHIVELOG ALL removed logs that had never been backed up, BACKUP … DELETE INPUT removed a log
 * backed up once under a "2 TIMES" policy, DELETE FORCE was a syntax error and BACKUP … FORCE was accepted and ignored.
 * Authority, the 19c RMAN reference: CONFIGURE ("If FORCE is not specified on the deletion commands, then these deletion commands obey the archived log
 * deletion policy"; "a BACKUP ARCHIVELOG command copies the logs unless integer backups exist on the specified device type ... You can override this
 * deletion policy by specifying FORCE option on the BACKUP command"), DELETE ("FORCE ... RMAN also ignores any CONFIGURE ARCHIVELOG DELETION POLICY
 * settings"), BACKUP ("FORCE: Forces RMAN to ignore backup optimization"). Texts: RMAN-08138 and RMAN-08515 from the 19c error pages, paired as in My
 * Oracle Support note 2374213.1.
 *
 * Discriminated with git stash on src/terminal: 7 of 8 cases fall before the fix. Passes either way: the WITNESS (with no policy DELETE ARCHIVELOG ALL
 * removes a log never backed up, which proves the lab archives and deletes at all).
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
import { HOSTS } from '@/labs/rmanZeroToHero/plan';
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
  await lab.bench.writeFile(database, '/home/oracle/archivelog.sql', 'SHUTDOWN IMMEDIATE\nSTARTUP MOUNT\nALTER DATABASE ARCHIVELOG;\nALTER DATABASE OPEN;\nEXIT');
  await lab.bench.shell(database, 'su - oracle -c "sqlplus -s / as sysdba @/home/oracle/archivelog.sql"');
  await rman('CONFIGURE CONTROLFILE AUTOBACKUP OFF;', 'ALTER SYSTEM SWITCH LOGFILE;', 'ALTER SYSTEM SWITCH LOGFILE;');
});

async function rman(...statements: string[]): Promise<string> {
  const path = `/home/oracle/probe_${++commandFiles}.rman`;
  await lab.bench.writeFile(database, path, statements.join('\n'));
  return lab.bench.shell(database, `su - oracle -c "rman target / cmdfile=${path}"`);
}

const deleted = (out: string): number[] => [...out.matchAll(/archived log file name=\S+_(\d+)_\d+\.dbf RECID=/g)].map(match => Number(match[1]));
const kept = (out: string): number[] => [...out.matchAll(/RMAN-08515: archived log file name=\S+ thread=1 sequence=(\d+)/g)].map(match => Number(match[1]));
const backedUp = (out: string): number[] => [...out.matchAll(/input archived log thread=1 sequence=(\d+)/g)].map(match => Number(match[1]));

describe('the archived log deletion policy decides', () => {
  it('WITNESS: with no policy, DELETE ARCHIVELOG ALL removes logs never backed up', async () => {
    const out = await rman('DELETE NOPROMPT ARCHIVELOG ALL;');
    expect(deleted(out)).toEqual([1, 2]);
    expect(out).not.toContain('RMAN-08138');
  });

  it('BACKED UP 1 TIMES: a log never backed up is kept, with RMAN-08138 then RMAN-08515', async () => {
    await rman('CONFIGURE ARCHIVELOG DELETION POLICY TO BACKED UP 1 TIMES TO DEVICE TYPE DISK;');
    const out = await rman('DELETE NOPROMPT ARCHIVELOG ALL;');
    expect(deleted(out)).toEqual([]);
    expect(out).toMatch(/RMAN-08138: warning: archived log not deleted - must create more backups\nRMAN-08515: archived log file name=\/u01\/app\/oracle\/archivelog\/1_1_\d+\.dbf thread=1 sequence=1\n/);
    expect(kept(out)).toEqual([1, 2]);
    expect(await rman('LIST ARCHIVELOG ALL;')).toMatch(/1_2_\d+\.dbf/);
  });

  it('BACKED UP 1 TIMES: the backed-up log goes, the other stays', async () => {
    await rman('CONFIGURE ARCHIVELOG DELETION POLICY TO BACKED UP 1 TIMES TO DEVICE TYPE DISK;', 'BACKUP ARCHIVELOG SEQUENCE 1;');
    const out = await rman('DELETE NOPROMPT ARCHIVELOG ALL;');
    expect(deleted(out)).toEqual([1]);
    expect(kept(out)).toEqual([2]);
    expect(out).toContain('Deleted 1 objects');
  });

  it('DELETE FORCE ignores the policy', async () => {
    await rman('CONFIGURE ARCHIVELOG DELETION POLICY TO BACKED UP 1 TIMES TO DEVICE TYPE DISK;');
    const out = await rman('DELETE FORCE NOPROMPT ARCHIVELOG ALL;');
    expect(deleted(out)).toEqual([1, 2]);
    expect(out).not.toContain('RMAN-08138');
  });

  it('BACKUP ... DELETE INPUT under BACKED UP 2 TIMES keeps a log backed up only once', async () => {
    await rman('CONFIGURE ARCHIVELOG DELETION POLICY TO BACKED UP 2 TIMES TO DEVICE TYPE DISK;', 'BACKUP ARCHIVELOG SEQUENCE 1;');
    const out = await rman('BACKUP ARCHIVELOG ALL DELETE INPUT;');
    expect(out).toContain('channel ORA_DISK_1: deleting archived log(s)');
    expect(deleted(out)).toEqual([1]);
    expect(kept(out)).toEqual([2, 3]);
  });

  it('BACKUP ARCHIVELOG skips a log backed up as many times as the policy asks, and FORCE backs it up again', async () => {
    await rman('CONFIGURE ARCHIVELOG DELETION POLICY TO BACKED UP 2 TIMES TO DEVICE TYPE DISK;', 'BACKUP ARCHIVELOG SEQUENCE 1;', 'BACKUP ARCHIVELOG SEQUENCE 1;');
    expect(backedUp(await rman('BACKUP ARCHIVELOG ALL;'))).toEqual([2, 3]);
    expect(backedUp(await rman('BACKUP ARCHIVELOG ALL FORCE;'))).toEqual([1, 2, 3, 4]);
  });

  it('a policy on SBT does not count the backups made on disk', async () => {
    await rman('CONFIGURE ARCHIVELOG DELETION POLICY TO BACKED UP 1 TIMES TO DEVICE TYPE SBT;', 'BACKUP ARCHIVELOG SEQUENCE 1;');
    const out = await rman('DELETE NOPROMPT ARCHIVELOG ALL;');
    expect(deleted(out)).toEqual([]);
    expect(kept(out)).toEqual([1, 2]);
  });

  it('BACKUP ... FORCE ignores backup optimization', async () => {
    await rman('CONFIGURE BACKUP OPTIMIZATION ON;', 'BACKUP ARCHIVELOG SEQUENCE 1;');
    expect(backedUp(await rman('BACKUP ARCHIVELOG ALL FORCE;'))).toEqual([1, 2, 3]);
  });
});

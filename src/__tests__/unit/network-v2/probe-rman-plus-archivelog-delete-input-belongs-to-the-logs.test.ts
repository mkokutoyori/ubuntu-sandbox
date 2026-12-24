/*
 * Probe: in BACKUP DATABASE PLUS ARCHIVELOG DELETE INPUT, the DELETE INPUT written after PLUS ARCHIVELOG belongs to the archived log specification. Measured on
 * the lab of the RMAN book while writing chapter 8: the simulator handed the clause to the datafile job too, which refused it with RMAN-06030, then went on
 * with the third job as if nothing had failed. The 19c BACKUP reference places DELETE INPUT among the backupSpecOperand clauses, which apply to the
 * specification that carries them, and says that "Specifying the DELETE INPUT option is equivalent to issuing the DELETE command for the input files";
 * the compound form's three jobs (logs, database, logs) are the ones measured on RMAN 23.26.4 (unit/terminal/subshells/rman/plus-archivelog.test.ts).
 * A job that fails now ends the compound command, as any failing job ends an RMAN command.
 *
 * Discriminated with git stash on src/terminal: 2 of 3 cases fall before the fix (the database job of PLUS ARCHIVELOG DELETE INPUT; the logs of the
 * three jobs deleted with no RMAN error). Passes either way: the WITNESS (PLUS ARCHIVELOG without DELETE INPUT runs the three jobs).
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
import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';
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
  await rman('CONFIGURE CONTROLFILE AUTOBACKUP OFF;', 'ALTER SYSTEM SWITCH LOGFILE;');
});

async function rman(...statements: string[]): Promise<string> {
  const path = `/home/oracle/probe_${++commandFiles}.rman`;
  await lab.bench.writeFile(database, path, statements.join('\n'));
  return lab.bench.shell(database, `su - oracle -c "rman target / cmdfile=${path}"`);
}

const startedJobs = (out: string): string[] => [...out.matchAll(/^channel ORA_DISK_1: starting (archived log|full datafile) backup set$/gm)].map(match => match[1]);

describe('PLUS ARCHIVELOG DELETE INPUT', () => {
  it('WITNESS: PLUS ARCHIVELOG runs the logs, the database, then the logs', async () => {
    expect(startedJobs(await rman('BACKUP DATABASE PLUS ARCHIVELOG;'))).toEqual(['archived log', 'full datafile', 'archived log']);
  });

  it('DELETE INPUT after PLUS ARCHIVELOG does not reach the database job', async () => {
    const out = await rman('BACKUP DATABASE PLUS ARCHIVELOG DELETE INPUT;');
    expect(out).not.toContain('RMAN-06030');
    expect(startedJobs(out)).toEqual(['archived log', 'full datafile', 'archived log']);
  });

  it('the logs of both log jobs are deleted and the directory is left empty', async () => {
    const out = await rman('BACKUP DATABASE PLUS ARCHIVELOG DELETE INPUT;');
    expect([...out.matchAll(/^channel ORA_DISK_1: deleting archived log\(s\)$/gm)]).toHaveLength(2);
    expect(out).not.toMatch(/RMAN-\d{5}/);
    expect((await lab.bench.shell(database, `ls ${ORACLE_CONFIG.ARCHIVELOG_DIR}`)).trim()).toBe('');
  });
});

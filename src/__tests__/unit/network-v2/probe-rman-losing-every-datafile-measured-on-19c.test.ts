/*
 * Probe: losing every datafile, measured on Oracle 19.3 EE (container ora19, captures p14 to p17 of the session): a tablespace read only, a second
 * RESTORE, STARTUP FORCE MOUNT from RMAN, and backup pieces moved away without a crosscheck.
 *   - RESTORE again, from a new session: `skipping datafile n; already restored to file <path>`, then `restore not done; all files read only, ...`.
 *   - a read-only file restored at the checkpoint it was closed with is absent from V$RECOVER_FILE, does not lower the `Media recovery start SCN` of a
 *     PREVIEW, and RECOVER DATABASE says `datafile n not processed because file is read-only`. A preview of that file alone ends after the list.
 *   - a missing piece prints ORA-19870, ORA-19505, ORA-27037, the Linux error and `Additional information: 7`, then `failover to previous backup`;
 *     RESTORE ... VALIDATE does the same, PREVIEW lists the missing set without a word.
 *   - STARTUP FORCE that cannot open: the lines reached, no SGA, then the stack RMAN-03002 `failure of startup command`.
 * Not measured: the stack when no backup at all is left. It is the RMAN-06026 / RMAN-06023 the catalogue already had for a file never backed up.
 * Also covered: umount detaches an NFS export (umount(8)); RMAN used to read the pieces through the detached mount.
 *
 * Discriminated with git stash on src: 5 of 6 fall before. Passes either way: the WITNESS on SET NEWNAME FOR DATABASE.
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

const DATA = '/u01/app/oracle/oradata/ORCL';
const backupUsers = (directory: string, tag: string): Promise<string> => rman(`BACKUP DATAFILE 4 FORMAT '${directory}/${tag}_%U' TAG ${tag};`);

const closedTablespace = async (): Promise<number> => {
  await sql(`CREATE TABLESPACE closed DATAFILE '${DATA}/closed01.dbf' SIZE 5M;`, 'ALTER TABLESPACE closed READ ONLY;');
  const listed = await sql("SELECT 'no' || file# AS marked FROM v$datafile WHERE name LIKE '%closed01%';");
  return Number(/^no(\d+)/m.exec(listed)?.[1]);
};
const crashAndLose = async (...files: string[]): Promise<void> => {
  await sql('SHUTDOWN ABORT', 'STARTUP MOUNT');
  await lab.bench.shell(database, `rm ${files.map((file) => `${DATA}/${file}`).join(' ')}`);
};

describe('a read-only datafile in a full restore', () => {
  it('is settled once restored, and the second RESTORE skips every file', async () => {
    const closed = await closedTablespace();
    await rman(`BACKUP DATAFILE ${closed} FORMAT '/home/oracle/ro_%U';`);
    await sql('ALTER SYSTEM SWITCH LOGFILE;', 'ALTER SYSTEM SWITCH LOGFILE;');
    await backupUsers('/home/oracle', 'rw');
    await crashAndLose('closed01.dbf', 'users01.dbf');
    const preview = await rman(`RESTORE DATAFILE ${closed}, 4 PREVIEW SUMMARY;`);
    const start = Number(/^Media recovery start SCN is (\d+)$/m.exec(preview)?.[1]);
    const alone = await rman(`RESTORE DATAFILE ${closed} PREVIEW SUMMARY;`);
    expect(alone).toMatch(/^List of Backups$/m);
    expect(alone).not.toContain('Media recovery start SCN');
    await rman(`RESTORE DATAFILE ${closed}, 4;`);
    const waiting = await sql("SELECT 'no' || file# AS marked, change# FROM v$recover_file;");
    expect([...waiting.matchAll(/^no(\d+)\s+(\d+)/gm)].map((row) => [Number(row[1]), Number(row[2])])).toEqual([[4, start]]);
    const again = await rman(`RESTORE DATAFILE ${closed}, 4;`);
    expect(again).toContain(`skipping datafile 4; already restored to file ${DATA}/users01.dbf`);
    expect(again).toContain(`skipping datafile ${closed}; already restored to file ${DATA}/closed01.dbf`);
    expect(again).toMatch(/^restore not done; all files read only, offline, excluded, or already restored$/m);
    const recovery = await rman('RECOVER DATABASE;', 'ALTER DATABASE OPEN;');
    expect(recovery).toMatch(new RegExp(`device type=DISK\\ndatafile ${closed} not processed because file is read-only\\n\\nstarting media recovery`));
    expect(recovery).toMatch(/^Statement processed$/m);
  });
});

describe('STARTUP FORCE from RMAN', () => {
  it('mounts a database that was open', async () => {
    const output = await rman('STARTUP FORCE MOUNT;', 'RESTORE DATABASE PREVIEW;');
    expect(output).toMatch(/Oracle instance started\ndatabase mounted\n\nTotal System Global Area/);
    expect(output).not.toMatch(/database opened|RMAN-06171/);
  });

  it('reports a file that keeps the database closed as a failure of the startup command', async () => {
    await lab.bench.shell(database, `rm ${DATA}/users01.dbf`);
    const output = await rman('STARTUP FORCE;');
    expect(output).toMatch(/Oracle instance started\ndatabase mounted\nRMAN-00571/);
    expect(output).toMatch(/RMAN-03002: failure of startup command at \S+ \S+\nORA-01157: [^\n]+\nORA-01110: /);
    expect(output).not.toContain('Total System Global Area');
  });
});

describe('a backup piece that is not there any more', () => {
  const twoBackups = async (): Promise<string> => {
    await backupUsers('/home/oracle', 'olda');
    const newest = /piece handle=(\S+)/.exec(await backupUsers('/home/oracle', 'newb'))?.[1] ?? '';
    await lab.bench.shell(database, `mv ${newest} /home/oracle/hidden`);
    return newest;
  };
  const failure = (piece: string): string => [
    `channel ORA_DISK_1: reading from backup piece ${piece}`,
    `channel ORA_DISK_1: ORA-19870: error while restoring backup piece ${piece}`,
    `ORA-19505: failed to identify file "${piece}"`,
    'ORA-27037: unable to obtain file status',
    'Linux-x86_64 Error: 2: No such file or directory',
    'Additional information: 7', '', 'failover to previous backup', '', '',
  ].join('\n');

  it('makes RESTORE and RESTORE VALIDATE fail over to the previous backup, while PREVIEW lists it', async () => {
    const newest = await twoBackups();
    await crashAndLose('users01.dbf');
    expect(await rman('RESTORE DATAFILE 4 PREVIEW SUMMARY;')).toMatch(/^\d+\s+B\s+F\s+A .+ NEWB\s*$/m);
    const validation = await rman('RESTORE DATAFILE 4 VALIDATE;');
    expect(validation).toContain(`${failure(newest)}channel ORA_DISK_1: starting validation of datafile backup set`);
    const restore = await rman('RESTORE DATAFILE 4;');
    expect(restore).toContain(`${failure(newest)}channel ORA_DISK_1: starting datafile backup set restore`);
    expect(restore).toMatch(/piece handle=\S+ tag=OLDA\n/);
  });

  it('aborts with RMAN-06023 once the share of every backup is unmounted, and works again after mount', async () => {
    await backupUsers(BACKUP_MOUNT, 'shared');
    await lab.bench.shell(database, `umount ${BACKUP_MOUNT}`);
    expect(await lab.bench.shell(database, `ls ${BACKUP_MOUNT}`)).not.toContain('shared');
    await crashAndLose('users01.dbf');
    expect(await rman('RESTORE DATAFILE 4;')).toMatch(/failover to previous backup\n[\s\S]*RMAN-06026: some targets not found - aborting restore\nRMAN-06023: no backup or copy of datafile 4 found to restore/);
    await lab.bench.shell(database, `mount ${BACKUP_MOUNT}`);
    expect(await rman('RESTORE DATAFILE 4;', 'RECOVER DATAFILE 4;', 'ALTER DATABASE OPEN;')).toMatch(/^Statement processed$/m);
  });
});

describe('the whole database moved to another disk', () => {
  it('WITNESS: SET NEWNAME FOR DATABASE, RESTORE, SWITCH and RECOVER open on the new files', async () => {
    await rman("BACKUP DATABASE FORMAT '/home/oracle/%U';");
    await sql('SHUTDOWN ABORT', 'STARTUP MOUNT');
    await lab.bench.shell(database, 'mkdir -p /u02/new && chown oracle:oinstall /u02/new');
    const output = await rman('RUN {', "SET NEWNAME FOR DATABASE TO '/u02/new/%b';", 'RESTORE DATABASE;', 'SWITCH DATAFILE ALL;', 'RECOVER DATABASE;', '}', 'ALTER DATABASE OPEN;');
    expect(output).toMatch(/^Statement processed$/m);
    expect(await sql('SELECT name FROM v$datafile WHERE file# = 1;')).toContain('/u02/new/system01.dbf');
  });
});

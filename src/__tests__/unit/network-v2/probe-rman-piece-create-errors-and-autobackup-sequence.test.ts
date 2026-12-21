/*
 * Probe: two defects measured on the lab of the RMAN book while writing chapter 7 (CONFIGURE CHANNEL and CONTROLFILE AUTOBACKUP FORMAT to /sauvegardes).
 *
 * 1. A piece RMAN cannot create printed `RMAN-03002: failure of backup command at …` then `RMAN-19625: ORA-19504: failed to create file "…"` and
 *    ORA-27040, with no OS line. RMAN-19625 does not exist: the internal VFS_WRITE_ERROR category was mapped onto an invented code. The stack real RMAN prints
 *    for a file it cannot create is measured on RMAN 23.26.4 in probe-rman-restore-spfile-pfile-measured-on-rman-23 (ORA-19504, ORA-27040,
 *    `Linux-x86_64 Error: 2: No such file or directory`, `Additional information: 1`), and a BACKUP channel failure opens on `RMAN-03009: failure of backup
 *    command on ORA_DISK_1 channel at …` (probe-rman-backup-to-destination-measured-on-rman-23). The errno is the one open(2) gives the oracle process:
 *    13 Permission denied for a directory oracle cannot write, 2 for a missing one. The forum transcripts the search engines index for "ORA-27040"
 *    (forums.oracle.com, unreachable from this network) show the same four lines with `Error: 13: Permission denied`. A name taken by a directory is
 *    refused like a name taken by a file (ORA-27038): the piece is opened with O_CREAT|O_EXCL, which answers EEXIST for any existing name.
 * 2. `%F` numbered its QQ with the decimal backup-set number (`c-<dbid>-<day>-02`, then `-04`). The 19c formatSpec page: "QQ is the sequence in hexadecimal
 *    number that starts with 00 and has a maximum of 'FF'"; the first autobackup captured on RMAN 23.26 (probe-rman-msgno-measured-on-rman-23) is `-00`.
 *    QQ now counts the autobackups of that day already in the repository or in the format's directory, written in lowercase hexadecimal.
 *
 * Discriminated with git stash on src/network, src/database and src/terminal: 8 of 9 cases fall before the fix (permission denied, missing directory,
 * directory in the way, the invented code, the -00/-01 sequence, the same sequence under a format that puts text around %F, the hexadecimal unit case, and
 * RESTORE CONTROLFILE FROM AUTOBACKUP, which found -06 where the newest name is now -01). The one that passes either way is the WITNESS: a piece in a
 * directory oracle owns is written, proving the lab and its mount sound.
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
import { resolveFormatSpec } from '@/terminal/subshells/rman/core/formatSpec';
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

const pieceFailure = (path: string, osLine: string): RegExp => new RegExp(
  `^RMAN-03009: failure of backup command on ORA_DISK_1 channel at \\d\\d/\\d\\d/\\d{4} \\d\\d:\\d\\d:\\d\\d\\n`
  + `ORA-19504: failed to create file "${path}"\\nORA-27040: file create error, unable to create file\\n${osLine}\\nAdditional information: 1$`, 'm');

describe('a backup piece RMAN cannot create', () => {
  it('WITNESS: a piece in a directory oracle owns is written', async () => {
    const output = await rman(`BACKUP DATAFILE 4 FORMAT '${BACKUP_MOUNT}/users_%U';`);
    expect(output).toMatch(/piece handle=\/sauvegardes\/users_\w{8}_1_1 tag=/);
    expect(output).not.toMatch(/RMAN-\d{5}/);
  });

  it('a directory oracle cannot write is refused with the OS error 13', async () => {
    await lab.bench.shell(database, 'mkdir -p /srv/ferme');
    const output = await rman(`BACKUP DATAFILE 4 FORMAT '/srv/ferme/users_%U';`);
    expect(output).toMatch(pieceFailure('/srv/ferme/users_\\w{8}_1_1', 'Linux-x86_64 Error: 13: Permission denied'));
    expect(output).not.toContain('Finished backup at');
  });

  it('a missing directory is refused with the OS error 2', async () => {
    const output = await rman(`BACKUP DATAFILE 4 FORMAT '/nulle/part/users_%U';`);
    expect(output).toMatch(pieceFailure('/nulle/part/users_\\w{8}_1_1', 'Linux-x86_64 Error: 2: No such file or directory'));
  });

  it('a name taken by a directory is refused as an existing file', async () => {
    await lab.bench.shell(database, `mkdir -p ${BACKUP_MOUNT}/dossier && chown oracle:oinstall ${BACKUP_MOUNT}/dossier`);
    const output = await rman(`BACKUP DATAFILE 4 FORMAT '${BACKUP_MOUNT}/dossier';`);
    expect(output).toMatch(/^ORA-19504: failed to create file "\/sauvegardes\/dossier"\nORA-27038: created file already exists\nAdditional information: 1$/m);
  });

  it('no invented RMAN code is printed', async () => {
    const output = await rman(`BACKUP DATAFILE 4 FORMAT '/nulle/part/users_%U';`);
    expect(output).toContain('ORA-19504');
    expect(output).not.toContain('RMAN-19625');
    expect(output).not.toContain('RMAN-03002');
  });
});

describe('%F numbers the autobackups of a day in hexadecimal from 00', () => {
  it('the first autobackup of the day ends in -00, the second in -01', async () => {
    const output = await rman(
      `CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '${BACKUP_MOUNT}/%F';`,
      'BACKUP DATAFILE 4;',
      'BACKUP DATAFILE 4;',
    );
    const names = [...output.matchAll(/piece handle=\/sauvegardes\/(c-\d+-\d{8}-[0-9a-f]{2}) /g)].map((match) => match[1]);
    expect(names.map((name) => name.slice(-3))).toEqual(['-00', '-01']);
  });

  it('a format that puts text around %F numbers its own names', async () => {
    const output = await rman(
      `CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '${BACKUP_MOUNT}/cf_%F.ctl';`,
      'BACKUP DATAFILE 4;',
      'BACKUP DATAFILE 4;',
    );
    const names = [...output.matchAll(/piece handle=\/sauvegardes\/cf_c-\d+-\d{8}-([0-9a-f]{2})\.ctl /g)].map((match) => match[1]);
    expect(names).toEqual(['00', '01']);
    expect(output).not.toMatch(/RMAN-\d{5}/);
  });

  it('the sequence is written in lowercase hexadecimal', () => {
    const at = new Date(2026, 11, 21, 10, 0, 0);
    const name = resolveFormatSpec('%F', {
      dbName: 'ORCL', dbId: 1234567890, activationId: 1, setNumber: 42, pieceNumber: 1, copyNumber: 1, logSequence: 1, logThread: 1, at, autobackupSequence: 10,
    });
    expect(name).toBe('c-1234567890-20261221-0a');
  });

  it('RESTORE CONTROLFILE FROM AUTOBACKUP finds the newest name it wrote', async () => {
    const output = await rman(
      `CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '${BACKUP_MOUNT}/%F';`,
      'BACKUP DATAFILE 4;',
      'BACKUP DATAFILE 4;',
      "RESTORE CONTROLFILE TO '/home/oracle/cf.ctl' FROM AUTOBACKUP;",
    );
    const restore = output.slice(output.indexOf('Starting restore'));
    expect(restore).toMatch(/c-\d+-\d{8}-01/);
    expect(restore).not.toMatch(/c-\d+-\d{8}-00/);
    expect(output).not.toMatch(/RMAN-\d{5}/);
  });
});

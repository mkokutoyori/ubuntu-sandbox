/**
 * CONFIGURE forms the real RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4) accepts (container ora; every one cleared in the same batch, `show all` compared identical to the capture taken before):
 * - `configure db_unique_name 'n' connect identifier 'x'` stores `CONFIGURE DB_UNIQUE_NAME 'n' CONNECT IDENTIFIER  'x';` (two spaces), `show db_unique_name` lists it, a second one for the same name
 *   prints the old block then the new one, `configure db_unique_name 'n' clear` prints the old line and `old RMAN configuration parameters are successfully deleted`; in SHOW ALL the line follows COMPRESSION ALGORITHM.
 * - `configure channel device type disk format 'x' maxpiecesize 0` is stored with the keyword in capitals (`MAXPIECESIZE 0`), where the simulator kept it as typed.
 * - `configure default device type to foo` stores `'FOO'`; SHOW ALL then lists a defaulted FOO line before the DISK one for autobackup format, device type, datafile and archivelog copies;
 *   `configure device type foo clear` prints only the reset message; `backup spfile` then fails with ORA-19554 (device type: FOO) + ORA-27001 and writes no piece.
 * - `configure db_unique_name 'unknown' clear` prints only `old RMAN configuration parameters are successfully deleted`; `configure snapshot controlfile name to ''` is RMAN-03002 + ORA-07202 + Help line, the stored name is untouched.
 * Discriminated with git stash on src/terminal and src/database: 9 of the 10 cases fall; the witness (`configure default device type to sbt` still stores 'SBT_TAPE') passes either way.
 * The product announces itself as 19.3, whose RMAN prints no `Help:` line and no long ORA-12154 text (no such line in the 19.3 captures; texts of its oraus.msg): both were dropped from the expectations.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;
let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

describe('CONFIGURE forms accepted by the real tool', () => {
  it('stores a DB_UNIQUE_NAME with its connect identifier, replaces it and clears it', () => {
    expect(run("configure db_unique_name 'nosuch' connect identifier 'x';")).toContain("new RMAN configuration parameters:\nCONFIGURE DB_UNIQUE_NAME 'nosuch' CONNECT IDENTIFIER  'x';\nnew RMAN configuration parameters are successfully stored");
    expect(run('show db_unique_name;')).toContain("CONFIGURE DB_UNIQUE_NAME 'nosuch' CONNECT IDENTIFIER  'x';");
    expect(run("configure db_unique_name 'nosuch' connect identifier 'y';")).toContain("old RMAN configuration parameters:\nCONFIGURE DB_UNIQUE_NAME 'nosuch' CONNECT IDENTIFIER  'x';\nnew RMAN configuration parameters:\nCONFIGURE DB_UNIQUE_NAME 'nosuch' CONNECT IDENTIFIER  'y';");
    expect(run("configure db_unique_name 'nosuch' clear;")).toContain("old RMAN configuration parameters:\nCONFIGURE DB_UNIQUE_NAME 'nosuch' CONNECT IDENTIFIER  'y';\nold RMAN configuration parameters are successfully deleted");
    expect(run('show db_unique_name;')).toContain('RMAN configuration has no stored or default parameters');
  });

  it('lists the DB_UNIQUE_NAME between the compression algorithm and the RMAN output in SHOW ALL', () => {
    run("configure db_unique_name 'nosuch' connect identifier 'x';");
    const lines = run('show all;').split('\n');
    const at = lines.findIndex(entry => entry.startsWith('CONFIGURE DB_UNIQUE_NAME'));
    expect(lines[at - 1]).toMatch(/^CONFIGURE COMPRESSION ALGORITHM/);
    expect(lines[at + 1]).toMatch(/^CONFIGURE RMAN OUTPUT/);
  });

  it('keeps the channel keywords in capitals', () => {
    expect(run("configure channel device type disk format 'x' maxpiecesize 0;")).toContain("CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT   'x' MAXPIECESIZE 0;");
  });

  it('stores an unknown default device type in capitals', () => {
    expect(run('configure default device type to foo;')).toContain("new RMAN configuration parameters:\nCONFIGURE DEFAULT DEVICE TYPE TO 'FOO';\nnew RMAN configuration parameters are successfully stored");
  });

  it('lists the defaulted FOO lines before the DISK ones in SHOW ALL', () => {
    run('configure default device type to foo;');
    const all = run('show all;');
    expect(all).toContain("CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE FOO TO '%F'; # default\nCONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '%F'; # default");
    expect(all).toContain('CONFIGURE DEVICE TYPE FOO PARALLELISM 1 BACKUP TYPE TO BACKUPSET; # default\nCONFIGURE DEVICE TYPE DISK PARALLELISM 1');
    expect(all).toContain('CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE FOO TO 1; # default\nCONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE DISK');
    expect(all).toContain('CONFIGURE ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE FOO TO 1; # default\nCONFIGURE ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE DISK');
  });

  it('clears the default device type and the FOO device type', () => {
    run('configure default device type to foo;');
    expect(run('configure default device type clear;')).toContain("old RMAN configuration parameters:\nCONFIGURE DEFAULT DEVICE TYPE TO 'FOO';\nRMAN configuration parameters are successfully reset to default value");
    expect(run('configure device type foo clear;').trim()).toMatch(/RMAN configuration parameters are successfully reset to default value$/);
    expect(run('show all;')).not.toContain('FOO');
  });

  it('refuses a backup on an unsupported default device type', () => {
    run('configure default device type to foo;');
    const out = run("backup spfile tag 'zzfoo';");
    expect(out).toContain('ORA-19554: error allocating device, device type: FOO, device name: ');
    expect(out).toContain('ORA-27001: unsupported device type');
  });

  it('answers a clear of an unknown DB_UNIQUE_NAME with the deletion line only', () => {
    expect(run("configure db_unique_name 'zznone' clear;").trim().split('\n').pop()).toBe('old RMAN configuration parameters are successfully deleted');
    expect(run("configure db_unique_name 'zznone' clear;")).not.toContain('old RMAN configuration parameters:');
  });

  it('refuses an empty snapshot controlfile name with ORA-07202', () => {
    const out = run("configure snapshot controlfile name to '';");
    expect(out).toContain('RMAN-03002: failure of configure command at');
    expect(out).toContain('ORA-07202: sltln: invalid parameter to sltln.');
    expect(run('show snapshot controlfile name;')).toContain('# default');
  });

  it('keeps SBT as SBT_TAPE (witness)', () => {
    expect(run('configure default device type to sbt;')).toContain("CONFIGURE DEFAULT DEVICE TYPE TO 'SBT_TAPE';");
  });
});

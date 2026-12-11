/**
 * CONFIGURE validation and the tape device measured on RMAN 23.26.4 (container ora, 60 forms, every change cleared in the same batch): `configure encryption algorithm` accepts exactly 'AES128', 'AES192'
 * and 'AES256' (a lower-case or other name is RMAN-03002 + RMAN-06763); `configure compression algorithm 'x' [as of release 'r'] [optimize for load true|false]` accepts BASIC, LOW, MEDIUM, HIGH in any case,
 * keeps the name as typed in SHOW, prints `OPTIMIZE FOR LOAD FALSE;` when asked, and refuses any other name with RMAN-06806; `configure controlfile autobackup format ... to 'x'` without %F is RMAN-06492;
 * `configure exclude for tablespace nosuch` is RMAN-20202 + RMAN-06019; with the default device type SBT_TAPE (or `backup device type sbt`) every BACKUP stops after `Starting backup` with RMAN-03002,
 * ORA-19554 (device type SBT_TAPE), ORA-27211 and `Additional information: 2`, no channel and no set, while `backup device type disk` still works. The simulator stored the invalid names (an encryption
 * algorithm 'AESN', a format without %F, an unknown tablespace), refused the full compression syntax and ran the tape backup on disk.
 * Not built: `configure device type sbt ...` (stored as 'SBT_TAPE' beside the disk line), `device type disk backup type to compressed backupset|copy`, `configure auxname`, `configure exclude clear` syntax error, `default device type to tape`.
 * Discriminated with git stash on src/terminal: 5 of the 6 cases fall; the witness (the disk override still backs up) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  const lab: RmanLab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

describe('CONFIGURE validation', () => {
  it('the encryption algorithm is one of three exact names', () => {
    expect(run("CONFIGURE ENCRYPTION ALGORITHM 'aes192';")).toContain('RMAN-06763: specified encryption algorithm not supported');
    expect(run("CONFIGURE ENCRYPTION ALGORITHM 'AES999';")).toContain('RMAN-06763');
    expect(run("CONFIGURE ENCRYPTION ALGORITHM 'AES192';")).toContain("CONFIGURE ENCRYPTION ALGORITHM 'AES192';");
  });

  it('the compression algorithm takes the release and the load clause, keeps the typed name and refuses others', () => {
    expect(run("CONFIGURE COMPRESSION ALGORITHM 'MEDIUM' AS OF RELEASE 'DEFAULT';")).toContain("CONFIGURE COMPRESSION ALGORITHM 'MEDIUM' AS OF RELEASE 'DEFAULT' OPTIMIZE FOR LOAD TRUE;");
    expect(run("CONFIGURE COMPRESSION ALGORITHM 'low' OPTIMIZE FOR LOAD FALSE;")).toContain("CONFIGURE COMPRESSION ALGORITHM 'low' AS OF RELEASE 'DEFAULT' OPTIMIZE FOR LOAD FALSE;");
    expect(run('SHOW COMPRESSION ALGORITHM;')).toContain("'low' AS OF RELEASE 'DEFAULT' OPTIMIZE FOR LOAD FALSE;");
    expect(run("CONFIGURE COMPRESSION ALGORITHM 'ZLIB';")).toContain("RMAN-06806: compression algorithm 'ZLIB' of release DEFAULT not found");
  });

  it('an autobackup format without %F and an unknown excluded tablespace are refused', () => {
    expect(run("CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO 'x';")).toContain('RMAN-06492: control file AUTOBACKUP format "x" must specify a "%F" format specifier');
    expect(run('CONFIGURE EXCLUDE FOR TABLESPACE NOSUCH;')).toMatch(/RMAN-20202: Tablespace not found in the recovery catalog\nRMAN-06019: could not translate tablespace name "NOSUCH"/);
  });
});

describe('the tape device', () => {
  const failure = /Starting backup at \S+\n[\s\S]*RMAN-03002: failure of backup command at [^\n]*\nORA-19554: error allocating device, device type: SBT_TAPE, device name: \nORA-27211: failed to load media management library\nAdditional information: 2/;

  it('a default device type SBT makes BACKUP fail without a channel or a set', () => {
    run('CONFIGURE DEFAULT DEVICE TYPE TO SBT;');
    const out = run('BACKUP SPFILE TAG T1;');
    expect(out).toMatch(failure);
    expect(out).not.toContain('allocated channel');
    expect(run("LIST BACKUP SUMMARY TAG T1;")).toContain('specification does not match any backup in the repository');
  });

  it('BACKUP DEVICE TYPE SBT fails the same way with the default on disk', () => {
    expect(run('BACKUP DEVICE TYPE SBT SPFILE;')).toMatch(failure);
  });

  it('WITNESS: BACKUP DEVICE TYPE DISK still backs up while the default is SBT', () => {
    run('CONFIGURE DEFAULT DEVICE TYPE TO SBT;');
    const out = run('BACKUP DEVICE TYPE DISK SPFILE TAG T2;');
    expect(out).toContain('Finished backup at');
    expect(out).not.toContain('ORA-19554');
  });
});

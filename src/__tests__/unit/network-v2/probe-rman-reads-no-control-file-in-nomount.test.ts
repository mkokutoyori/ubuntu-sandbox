/**
 * Probe: without a recovery catalog, a command that reads the RMAN repository
 * needs the control file, hence a mounted database.
 *
 * Authority: transcripts p39 and p43 of RMAN 19.3 (STARTUP NOMOUNT, then each
 * command). Every one answers ORA-01507; a REPORT driven by the retention
 * policy announces the policy first, CROSSCHECK, DELETE OBSOLETE and VALIDATE
 * allocate their channel first, SHOW ALL answers.
 *
 * Measured before the change: LIST and REPORT printed the lists of a control
 * file that was lost, CROSSCHECK and DELETE OBSOLETE succeeded on zero object,
 * VALIDATE DATABASE read every datafile.
 *
 * Discrimination (git stash): 11 of the 13 cases fall. Two pass either way:
 * SHOW ALL (non-regression) and the mounted database (witness of the lab).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  resetAllOracleInstances();
  Logger.reset();
  lab = await buildRmanLab();
  rman('BACKUP DATAFILE 4;');
  rman('SHUTDOWN ABORT;\nSTARTUP NOMOUNT;');
});

const rman = (script: string): string => lab.sh(lab.prod, `rman target / <<'EOF'\n${script}\nEOF`);
const POLICY = /RMAN retention policy will be applied to the command\nRMAN retention policy is set to redundancy 1\n/;

const refused = (output: string, verb: string): void => {
  expect(output).toMatch(new RegExp(`RMAN-03002: failure of ${verb} command at [^\\n]+\\nORA-01507: database not mounted`));
};

describe('NOMOUNT, no recovery catalog', () => {
  it.each(['LIST BACKUP SUMMARY;', 'LIST COPY;', 'LIST ARCHIVELOG ALL;', 'LIST INCARNATION;', 'LIST RESTORE POINT ALL;'])('%s', (command) => {
    refused(rman(command), 'list');
  });

  it.each(['REPORT SCHEMA;', 'REPORT UNRECOVERABLE;'])('%s', (command) => {
    const output = rman(command);
    refused(output, 'report');
    expect(output).not.toMatch(POLICY);
  });

  it.each(['REPORT NEED BACKUP;', 'REPORT OBSOLETE;'])('%s announces the policy first', (command) => {
    const output = rman(command);
    refused(output, 'report');
    expect(output).toMatch(POLICY);
  });

  it('CROSSCHECK, DELETE OBSOLETE and VALIDATE fail after their channel', () => {
    for (const [command, verb] of [['CROSSCHECK BACKUP;', 'crosscheck'], ['DELETE NOPROMPT OBSOLETE;', 'delete'], ['VALIDATE DATABASE;', 'validate']]) {
      const output = rman(command);
      refused(output, verb);
      expect(output).toMatch(/channel ORA_DISK_1: SID=\d+ device type=DISK/);
    }
  });

  it('SHOW ALL answers', () => {
    expect(rman('SHOW ALL;')).toMatch(/CONFIGURE RETENTION POLICY TO REDUNDANCY 1; # default/);
  });

  it('mounted, the backup is listed again', () => {
    expect(rman('ALTER DATABASE MOUNT;\nLIST BACKUP SUMMARY;')).toMatch(/^\d+\s+B\s+F\s+A\s+DISK/m);
  });

  it('LIST answers ORA-01507 inside the session that started the instance', () => {
    refused(rman('SHUTDOWN ABORT;\nSTARTUP NOMOUNT;\nLIST BACKUP;'), 'list');
  });
});

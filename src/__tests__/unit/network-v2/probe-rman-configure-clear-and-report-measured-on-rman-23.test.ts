/**
 * Measured on RMAN 23.26.4 (Docker container `ora`, cmdfile batches): CONFIGURE prints what it stored. A set prints `new RMAN configuration parameters:`, the line, then
 * `new RMAN configuration parameters are successfully stored`, preceded by an `old RMAN configuration parameters:` block only when the parameter had a record; a CLEAR prints the
 * old line, when there was a record, then `RMAN configuration parameters are successfully reset to default value`; EXCLUDE and CHANNEL have their own wording; a CONFIGURE ... CLEAR
 * of every parameter exists (it was a parse error, "unrecognized CONFIGURE clause"); sizes read `10 M`, the SBT default device is `'SBT_TAPE'`, the channel format has three spaces
 * (`FORMAT   '...'`); MAXSETSIZE outside 1 KB..2048 GB is RMAN-06192, REDUNDANCY 0 RMAN-06532, window 0 RMAN-06621, parallelism out of 1-254 RMAN-06475, backup copies out of 1-4 RMAN-06411,
 * each under `RMAN-03002: failure of configure command at`. SQL 'stmt' prints `sql statement: stmt` after the repository notice and nothing else on success (the simulator added
 * "Statement processed"); a failing one ends in RMAN-03009 `failure of sql command on default channel` + RMAN-11003.
 * Not reproduced: the second device type (SBT_TAPE) lines SHOW ALL prints once SBT is configured, RMAN-08591 for ARCHIVELOG DELETION POLICY ... APPLIED ON ALL STANDBY.
 * Discriminated with git stash on src: all 17 cases fall (CONFIGURE printed one fixed line, had no CLEAR, accepted out-of-range values; SQL added a line).
 * Corrected since: "a CLEAR prints the default as the old line even when nothing was configured" was a false premise. Re-measured on 23.26 (container ora, V$RMAN_CONFIGURATION
 * empty first) and on 19.9 (container ora19): a CLEAR of a parameter without a record prints the reset line alone; after an explicit CONFIGURE BACKUP OPTIMIZATION OFF the CLEAR
 * prints `old ... OFF;` first. The old block follows the record (V$RMAN_CONFIGURATION), not the value.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
});

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));

describe('CONFIGURE set', () => {
  it('prints the new line, and no old block when the previous value was the default', () => {
    const out = rman('CONFIGURE RETENTION POLICY TO REDUNDANCY 2;');
    expect(out).toContain('new RMAN configuration parameters:\nCONFIGURE RETENTION POLICY TO REDUNDANCY 2;\nnew RMAN configuration parameters are successfully stored');
    expect(out).not.toContain('old RMAN configuration parameters');
  });

  it('prints the old block when the previous value was not the default', () => {
    const out = rman('CONFIGURE RETENTION POLICY TO REDUNDANCY 2;', 'CONFIGURE RETENTION POLICY TO REDUNDANCY 3;');
    expect(out).toContain('old RMAN configuration parameters:\nCONFIGURE RETENTION POLICY TO REDUNDANCY 2;\nnew RMAN configuration parameters:\nCONFIGURE RETENTION POLICY TO REDUNDANCY 3;\nnew RMAN configuration parameters are successfully stored');
  });

  it('writes sizes with a space and the SBT device quoted', () => {
    const out = rman('CONFIGURE MAXSETSIZE TO 10M;', 'CONFIGURE DEFAULT DEVICE TYPE TO SBT;');
    expect(out).toContain('CONFIGURE MAXSETSIZE TO 10 M;');
    expect(out).toContain("CONFIGURE DEFAULT DEVICE TYPE TO 'SBT_TAPE';");
  });

  it('writes the channel format with three spaces', () => {
    expect(rman("CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/tmp/%U';")).toContain("CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT   '/tmp/%U';");
  });

  it('EXCLUDE announces the tablespace instead of printing a block', () => {
    const out = rman('CONFIGURE EXCLUDE FOR TABLESPACE users;');
    expect(out).toContain('Tablespace USERS will be excluded from future whole database backups\nnew RMAN configuration parameters are successfully stored');
    expect(out).not.toContain('new RMAN configuration parameters:');
  });
});

describe('CONFIGURE CLEAR', () => {
  it('resets a parameter and prints its old line', () => {
    const out = rman('CONFIGURE BACKUP OPTIMIZATION ON;', 'CONFIGURE BACKUP OPTIMIZATION CLEAR;');
    expect(out).toContain('old RMAN configuration parameters:\nCONFIGURE BACKUP OPTIMIZATION ON;\nRMAN configuration parameters are successfully reset to default value');
    expect(rman('SHOW BACKUP OPTIMIZATION;')).toContain('CONFIGURE BACKUP OPTIMIZATION OFF; # default');
  });

  it('prints the reset line alone when nothing was configured, the old line when the default was configured explicitly', () => {
    const unset = rman('CONFIGURE BACKUP OPTIMIZATION CLEAR;');
    expect(unset).toContain('RMAN configuration parameters are successfully reset to default value');
    expect(unset).not.toContain('old RMAN configuration parameters:');
    expect(rman('CONFIGURE BACKUP OPTIMIZATION OFF;', 'CONFIGURE BACKUP OPTIMIZATION CLEAR;')).toContain('old RMAN configuration parameters:\nCONFIGURE BACKUP OPTIMIZATION OFF;\nRMAN configuration parameters are successfully reset to default value');
  });

  it('puts the retention policy back to REDUNDANCY 1', () => {
    rman('CONFIGURE RETENTION POLICY TO REDUNDANCY 3;', 'CONFIGURE RETENTION POLICY CLEAR;');
    expect(rman('SHOW RETENTION POLICY;')).toContain('CONFIGURE RETENTION POLICY TO REDUNDANCY 1; # default');
  });

  it('EXCLUDE ... CLEAR and CHANNEL ... CLEAR say the old parameters were deleted', () => {
    const exclude = rman('CONFIGURE EXCLUDE FOR TABLESPACE users;', 'CONFIGURE EXCLUDE FOR TABLESPACE users CLEAR;');
    expect(exclude).toContain('Tablespace USERS will be included in future whole database backups\nold RMAN configuration parameters are successfully deleted');
    const channel = rman("CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/tmp/%U';", 'CONFIGURE CHANNEL DEVICE TYPE DISK CLEAR;');
    expect(channel).toContain("old RMAN configuration parameters:\nCONFIGURE CHANNEL DEVICE TYPE DISK FORMAT   '/tmp/%U';\nold RMAN configuration parameters are successfully deleted");
  });
});

describe('CONFIGURE refusals', () => {
  it.each([
    ['CONFIGURE MAXSETSIZE TO 500;', 'RMAN-06192: maximum value for MAXPIECESIZE or MAXSETSIZE must be between 1 KB and 2048 GB'],
    ['CONFIGURE MAXSETSIZE TO 3000G;', 'RMAN-06192'],
    ['CONFIGURE RETENTION POLICY TO REDUNDANCY 0;', 'RMAN-06532: redundancy count must be greater than zero'],
    ['CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF 0 DAYS;', 'RMAN-06621: Recovery window days must be greater than zero'],
    ['CONFIGURE DEVICE TYPE DISK PARALLELISM 0;', 'RMAN-06475: parallelism setting out of range (1-254): 0'],
    ['CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE DISK TO 0;', 'RMAN-06411: backup copies setting out of range (1-4): 0'],
  ])('%s', (command, message) => {
    const out = rman(command);
    expect(out).toMatch(new RegExp(`RMAN-03002: failure of configure command at .*\\n${message.replace(/[()]/g, '\\$&')}`));
  });
});

describe('SQL', () => {
  it('prints the statement and nothing else on success, after the notice', () => {
    const out = rman("SQL 'select 1 from dual';");
    expect(out).toContain("using target database control file instead of recovery catalog\nsql statement: select 1 from dual");
    expect(out).not.toContain('Statement processed');
  });

  it('a failing statement ends in RMAN-03009 and RMAN-11003', () => {
    expect(rman("SQL 'select * from nosuch_tbl';")).toMatch(/RMAN-03009: failure of sql command on default channel at .*\nRMAN-11003: failure during parse\/execution of SQL statement: select \* from nosuch_tbl\nORA-/);
  });
});

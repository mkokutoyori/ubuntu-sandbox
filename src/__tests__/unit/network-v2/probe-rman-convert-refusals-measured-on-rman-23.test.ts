/**
 * CONVERT refusals measured on RMAN 23.26.4 (container ora, database open read-write, USERS read-write; 3 forms).
 * `convert datafile '<absent>' format '<f>'` prints `Starting conversion at target at <date>`, the channel lines, then RMAN-03002 `failure of conversion at target command`, ORA-19625, ORA-27037, the OS
 * error and the ORA-19625 Help line; `convert tablespace <ts> to platform '<p>' format '<f>'` on a read-write tablespace prints `Starting conversion at source`, `using channel` and RMAN-03002 `failure of
 * conversion at source command` + RMAN-06599 `Tablespace USERS is not read-only`; `convert database new database '<n>' to platform '<p>'` on a database not open read-only is RMAN-06920
 * `database <NAME> is not open read-only`. The simulator answered `unknown command` to all three. The success forms (a file that exists, a read-only tablespace, a read-only database) were not measured and
 * stay `unknown command` (a new `isOpenReadOnly` accessor of the Oracle context feeds the last one).
 * Discriminated with git stash on src/terminal: 3 of the 4 cases fall; the witness (an existing file is not claimed as a refusal) passes either way.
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

describe('CONVERT refusals', () => {
  it('a datafile that does not exist is ORA-19625 after the conversion banner and the channel', () => {
    expect(run("CONVERT DATAFILE '/tmp/nonexistent.dbf' FORMAT '/tmp/y.dbf';")).toMatch(/Starting conversion at target at \S+\n[\s\S]*allocated channel: ORA_DISK_1\nchannel ORA_DISK_1: SID=\d+ device type=DISK\n[\s\S]*RMAN-03002: failure of conversion at target command at [^\n]*\nORA-19625: error identifying file \/tmp\/nonexistent\.dbf\nORA-27037: unable to obtain file status\nLinux-x86_64 Error: 2: No such file or directory\nAdditional information: 7\s*$/);
  });

  it('a read-write tablespace is RMAN-06599', () => {
    expect(run("CONVERT TABLESPACE USERS TO PLATFORM 'Linux x86 64-bit' FORMAT '/tmp/%U';")).toMatch(/Starting conversion at source at \S+\n[\s\S]*using channel ORA_DISK_1\n[\s\S]*RMAN-03002: failure of conversion at source command at [^\n]*\nRMAN-06599: Tablespace USERS is not read-only\s*$/);
  });

  it('a database not open read-only is RMAN-06920', () => {
    expect(run("CONVERT DATABASE NEW DATABASE 'x' TO PLATFORM 'Linux x86 64-bit';")).toMatch(/RMAN-03002: failure of conversion at source command at [^\n]*\nRMAN-06920: database \w+ is not open read-only\s*$/);
  });

  it('WITNESS: an existing file is not answered as a missing one', () => {
    expect(run("CONVERT DATAFILE '/etc/passwd' FORMAT '/tmp/y.dbf';")).not.toContain('ORA-19625');
  });
});

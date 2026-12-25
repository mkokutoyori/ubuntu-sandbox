/**
 * Maintenance channels measured on RMAN 23.26.4 (container ora, error stacks only, nothing allocated):
 * - `allocate channel for maintenance device type sbt` stops with RMAN-03009 `failure of allocate command on ORA_MAINT_SBT_TAPE_1 channel at <time>`, ORA-19554 (device type SBT_TAPE, empty device
 *   name), ORA-27211 and `Additional information: 2`; `parms '...'` changes nothing;
 * - the channel name counts every attempt of the session, failed ones included (SBT_TAPE_1, then DISK_2, then SBT_TAPE_3);
 * - `device type disk connect 'sys/oracle@nosuch'` stops with RMAN-12001 `could not open channel ORA_MAINT_DISK_n`, RMAN-10008, RMAN-10003 and `ORA-12154: Cannot connect to database. Cannot find
 *   alias nosuch in <home>/network/admin/tnsnames.ora.` followed by the `Help:` line; the echoed statement shows `connect *` instead of the credentials.
 * The simulator answered `unknown command` to all of them. Discriminated with git stash on src/terminal and src/database: 4 of the 5 cases fall; the witness (a plain disk maintenance channel is
 * still allocated) passes either way.
 * The product announces itself as 19.3, whose RMAN prints no `Help:` line and no long ORA-12154 text (no such line in the 19.3 captures; texts of its oraus.msg): both were dropped from the expectations.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let run: (line: string) => string;
let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

describe('maintenance channel allocation', () => {
  it('SBT fails to load the media management library', () => {
    const out = run('allocate channel for maintenance device type sbt;');
    expect(out).toMatch(/RMAN-03009: failure of allocate command on ORA_MAINT_SBT_TAPE_1 channel at \d\d\/\d\d\/\d{4} \d\d:\d\d:\d\d/);
    expect(out).toContain('ORA-19554: error allocating device, device type: SBT_TAPE, device name: ');
    expect(out).toContain('ORA-27211: Failed to load Media Management Library\nAdditional information: 2');
  });

  it('counts the attempts of the session in the channel name', () => {
    expect(run("allocate channel for maintenance device type sbt parms 'ENV=(a=b)';")).toContain('ORA_MAINT_SBT_TAPE_1');
    expect(run("allocate channel for maintenance device type disk connect 'sys/oracle@nosuch';")).toContain('RMAN-12001: could not open channel ORA_MAINT_DISK_2');
    expect(run('allocate channel for maintenance device type sbt;')).toContain('ORA_MAINT_SBT_TAPE_3');
  });

  it('an unknown connect alias is ORA-12154 with the tnsnames path', () => {
    const out = run("allocate channel for maintenance device type disk connect 'sys/oracle@nosuch';");
    expect(out).toContain('RMAN-10008: could not create channel context');
    expect(out).toContain('RMAN-10003: unable to connect to target database');
    expect(out).toMatch(/ORA-12154: TNS:could not resolve the connect identifier specified/);
  });

  it('echoes connect * in a script', () => {
    const out = lab.prod.executeShellCommandSync("printf \"set echo on;\\nallocate channel for maintenance device type disk connect 'sys/oracle@nosuch';\\n\" | rman target /");
    expect(out).toContain('RMAN> allocate channel for maintenance device type disk connect *;');
    expect(out).not.toContain('sys/oracle');
  });

  it('witness: a plain disk maintenance channel is allocated', () => {
    const out = run('allocate channel for maintenance device type disk;');
    expect(out).toContain('allocated channel: ORA_MAINT_DISK_1');
  });
});

/**
 * Maintenance channels measured on RMAN 23.26.4 (container ora, error stacks only, nothing allocated):
 * - `allocate channel for maintenance device type sbt` stops with RMAN-03009 `failure of allocate command on ORA_MAINT_SBT_TAPE_1 channel at <time>`, ORA-19554 (device type SBT_TAPE, empty device
 *   name), ORA-27211 and `Additional information: 2`; `parms '...'` changes nothing;
 * - the channel name counts every attempt of the session, failed ones included (SBT_TAPE_1, then DISK_2, then SBT_TAPE_3);
 * - `device type disk connect 'sys/oracle@nosuch'` stops with RMAN-12001 `could not open channel ORA_MAINT_DISK_n`, RMAN-10008, RMAN-10003 and `ORA-12154: Cannot connect to database. Cannot find
 *   alias nosuch in <home>/network/admin/tnsnames.ora.` followed by the `Help:` line; the echoed statement shows `connect *` instead of the credentials.
 * The simulator answered `unknown command` to all of them. Discriminated with git stash on src/terminal and src/database: 4 of the 5 cases fall; the witness (a plain disk maintenance channel is
 * still allocated) passes either way.
 * The CONNECT operand of ALLOCATE CHANNEL and CONFIGURE CHANNEL opens a real Oracle Net logon, as CONNECT CATALOG does; it used to be a syntax error on the word `connect`, which the same message
 * announced as expected, because the grammar learned on 19.3 never typed it. Inferred, not captured: the same four lines on an ordinary channel as on a maintenance channel, and the operand read
 * with the value of PARMS. The five cases of the second group fall on the parent (75a), the counting case and the ORA-12154 case too.
 * The product announces itself as 19.3, whose RMAN prints no `Help:` line and no long ORA-12154 text (no such line in the 19.3 captures; texts of its oraus.msg): both were dropped from the expectations.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, RMAN_LAB_PROD_IP, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

const SAME_DATABASE = `${RMAN_LAB_PROD_IP}:1521/ORCL`;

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

describe('the CONNECT operand of a channel is a logon', () => {
  const REFUSED = ['RMAN-10008: could not create channel context', 'RMAN-10003: unable to connect to target database'];

  it('a connect identifier that answers opens a maintenance channel', () => {
    expect(run(`allocate channel for maintenance device type disk connect 'sys/oracle@${SAME_DATABASE}';`)).toContain('allocated channel: ORA_MAINT_DISK_1');
  });

  it('a wrong password is refused by the server', () => {
    const out = run(`allocate channel for maintenance device type disk connect 'sys/wrong@${SAME_DATABASE}';`);
    for (const line of ['RMAN-12001: could not open channel ORA_MAINT_DISK_1', ...REFUSED, 'ORA-01017']) expect(out).toContain(line);
  });

  it('a channel allocated in a block connects before the block works', () => {
    const out = run("run { allocate channel c1 device type disk connect 'sys/oracle@nosuch'; backup datafile 1; }");
    for (const line of ['RMAN-12001: could not open channel c1', ...REFUSED, 'ORA-12154']) expect(out).toContain(line);
    expect(out).not.toContain('piece handle');
    expect(run(`run { allocate channel c1 device type disk connect 'sys/oracle@${SAME_DATABASE}'; backup datafile 1; }`)).toContain('piece handle');
  });

  it('a configured channel connects when a command opens it, and not before', () => {
    expect(run("configure channel device type disk connect 'sys/oracle@nosuch';")).toContain('successfully stored');
    expect(run('list backup;')).not.toContain('RMAN-12001');
    const out = run('backup datafile 1;');
    for (const line of ['RMAN-12001: could not open channel ORA_DISK_1', ...REFUSED, 'ORA-12154']) expect(out).toContain(line);
    expect(run('configure channel device type disk clear;')).toContain('successfully deleted');
    expect(run('backup datafile 1;')).toContain('piece handle');
  });

  it('another operand may follow it', () => {
    expect(run("configure channel device type disk connect 'sys/oracle@nosuch' maxpiecesize 1g;")).toContain('successfully stored');
  });
});

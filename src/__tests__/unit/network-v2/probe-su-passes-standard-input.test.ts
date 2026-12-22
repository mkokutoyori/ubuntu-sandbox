/**
 * The command `su` runs reads the standard input su received (util-linux su.c: run_shell execs the shell with the descriptors it inherited; pam_rootok asks root for no password).
 * Measured: `echo hello | su - oracle -c cat` printed nothing, `su - oracle -c "sqlplus -s / as sysdba" <<S` ran no statement, `echo 'id -un' | su - oracle` ran nothing, and
 * after `echo hello | bash -c cat` a later `su - oracle -c cat <<S` printed `hello`, the input of the earlier command.
 * Discriminated with git stash on src outside the tests: 4 of the 5 cases fall; the witness passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const sh = async (command: string) => (await lab.prod.executeCommand(command)).trim();

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
});

describe('su and standard input', () => {
  it('witness: sudo -u passes a pipe to its command', async () => {
    expect(await sh('echo hello | sudo -u oracle cat')).toBe('hello');
  });

  it('passes a pipe and a here-document to -c', async () => {
    expect(await sh('echo hello | su - oracle -c cat')).toBe('hello');
    expect(await sh("su oracle -c 'cat; id -un' <<'S'\nbonjour\nS")).toBe('bonjour\noracle');
  });

  it('never hands over the input of an earlier command', async () => {
    await sh('echo hello | bash -c cat');
    await sh('echo hello | bash -c true');
    expect(await sh("su - oracle -c cat <<'S'\nbonjour\nS")).toBe('bonjour');
    expect(await sh('su - oracle -c cat < /dev/null')).toBe('');
  });

  it('feeds sqlplus and rman started through su', async () => {
    expect(await sh("su - oracle -c 'sqlplus -s / as sysdba' <<'S'\nSELECT 40 + 2 FROM dual;\nS")).toMatch(/\b42\b/);
    expect(await sh('echo "SHOW RETENTION POLICY;" | su - oracle -c "rman target /"')).toContain('CONFIGURE RETENTION POLICY TO REDUNDANCY 1; # default');
  });

  it('runs the commands it reads when no -c is given', async () => {
    expect(await sh("echo 'id -un' | su - oracle")).toBe('oracle');
  });
});

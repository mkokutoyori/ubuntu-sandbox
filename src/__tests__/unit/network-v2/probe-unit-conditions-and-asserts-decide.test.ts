/**
 * `Condition…=` and `Assert…=` in the [Unit] section.
 *
 * Measured before: every one of them was read and ignored. `touch /etc/ssh/sshd_not_to_be_run; systemctl restart ssh` started
 * sshd, although the unit Ubuntu ships says `ConditionPathExists=!/etc/ssh/sshd_not_to_be_run`; a unit with a false `Assert…=`
 * started too; `systemctl status` said nothing.
 *
 * Authority: systemd v249, `shared/condition.c` (the tests, the `|` and `!` prefixes, the reverse order of evaluation),
 * `core/unit.c` (a condition skips the start with success, an assertion fails it), `core/job.c` and `systemctl-show.c` (texts).
 *
 * Discriminated in a worktree at 57fbfd022: 4 of the 5 cases fall before. The WITNESS passes
 * either way: a unit whose conditions all hold started already.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
  EquipmentRegistry.resetInstance();
});

type Run = (command: string) => Promise<string>;

function machine(): Run {
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
  return async (command) => (await server.executeCommand(command)).trimEnd();
}

async function startsWith(run: Run, lines: readonly string[]): Promise<boolean> {
  await run(`rm -f /tmp/lance; printf '[Unit]\\n${lines.join('\\n')}\\n[Service]\\nType=oneshot\\nExecStart=/usr/bin/touch /tmp/lance\\n' > /etc/systemd/system/x.service; systemctl daemon-reload; systemctl start x`);
  return (await run('ls /tmp/lance 2>/dev/null')) === '/tmp/lance';
}

describe('conditions and assertions of a unit', () => {
  it('WITNESS: a unit whose conditions hold starts', async () => {
    expect(await startsWith(machine(), ['ConditionPathExists=/etc/passwd', 'AssertPathIsDirectory=/etc', 'ConditionVirtualization=!container'])).toBe(true);
  });

  it('ssh does not start when /etc/ssh/sshd_not_to_be_run exists, and says why', async () => {
    const run = machine();
    expect(await run('touch /etc/ssh/sshd_not_to_be_run; systemctl restart ssh; echo $?; systemctl is-active ssh')).toBe('0\ninactive');
    expect(await run('systemctl status ssh --no-pager')).toMatch(
      /^ {2}Condition: start condition failed at \w{3} [\d-]+ [\d:]+ UTC; .* ago\n {13}└─ ConditionPathExists=!\/etc\/ssh\/sshd_not_to_be_run was not met$/m);
    expect(await run('journalctl -u ssh -o cat')).toContain('Condition check resulted in OpenBSD Secure Shell server being skipped.');
    expect(await run('rm /etc/ssh/sshd_not_to_be_run; systemctl start ssh; systemctl is-active ssh')).toBe('active');
  });

  it('each test decides', async () => {
    const run = machine();
    for (const line of [
      'ConditionPathExists=/nulle/part', 'ConditionPathExistsGlob=/etc/pass*.nul', 'ConditionPathIsDirectory=/etc/passwd', 'ConditionPathIsSymbolicLink=/etc/passwd',
      'ConditionPathIsMountPoint=/etc', 'ConditionDirectoryNotEmpty=/srv', 'ConditionFileNotEmpty=/etc/machine-id.nul', 'ConditionFileIsExecutable=/etc/passwd',
      'ConditionKernelVersion=<3', 'ConditionVirtualization=container', 'ConditionSecurity=selinux', 'ConditionCapability=!CAP_SYS_ADMIN', 'ConditionHost=autre',
      'ConditionACPower=false', 'ConditionArchitecture=arm64', 'ConditionUser=!root', 'ConditionControlGroupController=v1', 'ConditionCPUs=>=4096',
      'ConditionMemory=>=999999999999999', 'ConditionEnvironment=ABSENTE', 'ConditionKernelCommandLine=absente', 'ConditionOSRelease=ID=debian',
    ]) expect(`${line} ${await startsWith(run, [line])}`).toBe(`${line} false`);
  }, 30_000);

  it('one trigger condition is enough, an empty line forgets the list', async () => {
    const run = machine();
    expect(await startsWith(run, ['ConditionPathExists=|/nulle', 'ConditionPathExists=|/etc/passwd'])).toBe(true);
    expect(await startsWith(run, ['ConditionPathExists=|/nulle', 'ConditionPathExists=|/autre'])).toBe(false);
    expect(await startsWith(run, ['ConditionPathExists=/nulle', 'ConditionPathExists='])).toBe(true);
    expect(await startsWith(run, ['ConditionKernelVersion=>=5.4 <6', 'ConditionOSRelease=VERSION_ID>=22'])).toBe(true);
  });

  it('a false assertion fails the start', async () => {
    const run = machine();
    await startsWith(run, ['AssertPathExists=/nulle']);
    expect(await run('systemctl start x; echo $?')).toBe('Assertion failed on job for x.service.\n1');
    expect(await run('systemctl status x --no-pager')).toMatch(/^ {5}Assert: start assertion failed at .* ago\n {13}AssertPathExists=\/nulle was not met$/m);
    expect(await run('journalctl -u x -o cat -n 1')).toBe('Assertion failed for x.service.');
  });
});

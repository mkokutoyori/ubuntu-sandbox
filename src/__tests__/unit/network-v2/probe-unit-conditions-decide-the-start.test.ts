/**
 * Condition*= / Assert*= of a unit, and the systemd-analyze verbs that read the same tables.
 *
 * Authority: systemd v249.11, src/shared/condition.c, src/core/unit.c (unit_start), src/core/job.c,
 * src/systemctl/systemctl-show.c (print_status_info), src/shared/bus-wait-for-jobs.c, src/analyze/analyze.c,
 * src/analyze/analyze-condition.c, src/shared/pretty-print.c, src/basic/string-util-fundamental.c.
 *
 * Measured before the change: a unit whose condition was false was started all the same, and systemd-analyze answered
 * "Unknown command verb" to unit-paths, exit-status, capability, syscall-filter, cat-config and condition.
 * Discrimination: 47 of the 51 cases fall on the parent tree. The four that pass either way are the witness (a true condition),
 * the trigger list and the unit that requires a skipped one (non-regression: both end with a unit that runs), and the version comparison (structural).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { compareVersions } from '@/network/devices/linux/systemd/VersionCompare';

let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);

async function unit(name: string, unitLines: readonly string[], execStart = '/bin/touch /tmp/ran'): Promise<void> {
  await run(`printf '%s\\n' '[Unit]' 'Description=Probe' ${unitLines.map((line) => `'${line}'`).join(' ')} '[Service]' 'Type=oneshot' 'ExecStart=${execStart}' > /etc/systemd/system/${name}.service`);
  await run('systemctl daemon-reload');
}

beforeEach(() => {
  server = new LinuxServer('linux-server', 'SRV');
});

describe('a condition decides whether the unit starts', () => {
  it('witness: a unit whose condition is true runs', async () => {
    await unit('probe', ['ConditionPathExists=/etc/passwd']);
    expect(await run('systemctl start probe; echo $?')).toBe('0');
    expect(await run('ls /tmp/ran')).toBe('/tmp/ran');
  });

  it('a false condition skips the unit, silently for the caller', async () => {
    await unit('probe', ['ConditionPathExists=/nowhere']);
    expect(await run('systemctl start probe; echo $?')).toBe('0');
    expect(await run('ls /tmp/ran')).toContain('No such file or directory');
    expect(await run('systemctl is-active probe')).toBe('inactive');
    expect(await run('journalctl -u probe -o cat')).toContain('Condition check resulted in Probe being skipped.');
    expect(await run('journalctl -u probe -o cat')).not.toContain('Starting');
  });

  it('status and show tell which condition was not met', async () => {
    await unit('probe', ['ConditionPathExists=/etc/passwd', 'ConditionPathIsDirectory=!/etc']);
    await run('systemctl start probe');
    const status = await run('systemctl status probe | cat');
    expect(status).toMatch(/^ {2}Condition: start condition failed at .*ago$/m);
    expect(status).toContain('             └─ ConditionPathIsDirectory=!/etc was not met');
    expect(status).not.toContain('ConditionPathExists=/etc/passwd was not met');
    expect(await run('systemctl show probe -p ConditionResult -p AssertResult')).toBe('ConditionResult=no\nAssertResult=no');
  });

  it('a false assert fails the job', async () => {
    await unit('probe', ['AssertPathExists=/nowhere']);
    expect(await run('systemctl start probe; echo $?')).toBe('Assertion failed on job for probe.service.\n1');
    const status = await run('systemctl status probe | cat');
    expect(status).toMatch(/^ {5}Assert: start assertion failed at /m);
    expect(status).toContain('             AssertPathExists=/nowhere was not met');
    expect(await run('journalctl -u probe -o cat')).toContain('probe.service: Starting requested but asserts failed.\nAssertion failed for Probe.');
  });

  it('one true trigger is enough, and an empty value forgets the list', async () => {
    await unit('probe', ['ConditionPathExists=|/nowhere', 'ConditionPathExists=|/etc/passwd']);
    await run('systemctl start probe');
    expect(await run('ls /tmp/ran')).toBe('/tmp/ran');
    await run('rm /tmp/ran');
    await unit('probe', ['ConditionPathExists=/nowhere', 'ConditionPathExists=']);
    await run('systemctl start probe');
    expect(await run('ls /tmp/ran')).toBe('/tmp/ran');
  });

  it('a skipped unit satisfies the one that requires it', async () => {
    await unit('first', ['ConditionPathExists=/nowhere']);
    await unit('second', ['Requires=first.service', 'After=first.service']);
    expect(await run('systemctl start second; echo $?')).toBe('0');
    expect(await run('ls /tmp/ran')).toBe('/tmp/ran');
  });

  it('a relative path is reported and ignored', async () => {
    await unit('probe', ['ConditionPathExists=nowhere']);
    await run('systemctl start probe');
    expect(await run('ls /tmp/ran')).toBe('/tmp/ran');
    expect(await run('journalctl -o cat')).toContain('/etc/systemd/system/probe.service:3: ConditionPathExists= path is not absolute, ignoring: nowhere');
  });
});

describe('systemd-analyze condition', () => {
  const verdict = async (expression: string): Promise<string> => run(`systemd-analyze condition '${expression}' 2>&1; echo $?`);

  it('prints each test, the verdict and the status', async () => {
    expect(await verdict('ConditionPathExists=/etc/passwd')).toBe('test.service: ConditionPathExists=/etc/passwd succeeded.\nConditions succeeded.\n0');
    expect(await verdict('AssertPathExists=!/etc/passwd')).toBe('test.service: AssertPathExists=!/etc/passwd failed.\nAsserts failed.\n1');
    expect(await verdict('PathExists=/etc')).toBe('Cannot parse "PathExists=/etc".\n1');
    expect(await run('systemd-analyze condition 2>&1')).toBe('Too few arguments.');
  });

  it('an undecidable test counts as failed and says so', async () => {
    expect(await verdict('ConditionCapability=CAP_NOTHING'))
      .toBe("test.service: Couldn't determine result for ConditionCapability=CAP_NOTHING, assuming failed: Invalid argument\nConditions failed.\n1");
  });

  it.each([
    ['ConditionPathExistsGlob=/etc/pass*', true], ['ConditionPathIsDirectory=/etc', true], ['ConditionPathIsSymbolicLink=/bin', true],
    ['ConditionPathIsMountPoint=/', true], ['ConditionPathIsMountPoint=/etc', false], ['ConditionPathIsReadWrite=/etc', true],
    ['ConditionDirectoryNotEmpty=/etc', true], ['ConditionDirectoryNotEmpty=/etc/passwd', false], ['ConditionFileNotEmpty=/etc/passwd', true],
    ['ConditionFileIsExecutable=/etc/passwd', false], ['ConditionArchitecture=x86-64', true], ['ConditionArchitecture=arm64', false],
    ['ConditionVirtualization=vm', true], ['ConditionVirtualization=container', false], ['ConditionHost=S?V', true],
    ['ConditionKernelVersion=>= 5.4', true], ['ConditionKernelVersion=<4.0', false], ['ConditionKernelCommandLine=root', true],
    ['ConditionUser=root', true], ['ConditionUser=@system', true], ['ConditionGroup=nogroup', false], ['ConditionControlGroupController=memory', true],
    ['ConditionControlGroupController=v1', false], ['ConditionCPUs=>0', true], ['ConditionMemory=1', true], ['ConditionACPower=true', true],
    ['ConditionOSRelease=ID=ubuntu VERSION_ID>=20.04', true], ['ConditionOSRelease=ID=debian', false], ['ConditionSecurity=apparmor', true],
    ['ConditionSecurity=selinux', false], ['ConditionFirstBoot=no', true], ['ConditionEnvironment=HOME', true], ['ConditionCPUFeature=sse2', true],
    ['ConditionFirmware=device-tree', false], ['ConditionCapability=CAP_NET_ADMIN', true],
  ])('%s', async (expression, holds) => {
    expect(await verdict(expression)).toContain(`Conditions ${holds ? 'succeeded' : 'failed'}.`);
  });

  it('versions compare as strverscmp_improved', () => {
    const ordered = ['122.1', '123~rc1-1', '123', '123-a', '123-a.1', '123-1', '123-1.1', '123^post1', '123.a-1', '123.1-1', '123a-1', '124-1'];
    for (const [index, version] of ordered.entries()) {
      expect(compareVersions(version, version)).toBe(0);
      if (index > 0) expect([version, compareVersions(ordered[index - 1], version)]).toEqual([version, -1]);
    }
  });
});

describe('the other listing verbs of systemd-analyze', () => {
  it('unit-paths lists where units are looked for', async () => {
    const paths = (await run('systemd-analyze unit-paths')).split('\n');
    expect(paths[0]).toBe('/etc/systemd/system.control');
    expect(paths).toContain('/lib/systemd/system');
    expect(await run('systemd-analyze unit-paths x 2>&1')).toBe('Too many arguments.');
  });

  it('exit-status names a status and its class', async () => {
    expect(await run('systemd-analyze exit-status 203 USAGE 42')).toBe('NAME  STATUS CLASS\nEXEC     203 systemd\nUSAGE     64 BSD\n-         42 -');
    expect(await run('systemd-analyze exit-status 256 2>&1')).toBe('Invalid exit status "256".');
    expect((await run('systemd-analyze exit-status')).split('\n').slice(0, 4)).toEqual([
      'NAME                    STATUS CLASS', 'SUCCESS                      0 libc', 'FAILURE                      1 libc', 'INVALIDARGUMENT              2 LSB',
    ]);
  });

  it('capability numbers a capability', async () => {
    expect(await run('systemd-analyze capability cap_syslog 0')).toBe('NAME       NUMBER\ncap_chown       0\ncap_syslog     34');
    expect(await run('systemd-analyze capability nothing 2>&1')).toBe('Capability "nothing" not known.');
  });

  it('syscall-filter prints a set', async () => {
    expect(await run('systemd-analyze syscall-filter @swap | cat')).toBe('@swap\n    # Enable/disable swap devices\n    swapoff\n    swapon');
    expect(await run('systemd-analyze syscall-filter @nothing 2>&1')).toBe('Filter set "@nothing" not found.');
    expect(await run('systemd-analyze syscall-filter 2>/dev/null | cat')).toContain('# Ungrouped System Calls (known but not included in any of the groups except @known):');
  });

  it('cat-config shows the file and its drop-ins', async () => {
    await run("mkdir -p /etc/systemd/journald.conf.d; printf '[Journal]\\nStorage=volatile\\n' > /etc/systemd/journald.conf.d/10-probe.conf");
    const shown = await run('systemd-analyze cat-config systemd/journald.conf | cat');
    expect(shown.split('\n')[0]).toBe('# /etc/systemd/journald.conf');
    expect(shown).toMatch(/\n\n# \/etc\/systemd\/journald\.conf\.d\/10-probe\.conf\n\[Journal\]\nStorage=volatile\n\n# /);
    expect(await run('systemd-analyze cat-config systemd/nothing.conf | cat')).toBe('# Main configuration file systemd/nothing.conf not found');
    expect(await run('systemd-analyze cat-config /home/x 2>&1')).toBe('Path /home/x does not start with any known prefix.');
  });

  it('help is the text of analyze.c', async () => {
    const help = await run('systemd-analyze --help | cat');
    expect(help).toContain('  condition CONDITION...   Evaluate conditions and asserts\n');
    expect(help.endsWith('See the systemd-analyze(1) man page for details.')).toBe(true);
  });
});

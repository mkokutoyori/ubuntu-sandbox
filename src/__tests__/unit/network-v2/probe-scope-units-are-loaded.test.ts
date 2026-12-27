/*
 * `.scope` units are units: `systemd-run --scope`, the `session-N.scope` of logind and `init.scope`.
 * Ported from systemd v249: src/core/scope.c, dbus-scope.c (properties), src/login/logind-session.c (session_start_scope), logind-dbus.c
 * (manager_start_scope), src/systemctl/systemctl-show.c (Loaded: without a file, the unit of a PID).
 * Measured before: "Unit job.scope.service could not be found." while the scope ran, "Unit init.scope.service could not be found.",
 * `systemctl list-units --type=scope` empty, `systemctl status PID` looking for a service of that name.
 * Discriminated on the parent commit: 7 of the 8 cases fall. Passes either way: the WITNESS (the processes were already in the control group of the scope).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';

let server: LinuxServer;
const run = async (command: string): Promise<string> => String(await server.executeCommand(command)).replace(/\n$/, '');

beforeEach(() => { server = new LinuxServer('linux-server', 'SRV'); });

it('WITNESS: the command of a scope runs in its control group', async () => {
  expect(await run('systemd-run -q --scope --unit=job cat /proc/self/cgroup')).toBe('0::/system.slice/job.scope');
});

describe('systemd-run --scope', () => {
  it('is a loaded unit while its command runs, with its processes, then is gone', async () => {
    const status = (await run("systemd-run -q --scope --unit=job -p MemoryMax=1G sh -c 'systemctl status job.scope'")).split('\n');
    expect(status.slice(1, 3)).toEqual(['     Loaded: loaded (/run/systemd/transient/job.scope; transient)', '  Transient: yes']);
    expect(status[3]).toMatch(/^ {5}Active: active \(running\) since /);
    expect(status.join('\n')).toMatch(/Memory: .*\(max: 1\.0G .*\n.*\n {5}CGroup: \/system\.slice\/job\.scope\n {13}├─\d+ /);
    expect(await run('systemctl status job.scope 2>&1')).toBe('Unit job.scope could not be found.');
    expect((await run('journalctl -u job.scope -o cat')).split('\n').at(-1)).toBe('job.scope: Deactivated successfully.');
  });

  it('has the properties of the Scope interface and only the dependencies of a scope', async () => {
    expect(await run("systemd-run -q --scope --unit=job sh -c 'systemctl show job.scope -p Slice,ControlGroup,SubState,Transient,Requires,After'"))
      .toBe('Slice=system.slice\nControlGroup=/system.slice/job.scope\nRequires=system.slice\nAfter=system.slice\nSubState=running\nTransient=yes');
  });
});

describe('init.scope', () => {
  it('holds PID 1, has no file, and is what `systemctl status 1` shows', async () => {
    const status = await run('systemctl status 1');
    expect(status.split('\n').slice(0, 3)).toEqual(['● init.scope - System and Service Manager', '     Loaded: loaded', '  Transient: yes']);
    expect(status).toContain('     CGroup: /init.scope\n             └─1 /sbin/init');
    expect(await run('systemctl status 99999 2>&1')).toBe('Failed to get unit for PID 99999: PID 99999 does not belong to any loaded unit.');
  });

  it('cannot be stopped, and outlives a daemon-reload and a reboot', async () => {
    expect(await run('systemctl stop init.scope 2>&1')).toBe('Failed to stop init.scope: Job type stop is not applicable for unit init.scope.');
    await run('systemctl daemon-reload');
    await run('reboot');
    expect(await run('systemctl list-units --type=scope --no-legend')).toMatch(/^ {2}init\.scope\s+loaded active running System and Service Manager$/m);
  });
});

describe('the scope of an ssh session', () => {
  beforeEach(async () => {
    const client = new LinuxPC('linux-pc', 'PC');
    new Cable('c').connect(client.getPort('eth0')!, server.getPort('eth0')!);
    await client.executeCommand('sudo ifconfig eth0 10.0.0.1');
    await run('ifconfig eth0 10.0.0.2');
    await run('useradd -m kim; echo kim:kim | chpasswd');
    await client.executeCommand('ssh kim@10.0.0.2 sleep 60', 'kim\n');
  });

  it('is the unit logind asked for', async () => {
    expect((await run('systemctl cat session-2.scope')).split('\n').slice(2)).toEqual([
      '[Scope]', 'Slice=user-1004.slice', '', '[Unit]', 'Description=Session 2 of User kim', 'Wants=user-runtime-dir@1004.service', 'Wants=user@1004.service',
      'After=systemd-logind.service', 'After=systemd-user-sessions.service', 'After=user-runtime-dir@1004.service', 'After=user@1004.service', 'RequiresMountsFor=/home/kim',
      '', '[Scope]', 'SendSIGHUP=yes', 'TasksMax=infinity',
    ]);
    expect(await run('systemctl status session-2.scope | grep -c sshd:')).not.toBe('0');
    expect(await run('journalctl -u session-2.scope -o cat')).toBe('Started Session 2 of User kim.');
  });

  it('ends with the session', async () => {
    await run('loginctl terminate-session 2');
    expect(await run('systemctl list-units --type=scope --no-legend')).not.toContain('session-2');
    expect((await run('journalctl -u session-2.scope -o cat')).split('\n').at(-1)).toBe('session-2.scope: Deactivated successfully.');
  });

  it('stopped, closes the session', async () => {
    await run('systemctl stop session-2.scope');
    expect(await run('loginctl list-sessions --no-legend')).not.toContain('kim');
    expect((await run('journalctl -u session-2.scope -o cat')).split('\n').slice(-3)).toEqual([
      'Stopping Session 2 of User kim...', 'session-2.scope: Deactivated successfully.', 'Stopped Session 2 of User kim.',
    ]);
    expect(await run('ls /run/systemd/transient')).toBe('session-1.scope');
  });
});

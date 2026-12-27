/*
 * The login at the console of a server is a session of systemd-logind, with its scope and its audit identity, like one of ssh.
 *
 * Measured first: loginctl listed session 1 and named session-1.scope, which systemctl status did not know; login and its shell ran in /system.slice, /proc/self/loginuid was 4294967295 while the
 * audit records of the same shell said auid=0 ses=1, and `loginctl terminate-session 1` ended nothing.
 *
 * Authority: systemd v249 src/login/pam_systemd.c (the leader is the program that opened the PAM session, here login) and logind-session.c session_start_scope(), session_stop_scope(). Linux-PAM
 * pam_loginuid writes /proc/self/loginuid; the kernel gives the next session number to each login of a boot.
 *
 * Discrimination (the probe run on the parent commit): 5 of the 6 cases fall. Passing either way: the WITNESS.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = async (line: string): Promise<string> => (await server.executeCommand(line)).replace(/\n$/, '');

beforeEach(() => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
});

describe('the console of a server', () => {
  it('WITNESS: root is on tty1, session 1', async () => {
    expect(await run('loginctl list-sessions --no-legend')).toMatch(/^\s*1\s+0 root seat0 tty1$/);
  });

  it('login leads the session, whose scope holds login and its shell', async () => {
    const login = await run('pgrep -x login');
    expect(await run('loginctl show-session 1 -P Leader')).toBe(login);
    expect(await run('systemctl is-active session-1.scope')).toBe('active');
    expect(await run('systemctl show -p Tasks -p ControlGroup --value session-1.scope')).toContain('/user.slice/user-0.slice/session-1.scope');
    expect(await run('cat /proc/$$/cgroup')).toBe('0::/user.slice/user-0.slice/session-1.scope');
  });

  it('the shell has the audit identity its records carry', async () => {
    expect(await run('cat /proc/self/loginuid; echo; cat /proc/self/sessionid')).toMatch(/^0\s+1$/);
  });

  it('logind announces it after it has started, then systemd starts the scope', async () => {
    const lines = (await run('journalctl -b -o cat --no-pager')).split('\n');
    const announced = lines.indexOf('New session 1 of user root.');
    expect(announced).toBeGreaterThan(lines.indexOf('Finished Permit User Sessions.'));
    expect(lines.indexOf('Started Session 1 of User root.')).toBeGreaterThan(announced);
  });

  it('ending it logs in again, as session 2', async () => {
    const before = await run('pgrep -x login');
    await run('loginctl terminate-session 1');
    expect(await run('loginctl list-sessions --no-legend')).toMatch(/^\s*2\s+0 root seat0 tty1$/);
    expect(await run('pgrep -x login')).not.toBe(before);
    expect(await run('systemctl is-active session-1.scope')).toBe('inactive');
    expect(await run('cat /proc/self/sessionid')).toBe('2');
  });

  it('a new boot counts from one again', async () => {
    await run('loginctl terminate-session 1');
    await run('reboot');
    expect(await run('loginctl list-sessions --no-legend')).toMatch(/^\s*1\s+0 root seat0 tty1$/);
    expect(await run('systemctl is-active session-1.scope')).toBe('active');
  });
});

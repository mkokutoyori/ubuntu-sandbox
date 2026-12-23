/*
 * Probe — sshd names its processes as OpenSSH does, and an unprivileged login has its own sshd between the monitor and the shell.
 *
 * Measured first: the listener showed `/usr/sbin/sshd -D`; a login of alice gave `sshd: alice [priv]` -> `-bash`, without the
 * `sshd: alice@pts/0` that carries the session; root's login showed a `[priv]` monitor it does not have; `/proc/PID/cmdline` cut
 * the title at every blank.
 *
 * Authority: OpenSSH 8.9p1 — sshd.c (prepare_proctitle, the listener title and its startups, privsep_postauth: no second process
 * for uid 0), monitor.c ("%s [priv]"), session.c (session_proctitle), openbsd-compat/setproctitle.c (the argv area padded with NULs).
 *
 * Discrimination (the probe run on commit 4f406bea5): 4 of the 5 cases fall. The one that passes either way is the WITNESS: the
 * session's processes end with it.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);
const tree = async (): Promise<string[]> => (await run('ps -e -o pid,ppid,user,args')).split('\n').slice(1)
  .map((line) => line.trim().replace(/ +/g, ' ')).filter((line) => /sshd:|-bash/.test(line));

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
  await run('useradd -m -s /bin/bash alice');
});

describe('sshd', () => {
  it('the listener says how many startups it allows', async () => {
    expect(await run('ps -C sshd -o args=')).toBe('sshd: /usr/sbin/sshd -D [listener] 0 of 10-100 startups');
    await run("echo 'MaxStartups 5:30:20' >> /etc/ssh/sshd_config; systemctl restart ssh");
    expect(await run('ps -C sshd -o args=')).toBe('sshd: /usr/sbin/sshd -D [listener] 0 of 5-20 startups');
    expect(await run('systemctl status ssh | cat')).toMatch(/└─\d+ "sshd: \/usr\/sbin\/sshd -D \[listener\] 0 of 5-20 startups"$/m);
  });

  it('alice: monitor, session, shell', async () => {
    server.recordSshLogin('alice', '10.0.0.9', '10.0.0.9', true);
    const rows = await tree();
    const monitor = rows.find((row) => row.endsWith('sshd: alice [priv]'))!.split(' ');
    const session = rows.find((row) => row.includes('sshd: alice@pts/0'))!.split(' ');
    const shell = rows.find((row) => row.startsWith(`${row.split(' ')[0]} ${session[0]} `))!.split(' ');
    expect([monitor[2], session[2], shell[2], shell[3]]).toEqual(['root', 'alice', 'alice', '-bash']);
    expect(session[1]).toBe(monitor[0]);
    expect(await run(`cat -v /proc/${monitor[0]}/cmdline`)).toBe('sshd: alice [priv]^@^@^@');
  });

  it('root has no monitor', async () => {
    server.recordSshLogin('root', '10.0.0.9', '10.0.0.9', true);
    const rows = await tree();
    expect(rows.some((row) => row.includes('[priv]'))).toBe(false);
    expect(rows.filter((row) => row.includes('sshd: root@pts/0'))).toHaveLength(1);
  });

  it('killing the session process ends the login', async () => {
    server.recordSshLogin('alice', '10.0.0.9', '10.0.0.9', true);
    await run("pkill -f 'alice@pts/0'");
    expect((await tree()).filter((row) => row.includes('alice'))).toEqual([]);
  });

  it('WITNESS: the processes of a login end with it', async () => {
    server.recordSshLogin('alice', '10.0.0.9', '10.0.0.9', true);
    server.recordSshLogout('alice', '10.0.0.9');
    expect((await tree()).filter((row) => row.includes('alice'))).toEqual([]);
  });
});

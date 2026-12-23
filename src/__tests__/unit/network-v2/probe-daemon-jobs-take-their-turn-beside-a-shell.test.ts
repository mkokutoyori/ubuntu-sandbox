/*
 * A cron job that waits for the network shares the machine with whoever is typing.
 *
 * Measured before the change: after `sleep 130` the ping of the job had not started, it waited for the end of the command line; and `ssh 127.0.0.1 id`
 * never came back, from a terminal as from a cron job, because the command it opened waited for the turn its own caller was holding.
 *
 * 5 cases, 3 fall before the change (parent: 5d681a8e3). Pass either way: the WITNESS (the neighbour answers and the user is the user) and
 * `the job keeps its root to itself`, a NON-REGRESSION: met while two engines were being merged, where the late job ran under the next command typed and
 * `whoami` answered `root`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';

const PATIENCE_MS = 5000;
let pc: LinuxPC;
let server: LinuxServer;

const orStuck = (answer: Promise<string>): Promise<string> =>
  Promise.race([answer, new Promise<string>((resolve) => { setTimeout(() => resolve('STUCK'), PATIENCE_MS); })]);

beforeEach(async () => {
  pc = new LinuxPC('linux-pc', 'PC', 0, 0);
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  new Cable('c').connect(pc.getPorts()[0], server.getPorts()[0]);
  await pc.executeCommand('sudo ip addr add 192.0.2.1/24 dev eth0');
  await server.executeCommand('ip addr add 192.0.2.2/24 dev eth0');
});

const watchTheServer = (): Promise<string> =>
  pc.executeCommand("echo '* * * * * root ping -c 1 192.0.2.2 > /tmp/watch.txt 2>&1' | sudo tee /etc/cron.d/watch");

const trustItself = (): Promise<string> => server.executeCommand(
  'ssh-keygen -q -N "" -f /root/.ssh/id_rsa; cat /root/.ssh/id_rsa.pub >> /root/.ssh/authorized_keys; ssh -o StrictHostKeyChecking=no 127.0.0.1 true');

describe('daemon jobs beside a shell', () => {
  it('a job due during a sleep has run when the sleep ends', async () => {
    await watchTheServer();
    expect(await pc.executeCommand('sleep 130; cat /tmp/watch.txt')).toContain('1 packets transmitted, 1 received');
  });

  it('the job keeps its root to itself', async () => {
    await watchTheServer();
    await pc.executeCommand('sleep 130');
    expect(await pc.executeCommand('whoami; id -u')).toBe('user\n1000');
  });

  it('a terminal reaches its own machine through ssh', async () => {
    await trustItself();
    const terminal = server.openShellSession({ user: 'root' });
    expect(await orStuck(server.executeCommandInSession('ssh 127.0.0.1 id -un', terminal))).toContain('root');
  });

  it('a cron job reaches its own machine through ssh', async () => {
    await trustItself();
    await server.executeCommand("echo '* * * * * root ssh 127.0.0.1 hostname > /tmp/self.txt 2>&1' > /etc/cron.d/self");
    expect(await orStuck(server.executeCommand('sleep 60; cat /tmp/self.txt'))).toContain('SRV');
  });

  it('WITNESS: the neighbour answers and the user is the user', async () => {
    expect(await pc.executeCommand('ping -c 1 192.0.2.2; whoami')).toMatch(/1 received[^]*\nuser$/);
  });
});

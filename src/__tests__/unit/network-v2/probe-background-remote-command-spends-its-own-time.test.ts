/*
 * Probe: a command line that starts `ssh host sleep 60 &` returns at once; the 60 s of the remote command are the job's own time,
 * not the world's.
 *
 * Measured before the fix: two `ssh alice@10.0.0.2 sleep 60 &` typed one after the other moved the client's monotonic clock by
 * 60 s each, and `jobs` then showed `[1]-  Done`. The work of a network job is carried out while the line waits for it, and the
 * remote `sleep 60`, run by the server's own executor outside any wait scope, spent its time through PathClock.wait, the clock
 * every machine shares; the job then counted its 60 s a second time (`completesAt = logicalNow() + durationMs` afterwards). bash
 * forks the job and prints `[1] pid` at once (bash 5.1 jobs.c, execute_cmd.c: the parent does not wait for an asynchronous
 * command), so `jobs` typed right after shows both sessions Running. While the line waits for the work of its background job,
 * the waits now go to that job's own timeline (PathClock.detach), and the job lasts what it measured.
 *
 * Discrimination (git stash of src/network): 2 of 5 cases fall — the clock after the line, and the two sessions Running. Pass
 * either way: the job Running 59 s later and Done 2 s after that (on the base too the job ended 60 s after its line returned, since
 * it counted the remote 60 s again once the clock had already taken them); the WITNESS (the remote command really ran: the
 * server's auth.log holds the accepted login); and the NON-REGRESSION case (a foreground `ssh host sleep 5` still spends 5 s of the
 * world's time, since the user waits for it).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

let client: LinuxPC;
let server: LinuxPC;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear();
  client = new LinuxPC('linux-pc', 'pc1', 0, 0);
  server = new LinuxPC('linux-pc', 'pc2', 0, 0);
  const sw = new GenericSwitch('switch-generic', 'sw', 4, 0, 0);
  new Cable('c1').connect(client.getPorts()[0], sw.getPorts()[0]);
  new Cable('c2').connect(server.getPorts()[0], sw.getPorts()[1]);
  const mask = new SubnetMask('255.255.255.0');
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), mask);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), mask);
  const users = (server as unknown as { executor: { userMgr: { useradd(u: string, o: object): void; setPassword(u: string, p: string): void } } }).executor.userMgr;
  for (const name of ['alice', 'bob']) {
    users.useradd(name, { m: true, s: '/bin/bash' });
    users.setPassword(name, 'admin');
  }
});

describe('a background ssh whose remote command takes time', () => {
  it('returns at once: the client clock does not take the 60 s of the remote command', async () => {
    const before = client.getMonotonicClockMs();
    expect(await client.executeCommand('ssh alice@10.0.0.2 sleep 60 &', 'admin\n')).toMatch(/^\[1\] \d+$/);
    expect(client.getMonotonicClockMs() - before).toBeLessThan(5_000);
  });

  it('leaves both sessions Running in jobs', async () => {
    await client.executeCommand('ssh alice@10.0.0.2 sleep 60 &', 'admin\n');
    await client.executeCommand('ssh bob@10.0.0.2 sleep 60 &', 'admin\n');
    expect(await client.executeCommand('jobs')).toMatch(
      /^\[1\]- +Running +ssh alice@10\.0\.0\.2 sleep 60 &\n\[2\]\+ +Running +ssh bob@10\.0\.0\.2 sleep 60 &$/,
    );
  });

  it('lasts the time its remote command took: Running 59 s later, Done 2 s after that', async () => {
    await client.executeCommand('ssh alice@10.0.0.2 sleep 60 &', 'admin\n');
    client.advanceTime(59_000);
    expect(await client.executeCommand('jobs')).toMatch(/^\[1\]\+ +Running +ssh alice@10\.0\.0\.2 sleep 60 &$/);
    client.advanceTime(2_000);
    expect(await client.executeCommand('echo after')).toBe('after\n[1]+  Done                    ssh alice@10.0.0.2 sleep 60');
  });

  it('WITNESS: the remote command ran on the server', async () => {
    await client.executeCommand('ssh alice@10.0.0.2 sleep 60 &', 'admin\n');
    expect(await server.executeCommand('sudo cat /var/log/auth.log')).toMatch(/Accepted password for alice from 10\.0\.0\.1 port \d+ ssh2/);
  });

  it('NON-REGRESSION: a foreground ssh still spends the remote time, since the user waits for it', async () => {
    const before = client.getMonotonicClockMs();
    await client.executeCommand('ssh alice@10.0.0.2 sleep 5', 'admin\n');
    expect(client.getMonotonicClockMs() - before).toBeGreaterThanOrEqual(5_000);
  });
});

/**
 * lo is up on a machine that has no cable and no address: its own sshd answers
 * ssh, scp, sftp, ssh-keyscan, ssh-copy-id and telnet on localhost.
 *
 * Four guards of the Linux clients read "no configured address" as
 * "Network is unreachable" before looking at the destination, and ssh-keyscan
 * looked the name up in the topology instead of asking the resolver.
 *
 * Before the change 6 of the 8 cases fall. The two witnesses pass either way:
 * an address off the machine is still unreachable, for ssh and for telnet.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
  await run('ssh-keygen -q -t ed25519 -N "" -f /root/.ssh/id_ed25519; cat /root/.ssh/id_ed25519.pub >> /root/.ssh/authorized_keys');
});

describe('a machine without an address reaches itself', () => {
  it('ssh localhost runs a command and names both ends', async () => {
    expect(await run("ssh localhost 'hostname; echo $SSH_CONNECTION'")).toMatch(/SRV\n127\.0\.0\.1 \d+ 127\.0\.0\.1 22$/);
  });

  it('ssh 127.0.0.1 too', async () => {
    expect(await run('ssh 127.0.0.1 id -un')).toMatch(/root$/);
  });

  it('scp copies to itself', async () => {
    await run('scp -q /etc/hostname localhost:/tmp/copie');
    expect(await run('cat /tmp/copie')).toBe('SRV');
  });

  it('ssh-keyscan prints the keys of localhost', async () => {
    expect(await run('ssh-keyscan -t ed25519 localhost 2>/dev/null')).toMatch(/^localhost ssh-ed25519 AAAA/);
  });

  it('ssh to a closed port is refused, not unreachable', async () => {
    expect(await run('ssh -p 2222 localhost id')).toBe('ssh: connect to host localhost port 2222: Connection refused');
  });

  it('telnet reaches a closed port of lo', async () => {
    expect(await run('telnet localhost')).toContain('Unable to connect to remote host: Connection refused');
  });

  it('WITNESS an address off the machine is unreachable for ssh', async () => {
    expect(await run('ssh 10.0.0.5 id')).toBe('ssh: connect to host 10.0.0.5 port 22: Network is unreachable');
  });

  it('WITNESS and for telnet', async () => {
    expect(await run('telnet 10.0.0.5')).toContain('Network is unreachable');
  });
});

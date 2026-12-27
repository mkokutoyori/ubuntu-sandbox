/*
 * sshpass ends with 6, and says nothing, when ssh asks whether to trust a host it does not know.
 *
 * Measured first: `sshpass -p x ssh host` entered and recorded the key, because the client answered as if StrictHostKeyChecking were accept-new.
 *
 * Authority: sshpass 1.09 (the package of jammy) main.c handleoutput(): "The authenticity of host " seen on its terminal returns RETURN_HOST_KEY_UNKNOWN, the seventh value of
 * program_return_codes; the terminal is closed, so ssh, scp, sftp and rsync die with it without a word. OpenSSH 8.9: ssh_config(5) StrictHostKeyChecking is `ask` by default.
 *
 * Discrimination (the probe run on the parent commit): @@ of the 7 cases fall. Passing either way: the WITNESS, and a host already known.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';

let client: LinuxPC;
let server: LinuxServer;
const run = async (line: string): Promise<string> => (await client.executeCommand(line)).replace(/\n$/, '');
const NO_CHECK = '-o StrictHostKeyChecking=no';

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  client = new LinuxPC('linux-pc', 'CLI', 0, 0);
  new Cable('c').connect(server.getPort('eth0')!, client.getPort('eth0')!);
  server.configureInterface('eth0', new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  client.configureInterface('eth0', new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  await server.executeCommand('useradd -m alice');
  await server.executeCommand("echo 'alice:pw' | chpasswd");
});

describe('sshpass before an unknown host', () => {
  it('WITNESS: with StrictHostKeyChecking=no it enters', async () => {
    expect((await run(`sshpass -p pw ssh ${NO_CHECK} alice@10.0.0.1 whoami`)).split('\n')).toContain('alice');
  });

  it('ssh: status 6, nothing written, no key recorded', async () => {
    expect(await run('sshpass -p pw ssh alice@10.0.0.1 whoami; echo $?')).toBe('6');
    expect(await run('ls ~/.ssh/known_hosts 2>&1')).toContain('No such file');
  });

  it('scp, sftp, rsync and ssh-copy-id end the same way', async () => {
    await run('echo hello > /tmp/f; ssh-keygen -q -t ed25519 -N "" -f ~/.ssh/id_ed25519');
    expect(await run('sshpass -p pw scp /tmp/f alice@10.0.0.1:; echo $?')).toBe('6');
    expect(await run('echo ls > /tmp/batch; sshpass -p pw sftp alice@10.0.0.1 < /tmp/batch; echo $?')).toBe('6');
    expect(await run('sshpass -p pw rsync /tmp/f alice@10.0.0.1:; echo $?')).toBe('6');
    expect(await run('sshpass -p pw ssh-copy-id alice@10.0.0.1; echo $?')).toMatch(/^6$/m);
    expect(await server.executeCommand('ls -A /home/alice')).not.toMatch(/\bf\b|\.ssh/);
  });

  it('the jump host is asked about too', async () => {
    expect(await run('sshpass -p pw ssh -J alice@10.0.0.1 alice@10.0.0.1 whoami; echo $?')).toBe('6');
  });

  it('ssh_config answers in its place', async () => {
    await run('mkdir -p ~/.ssh; printf "Host *\\n  StrictHostKeyChecking accept-new\\n" > ~/.ssh/config');
    expect((await run('sshpass -p pw ssh alice@10.0.0.1 whoami')).split('\n')).toContain('alice');
    await run('printf "Host *\\n  StrictHostKeyChecking ask\\n" > ~/.ssh/config; rm ~/.ssh/known_hosts');
    expect(await run('sshpass -p pw ssh alice@10.0.0.1 whoami; echo $?')).toBe('6');
  });

  it('a host already known is entered without an option', async () => {
    await run(`sshpass -p pw ssh ${NO_CHECK} alice@10.0.0.1 true`);
    expect(await run('sshpass -p pw ssh alice@10.0.0.1 whoami; echo $?')).toBe('alice\n0');
  });

  it('with StrictHostKeyChecking=yes ssh does not ask: it refuses by itself', async () => {
    expect(await run('sshpass -p pw ssh -o StrictHostKeyChecking=yes alice@10.0.0.1 whoami; echo $?')).toMatch(/Host key verification failed\.\n255$/);
  });
});

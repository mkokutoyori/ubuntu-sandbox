/*
 * Probe — `ssh -v` on Windows tells the connection, as it does on Linux.
 *
 * Measured first: `ssh -v alice@srv hostname` typed in cmd printed `SRV` alone, the option being accepted and ignored.
 *
 * Authority: the OpenSSH client prints its version, the configuration files it reads and every step of the exchange on the
 * standard error (ssh.c, sshconnect.c, kex.c). The values are those of the session, not constants.
 *
 * Discrimination (the probe run on commit 7350fef5b): 2 of the 3 cases fall. The one that passes either way is the WITNESS:
 * without `-v` the same command says nothing but its output.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';

let pc: WindowsPC;
let server: LinuxServer;

beforeEach(async () => {
  pc = new WindowsPC('windows-pc', 'PC1', 0, 0);
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  pc.powerOn();
  server.powerOn();
  const mask = new SubnetMask('255.255.255.0');
  new Cable('c').connect(pc.getPorts()[0], server.getPorts()[0]);
  pc.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), mask);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), mask);
  await pc.executeCmdCommand('ssh-keygen -q -t ed25519 -N "" -f C:\\Users\\User\\.ssh\\id_ed25519');
  const key = (await pc.executeCmdCommand('type C:\\Users\\User\\.ssh\\id_ed25519.pub')).trim();
  await server.executeCommand(`useradd -m -s /bin/bash alice; mkdir /home/alice/.ssh; echo '${key}' > /home/alice/.ssh/authorized_keys; chown -R alice /home/alice/.ssh; chmod 700 /home/alice/.ssh`);
});

describe('ssh -v on Windows', () => {
  it('WITNESS: without -v, the output of the command alone', async () => {
    expect((await pc.executeCmdCommand('ssh alice@10.0.0.2 hostname')).trim()).toBe('SRV');
  });

  it('names its version, both identifications, the host key and the method', async () => {
    const said = (await pc.executeCmdCommand('ssh -v alice@10.0.0.2 hostname')).split(/\r?\n/);
    const fingerprint = (await server.executeCommand('ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub')).split(' ')[1];
    expect(said[0]).toBe('OpenSSH_for_Windows_8.6p1, LibreSSL 3.4.3');
    expect(said).toContain('debug1: Connecting to 10.0.0.2 [10.0.0.2] port 22.');
    expect(said).toContain('debug1: Local version string SSH-2.0-OpenSSH_for_Windows_8.6');
    expect(said).toContain(`debug1: Server host key: ssh-ed25519 ${fingerprint}`);
    expect(said).toContain('Authenticated to 10.0.0.2 ([10.0.0.2]:22) using "publickey".');
    expect(said).toContain('SRV');
  });

  it('names the configuration file it read', async () => {
    await pc.executeCmdCommand('echo Host srv> C:\\Users\\User\\.ssh\\config');
    await pc.executeCmdCommand('echo HostName 10.0.0.2>> C:\\Users\\User\\.ssh\\config');
    expect(await pc.executeCmdCommand('ssh -v alice@srv hostname')).toContain('debug1: Reading configuration data C:\\\\Users\\\\User/.ssh/config');
  });
});

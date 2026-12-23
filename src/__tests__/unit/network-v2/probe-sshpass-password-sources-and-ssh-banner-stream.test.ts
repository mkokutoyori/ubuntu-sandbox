/**
 * sshpass 1.09 (main.c, Debian source package) and OpenSSH 8.9 (sshconnect2.c,
 * input_userauth_banner writes the banner to stderr).
 *
 * Measured before the change: `-e`, `-h`, `-V` and `-d` were taken for the
 * wrapped command or ignored, two sources were accepted together, and the
 * pre-authentication banner was written to standard output, so `ssh host cmd > file`
 * stored it in the file.
 *
 * On the previous commit 6 of 8 cases fall. The two that hold either way are the
 * witnesses: `-p` opens the session, and a wrong password is refused with status 5.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';

const SSH = 'ssh -o StrictHostKeyChecking=accept-new alice@10.0.0.2';

describe('sshpass password sources and the ssh banner stream', () => {
  let pc: LinuxPC;
  let server: LinuxServer;

  beforeEach(async () => {
    pc = new LinuxPC('linux-pc', 'PC');
    server = new LinuxServer('linux-server', 'SRV');
    pc.getPort('eth0')!.configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
    server.getPort('eth0')!.configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
    new Cable('c').connect(pc.getPort('eth0')!, server.getPort('eth0')!);
    await server.executeCommand('useradd -m alice');
    await server.executeCommand('echo "alice:Secret1!" | chpasswd');
  });

  it('witness: -p opens the session', async () => {
    expect(await pc.executeCommand(`sshpass -p 'Secret1!' ${SSH} whoami`)).toContain('alice');
  });

  it('witness: a wrong password is refused with status 5', async () => {
    await pc.executeCommand(`sshpass -p nope ${SSH} whoami`);
    expect((await pc.executeCommand('echo $?')).trim()).toBe('5');
  });

  it('-e reads the SSHPASS variable', async () => {
    expect(await pc.executeCommand(`SSHPASS='Secret1!' sshpass -e ${SSH} whoami; export SSHPASS='Secret1!'; sshpass -e ${SSH} id -un`)).toMatch(/alice[\s\S]*alice/);
  });

  it('-e without the variable says so and returns 1', async () => {
    const said = await pc.executeCommand(`sshpass -e ${SSH} whoami; echo status=$?`);
    expect(said).toContain('SSHPASS: -e option given but SSHPASS environment variable not set');
    expect(said).toContain('status=1');
  });

  it('-f reads the first line of the file, and only that line', async () => {
    await pc.executeCommand("printf 'Secret1!\\nother\\n' > /tmp/pass");
    expect(await pc.executeCommand(`sshpass -f /tmp/pass ${SSH} whoami`)).toContain('alice');
  });

  it('two sources are a conflict, status 2', async () => {
    const said = await pc.executeCommand(`sshpass -p a -f b ${SSH} whoami; echo status=$?`);
    expect(said).toContain('Conflicting password source');
    expect(said).toContain('status=2');
  });

  it('-h and -V print the texts of the release', async () => {
    expect(await pc.executeCommand('sshpass -h')).toContain('Usage: sshpass [-f|-d|-p|-e] [-hV] command parameters');
    expect(await pc.executeCommand('sshpass -V')).toContain('sshpass 1.09');
  });

  it('the banner goes to stderr, never into the redirected output', async () => {
    await server.executeCommand("echo 'RESTRICTED ACCESS' > /etc/issue.net");
    await server.executeCommand("echo 'Banner /etc/issue.net' >> /etc/ssh/sshd_config");
    await server.executeCommand('systemctl restart ssh');
    const shown = await pc.executeCommand(`sshpass -p 'Secret1!' ${SSH} whoami > /tmp/out 2> /tmp/err; cat /tmp/out; echo ---; cat /tmp/err`);
    const [out, err] = shown.split('---');
    expect(out.trim()).toBe('alice');
    expect(err).toContain('RESTRICTED ACCESS');
  });
});

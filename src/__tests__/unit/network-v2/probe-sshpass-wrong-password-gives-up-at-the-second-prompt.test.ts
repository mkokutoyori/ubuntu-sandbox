/*
 * `sshpass -p WRONG ssh host cmd` ends the way sshpass 1.09 ends it: at ssh's second password prompt.
 *
 * Authorities:
 * - sshpass 1.09 (the package Ubuntu 22.04 ships) main.c `handleoutput()`: the first "assword" prompt seen on the pty gets
 *   the password; when the prompt comes back ("If the "password" prompt is repeated, we have the wrong password") it
 *   returns RETURN_INCORRECT_PASSWORD, the sixth value of its return enum, i.e. 5, and closes the pty.
 * - OpenSSH V_8_9_P1 sshconnect2.c `userauth_passwd()`: before every prompt but the first it writes
 *   error("Permission denied, please try again.") on stderr, which sshpass does not capture (the child keeps sshpass's
 *   stdout and stderr; only its controlling tty is the pty). The prompt itself goes to the tty and is not seen.
 *   With NumberOfPasswordPrompts=1 there is no second prompt: ssh gives up itself, prints its
 *   "Permission denied (publickey,password)." and sshpass returns ssh's own status, 255.
 *
 * Measured before the fix: `sshpass -p mauvais ssh alice@srv-web hostname; echo $?` printed
 * "alice@srv-web: Permission denied (publickey,password)." and 255, the end of an ssh that ran out of prompts by itself.
 *
 * 5 cases, 2 fall before the fix (the output and the status of a wrong password). Pass either way: the WITNESS (the right
 * password runs the command and returns 0), NumberOfPasswordPrompts=1 (ssh never prompts twice, so sshpass hands back 255
 * and ssh's own denial), and the server side (sshd logs one "Failed password" and the client closing in preauth, whoever
 * closes the tty).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress, IPAddress, SubnetMask } from '@/network/core/types';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  Logger.reset();
});

const NO_CHECK = '-o StrictHostKeyChecking=no';
const SECRET = 'secret123';

async function lab(): Promise<{ pc: LinuxPC; server: LinuxServer }> {
  const pc = new LinuxPC('linux-pc', 'PC1', 0, 0);
  const server = new LinuxServer('linux-server', 'SRV1');
  pc.powerOn(); server.powerOn();
  new Cable('c1').connect(pc.getPorts()[0], server.getPorts()[0]);
  const mask = new SubnetMask('255.255.255.0');
  pc.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), mask);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), mask);
  await server.executeCommand('sudo systemctl start ssh');
  await server.executeCommand('sudo useradd -m alice');
  await server.executeCommand(`echo "alice:${SECRET}" | sudo chpasswd`);
  return { pc, server };
}

describe('sshpass with a password', () => {
  it('WITNESS: the right password runs the command and hands back its status', async () => {
    const { pc } = await lab();
    expect(await pc.executeCommand(`sshpass -p ${SECRET} ssh -o StrictHostKeyChecking=no ${NO_CHECK} alice@10.0.0.2 whoami; echo "rc=$?"`))
      .toMatch(/^alice\nrc=0$/m);
  });

  it('a wrong password shows only the retry notice ssh writes before its second prompt', async () => {
    const { pc } = await lab();
    const out = await pc.executeCommand(`sshpass -p WRONG ssh -o StrictHostKeyChecking=no ${NO_CHECK} alice@10.0.0.2 whoami 2>&1; echo "rc=$?"`);
    expect(out).toContain('Permission denied, please try again.\n');
    expect(out).not.toContain('Permission denied (publickey,password).');
  });

  it('a wrong password exits with RETURN_INCORRECT_PASSWORD, 5', async () => {
    const { pc } = await lab();
    expect(await pc.executeCommand(`sshpass -p WRONG ssh -o StrictHostKeyChecking=no ${NO_CHECK} alice@10.0.0.2 whoami; echo "rc=$?"`))
      .toMatch(/^rc=5$/m);
  });

  it('with NumberOfPasswordPrompts=1 ssh gives up itself and sshpass returns its 255', async () => {
    const { pc } = await lab();
    const out = await pc.executeCommand(
      `sshpass -p WRONG ssh -o StrictHostKeyChecking=no ${NO_CHECK} -o NumberOfPasswordPrompts=1 alice@10.0.0.2 whoami 2>&1; echo "rc=$?"`);
    expect(out).toContain('alice@10.0.0.2: Permission denied (publickey,password).');
    expect(out).toMatch(/^rc=255$/m);
  });

  it('the server logs one failed password and the client closing during authentication', async () => {
    const { pc, server } = await lab();
    await pc.executeCommand(`sshpass -p WRONG ssh -o StrictHostKeyChecking=no ${NO_CHECK} alice@10.0.0.2 whoami`);
    const auth = await server.executeCommand('sudo grep sshd /var/log/auth.log');
    expect(auth.match(/Failed password for alice from 10\.0\.0\.1 port \d+ ssh2/g)).toHaveLength(1);
    expect(auth).toMatch(/Connection closed by authenticating user alice 10\.0\.0\.1 port \d+ \[preauth\]/);
  });
});

/*
 * Probe — `Match LocalAddress` and `Match LocalPort` compare with the end of the connection that belongs to the server, and
 * `sshd -T -C user=…` applies the `Match Group` blocks of that user.
 *
 * Measured first (a server on two networks): `Match LocalAddress 10.2.0.1` was compared with the address of the CLIENT, so a
 * password refused on the public side was accepted there; `Match LocalPort 2222` never applied on Linux; `sshd -T` compared
 * `laddr=` with nothing and knew no group.
 *
 * Authority: sshd_config(5), Match — "LocalAddress" and "LocalPort" are "the local address/port on which the connection was
 * received"; OpenSSH 8.9p1 servconf.c, match_cfg_line and match_cfg_line_group.
 *
 * Discrimination (the probe run on the merge 695d72306): 4 of the 5 cases fall. The one that passes either way is the WITNESS:
 * the same login on the private side, where the password is allowed.
 */
import { describe, it, expect } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';

const MASK = new SubnetMask('255.255.255.0');

async function lab(match: string) {
  const inside = new LinuxPC('linux-pc', 'DEDANS', 0, 0);
  const outside = new LinuxPC('linux-pc', 'DEHORS', 0, 0);
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  for (const device of [inside, outside, server]) device.powerOn();
  new Cable('a').connect(inside.getPorts()[0], server.getPorts()[0]);
  new Cable('b').connect(outside.getPorts()[0], server.getPorts()[1]);
  inside.getPorts()[0].configureIP(new IPAddress('10.1.0.2'), MASK);
  outside.getPorts()[0].configureIP(new IPAddress('10.2.0.2'), MASK);
  server.getPorts()[0].configureIP(new IPAddress('10.1.0.1'), MASK);
  server.getPorts()[1].configureIP(new IPAddress('10.2.0.1'), MASK);
  await server.executeCommand("useradd -m -s /bin/bash alice; echo 'alice:secret' | chpasswd");
  await server.executeCommand(`printf '${match}' > /etc/ssh/sshd_config.d/50-match.conf; systemctl restart ssh`);
  const login = (from: LinuxPC, options: string) =>
    from.executeCommand(`sshpass -p secret ssh -o StrictHostKeyChecking=accept-new ${options} whoami 2>&1`);
  return { inside, outside, server, login };
}

describe('sshd Match blocks know the server side of the connection', () => {
  it('WITNESS: the private side still takes the password', async () => {
    const { inside, login } = await lab('Match LocalAddress 10.2.0.1\\n    PasswordAuthentication no\\n');
    expect(await login(inside, 'alice@10.1.0.1')).toMatch(/^alice$/m);
  });

  it('LocalAddress refuses the password on the public side', async () => {
    const { outside, login } = await lab('Match LocalAddress 10.2.0.1\\n    PasswordAuthentication no\\n');
    expect(await login(outside, 'alice@10.2.0.1')).toMatch(/Permission denied \(publickey\)/);
  });

  it('LocalPort applies to the port the client reached', async () => {
    const { inside, login } = await lab('Port 22\\nPort 2222\\nMatch LocalPort 2222\\n    PasswordAuthentication no\\n');
    expect(await login(inside, 'alice@10.1.0.1')).toMatch(/^alice$/m);
    expect(await login(inside, '-p 2222 alice@10.1.0.1')).toMatch(/Permission denied \(publickey\)/);
  });

  it('sshd -T answers for laddr= and lport=', async () => {
    const { server } = await lab('Match LocalAddress 10.2.0.0/24 LocalPort 22\\n    PasswordAuthentication no\\n');
    const answer = (spec: string) => server.executeCommand(`sshd -T -C ${spec} | grep ^passwordauthentication`);
    expect(await answer('user=alice,host=x,addr=10.9.9.9,laddr=10.2.0.1,lport=22')).toBe('passwordauthentication no');
    expect(await answer('user=alice,host=x,addr=10.2.0.2,laddr=10.1.0.1,lport=22')).toBe('passwordauthentication yes');
  });

  it('sshd -T applies the blocks of the groups of the user', async () => {
    const { server } = await lab('Match Group depots\\n    PasswordAuthentication no\\n');
    await server.executeCommand('groupadd depots; usermod -aG depots alice');
    expect(await server.executeCommand('sshd -T -C user=alice,host=x,addr=10.1.0.2 | grep ^passwordauthentication')).toBe('passwordauthentication no');
  });
});

/**
 * Probe — curl -4/--ipv4 and -6/--ipv6 (curl manual: "resolve host names to
 * IPv4/IPv6 addresses only"). The flags used to answer `option -6: is
 * unknown`. The resolution helper is now shared by the Linux and the Windows
 * curl hosts (it was written twice); only the Linux host is exercised here. Discriminated with
 * `git stash push -q -- src/network`: 4 of 5 cases fall on the base. Pass
 * either way: the unrestricted witness (a name with an IPv4 address answers
 * without any flag).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask } from '@/network/core/types';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

async function lab() {
  const client = new LinuxPC('linux-pc', 'CLIENT');
  const server = new LinuxServer('linux-server', 'WEB');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  new Cable('c1').connect(client.getPorts()[0], sw.getPorts()[0]);
  new Cable('c2').connect(server.getPorts()[0], sw.getPorts()[1]);
  const mask = new SubnetMask('255.255.255.0');
  client.getPorts()[0].configureIP(new IPAddress('10.8.0.10'), mask);
  server.getPorts()[0].configureIP(new IPAddress('10.8.0.50'), mask);
  await server.executeCommand('systemctl start nginx');
  await client.executeCommand('echo "10.8.0.50 web4" | sudo tee -a /etc/hosts');
  await client.executeCommand('echo "2001:db8:8::50 web6" | sudo tee -a /etc/hosts');
  return { client };
}

describe('curl -4 / -6', () => {
  it('witness: a name with an IPv4 address answers without any flag', async () => {
    const { client } = await lab();
    expect(await client.executeCommand('curl -s http://web4/')).toMatch(/nginx/i);
  });

  it('-4 resolves the IPv4 address', async () => {
    const { client } = await lab();
    expect(await client.executeCommand('curl -4 -s http://web4/')).toMatch(/nginx/i);
  });

  it('-6 refuses a name that only has an IPv4 address', async () => {
    const { client } = await lab();
    expect(await client.executeCommand('curl -6 -s -S http://web4/')).toContain('curl: (6) Could not resolve host: web4');
  });

  it('-4 refuses a name that only has an IPv6 address', async () => {
    const { client } = await lab();
    expect(await client.executeCommand('curl -4 -s -S http://web6/')).toContain('curl: (6) Could not resolve host: web6');
  });

  it('the long spellings are accepted too', async () => {
    const { client } = await lab();
    expect(await client.executeCommand('curl --ipv4 -s http://web4/')).toMatch(/nginx/i);
  });
});

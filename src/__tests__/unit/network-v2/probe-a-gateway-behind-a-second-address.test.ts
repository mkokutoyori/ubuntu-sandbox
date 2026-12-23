/*
 * Probe — a gateway reachable through the second address of an interface is a gateway.
 *
 * Measured first: with 192.0.2.9/24 then 10.7.7.7/24 on eth0, `ip route add 10.5.0.0/24 via 10.7.7.1` answered
 * "RTNETLINK answers: Network is unreachable": only the first address of each port was compared with the gateway. The
 * kernel looks the next hop up in the routing table (net/ipv4/fib_semantics.c, fib_check_nh), where the second subnet is.
 *
 * Discrimination (the probe run on commit 8b8d3a141): 1 of the 2 cases falls; the other is the WITNESS (first address).
 */
import { describe, it, expect } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';

async function routeVia(gateway: string): Promise<string> {
  const machine = new LinuxPC('linux-pc', 'PC1', 0, 0);
  machine.powerOn();
  await machine.executeCommand('sudo ip addr add 192.0.2.9/24 dev eth0; sudo ip addr add 10.7.7.7/24 dev eth0');
  const told = await machine.executeCommand(`sudo ip route add 10.5.0.0/24 via ${gateway}`);
  return told + (await machine.executeCommand('ip route show 10.5.0.0/24')).trim();
}

describe('ip route add', () => {
  it('WITNESS: a gateway of the first subnet', async () => {
    expect(await routeVia('192.0.2.1')).toMatch(/^10\.5\.0\.0\/24 via 192\.0\.2\.1 dev eth0/);
  });

  it('a gateway of the second subnet', async () => {
    expect(await routeVia('10.7.7.1')).toMatch(/^10\.5\.0\.0\/24 via 10\.7\.7\.1 dev eth0/);
  });
});

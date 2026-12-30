/*
 * A dynamic crypto map of an IOS hub whose spoke is not its next hop: a provider router stands between them.
 * Before the fix the hub took its next hop for the peer: the answer never entered the tunnel and the second case fell.
 * The first case (the provider alone carries the clear text between the outside addresses) passes either way: it proves the lab.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { IP_PROTO_ESP, type IPv4Packet } from '@/network/core/types';
import type { Equipment } from '@/network/equipment/Equipment';
import { Cable } from '@/network/hardware/Cable';
import { framesSentOn } from '../../support/wireWatch';
import { hostBehind, reaches, resetLab } from '../../support/asaTunnelLab';

beforeEach(resetLab);

const INSIDE = 'GigabitEthernet0/0';
const OUTSIDE = 'GigabitEthernet0/1';

async function router(name: string, addresses: Readonly<Record<string, string>>, ...lines: string[]): Promise<CiscoRouter> {
  const made = new CiscoRouter(name);
  for (const line of ['enable', 'configure terminal', ...Object.entries(addresses).flatMap(([port, address]) => [`interface ${port}`, `ip address ${address} 255.255.255.0`, 'no shutdown', 'exit']), ...lines, 'end']) await made.executeCommand(line);
  return made;
}

const crypto = (local: string, remote: string, peer: string): string[] => ['crypto isakmp policy 10', 'encryption aes 256', 'authentication pre-share', 'group 14', 'exit', `crypto isakmp key Secret123 address ${peer}`,
  'crypto ipsec transform-set TS esp-aes 256 esp-sha-hmac', 'mode tunnel', 'exit', 'ip access-list extended VPN', `permit ip ${local} 0.0.0.255 ${remote} 0.0.0.255`, 'exit'];

async function lab() {
  const provider = await router('ISP', { [INSIDE]: '203.0.113.254', [OUTSIDE]: '198.51.100.254' });
  const hub = await router('HUB', { [INSIDE]: '10.2.2.1', [OUTSIDE]: '203.0.113.2' }, 'ip route 0.0.0.0 0.0.0.0 203.0.113.254', ...crypto('10.2.2.0', '10.1.1.0', '0.0.0.0'),
    'crypto dynamic-map DYN 5', 'set transform-set TS', 'exit', 'crypto map CMAP 100 ipsec-isakmp dynamic DYN', `interface ${OUTSIDE}`, 'crypto map CMAP');
  const spoke = await router('SPOKE', { [INSIDE]: '10.1.1.1', [OUTSIDE]: '198.51.100.1' }, 'ip route 0.0.0.0 0.0.0.0 198.51.100.254', ...crypto('10.1.1.0', '10.2.2.0', '203.0.113.2'),
    'crypto map CMAP 10 ipsec-isakmp', 'set peer 203.0.113.2', 'set transform-set TS', 'match address VPN', 'exit', `interface ${OUTSIDE}`, 'crypto map CMAP');
  new Cable('w1').connect(hub.getPort(OUTSIDE)!, provider.getPort(INSIDE)!);
  new Cable('w2').connect(spoke.getPort(OUTSIDE)!, provider.getPort(OUTSIDE)!);
  return { hub, spoke, near: await hostBehind('NEAR', hub.getPort(INSIDE)!, '10.2.2'), far: await hostBehind('FAR', spoke.getPort(INSIDE)!, '10.1.1') };
}

describe('a dynamic crypto map behind a provider', () => {
  it('witness: the outside addresses reach each other', async () => {
    const { spoke } = await lab();
    expect(await spoke.executeCommand('ping 203.0.113.2')).toMatch(/Success rate is (100|80) percent/);
  });

  it('answers through the tunnel of the spoke, not through its next hop', async () => {
    const { hub, near, far } = await lab();
    const frames = framesSentOn(hub as unknown as Equipment, OUTSIDE);
    expect(await reaches(far, '10.2.2.10')).toBe(true);
    expect(await reaches(near, '10.1.1.10')).toBe(true);
    const packets = frames.map(({ payload }) => payload as IPv4Packet).filter(({ type }) => type === 'ipv4');
    expect(packets.some(({ protocol }) => protocol === IP_PROTO_ESP)).toBe(true);
    expect(packets.some(({ sourceIP }) => sourceIP.toString() === '10.2.2.10')).toBe(false);
  });
});

/*
 * AnyConnect and portal sessions survive the failover of an ASA pair.
 *
 * Authorities. ASA command reference (failover link, show vpn-sessiondb: after a failover the sessions wait to resume); openconnect v8.20 mainloop.c and ssl.c
 * (the client reconnects with the same cookie, and refuses another certificate), which is why the lab uses `ssl trust-point`.
 *
 * Before the change the standby unit knew no session: the client was told `Cookie is no longer valid`. The five cases fall, the
 * witness too: its policy names `ssl-clientless`, which the parser refused.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import type { Equipment } from '@/network/equipment/Equipment';
import { connect, gatewayForm, passing, POLICY, reaches, sh, SPLIT, startClock, waited } from '../../../support/anyConnectLab';
import type { AsaSite } from '../../../support/asaTunnelLab';

beforeEach(startClock);

const [INSIDE, OUTSIDE, LINK] = ['GigabitEthernet0/0', 'GigabitEthernet0/1', 'GigabitEthernet0/2'];
const DATA = [
  `interface ${INSIDE}`, 'nameif inside', 'ip address 10.1.1.1 255.255.255.0 standby 10.1.1.3', 'no shutdown',
  `interface ${OUTSIDE}`, 'nameif outside', 'ip address 203.0.113.1 255.255.255.0 standby 203.0.113.3', 'no shutdown', 'exit',
];
const link = (unit: string): string[] => [`failover lan unit ${unit}`, `failover lan interface FOLINK ${LINK}`, `failover link FOLINK ${LINK}`, 'failover interface ip FOLINK 10.99.0.1 255.255.255.252 standby 10.99.0.2', 'failover'];

const type = async (unit: AsaFirewall, ...lines: string[]): Promise<string> => {
  let last = '';
  for (const line of lines) {
    last = await waited(unit.executeCommand(line));
    if (lines.length > 1 && /^ERROR|% (Invalid|Incomplete)/m.test(last)) throw new Error(`${line} -> ${last}`);
  }
  return last;
};

async function pair() {
  const one = new AsaFirewall('firewall-cisco', 'HQ-1', 0, 0);
  const two = new AsaFirewall('firewall-cisco', 'HQ-2', 0, 0);
  const lan = new GenericSwitch('switch-generic', 'LAN', 8, 0, 0);
  const wan = new GenericSwitch('switch-generic', 'WAN', 8, 0, 0);
  const host = new LinuxPC('linux-pc', 'PC', 0, 0);
  const pc = new LinuxPC('linux-pc', 'ROAD', 0, 0);
  const wire = (a: Equipment, pa: string, b: Equipment, pb: string): void => { new Cable(`${a.getName()}:${pa}`).connect(a.getPort(pa)!, b.getPort(pb)!); };
  wire(one, LINK, two, LINK);
  wire(one, INSIDE, lan, 'eth0'); wire(two, INSIDE, lan, 'eth1'); wire(host, 'eth0', lan, 'eth2');
  wire(one, OUTSIDE, wan, 'eth0'); wire(two, OUTSIDE, wan, 'eth1'); wire(pc, 'eth0', wan, 'eth2');
  for (const line of ['ip link set eth0 up', 'ip addr add 10.1.1.10/24 dev eth0', 'ip route add default via 10.1.1.1']) await sh(host, `sudo ${line}`);
  for (const line of ['ip link set eth0 up', 'ip addr add 203.0.113.2/24 dev eth0', 'ip route add default via 203.0.113.1', 'apt-get install -y openconnect']) await sh(pc, `sudo ${line}`);
  for (const unit of [one, two]) await type(unit, 'enable', 'configure terminal');
  await type(one, ...DATA, 'crypto ca trustpoint SELF', 'enrollment self', 'subject-name CN=vpn.corp.example', 'exit', 'crypto ca enroll SELF noconfirm',
    ...gatewayForm([...POLICY, ...SPLIT]), 'group-policy RA attributes', 'vpn-tunnel-protocol ssl-client ssl-clientless', 'exit', 'ssl trust-point SELF outside', ...link('primary'));
  await passing(20);
  await type(two, ...link('secondary'));
  await passing(15);
  return { one, two, host, pc };
}

const network = ({ pc }: Awaited<ReturnType<typeof pair>>) => ({ pc } as unknown as { site: AsaSite; pc: LinuxPC; wan: Cable });

describe('sessions across a failover', () => {
  it('witness: the pair serves a client, and the standby unit is ready', async () => {
    const units = await pair();
    expect(await type(units.one, 'show failover')).toMatch(/Other host: Secondary - Standby Ready/);
    expect(await connect(network(units))).toContain('Configured as 10.9.9.10');
    expect(await reaches(units.pc, '10.1.1.10')).toBe(true);
  });

  it('copies the sessions to the standby unit, and their end', async () => {
    const units = await pair();
    await connect(network(units));
    await passing(20);
    expect(await type(units.two, 'show vpn-sessiondb anyconnect')).toMatch(/Username {5}: alice +Index {8}: 1\nAssigned IP {2}: 10\.9\.9\.10/);
    await sh(units.pc, 'sudo pkill openconnect');
    await passing(20);
    expect(await type(units.two, 'show vpn-sessiondb anyconnect')).toBe('');
  });

  it.each([['ordered', 'no failover active'], ['forced by a power cut', '']])('lets the client resume with its address after a failover %s', async (_, order) => {
    const units = await pair();
    await connect(network(units));
    await passing(20);
    if (order === '') units.one.powerOff(); else await type(units.one, order);
    await passing(150);
    expect(await type(units.two, 'show failover')).toMatch(/This host: Secondary - Active/);
    expect(await sh(units.pc, 'ip -4 addr show tun0')).toContain('inet 10.9.9.10');
    expect(await reaches(units.pc, '10.1.1.10')).toBe(true);
    expect(await type(units.two, 'show vpn-sessiondb anyconnect')).toMatch(/Protocol {5}: AnyConnect-Parent SSL-Tunnel/);
    expect(await type(units.two, 'show route')).toMatch(/V +10\.9\.9\.10 255\.255\.255\.255/);
  });

  it('keeps a browser logged in', async () => {
    const units = await pair();
    await sh(units.pc, "curl -ski -c jar -d 'username=alice&password=Secret123&group_list=Staff' https://203.0.113.1/+webvpn+/index.html");
    await passing(20);
    await type(units.one, 'no failover active');
    await passing(20);
    expect(await sh(units.pc, 'curl -sk -b jar https://203.0.113.1/+CSCOE+/portal.html')).toContain('Welcome alice');
  });
});

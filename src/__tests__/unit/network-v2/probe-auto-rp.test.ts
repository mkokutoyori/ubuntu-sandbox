/*
 * Auto-RP on IOS: candidate rendezvous points announce themselves to 224.0.1.39, mapping agents answer to 224.0.1.40, on real datagrams (UDP 496).
 * Authority: Cisco "Configuring Basic IP Multicast" (IOS XE 16, PIM configuration guide) and the Catalyst 9600 17.15 command reference
 * (ip pim send-rp-announce, show ip pim autorp, show ip pim rp mapping); the message format is the one print-cisco-autorp.c reads (tcpdump 4.99.4).
 * On the previous sources the file does not load (no codec); without its first case, the 3 others fall.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { Cable } from '@/network/hardware/Cable';
import type { UDPPacket } from '@/network/core/types';
import { decodeAutoRp, encodeAutoRp } from '@/network/pim/autorp/AutoRpMessage';
import { autorpText } from '@/network/devices/linux/network/tcpdump/TcpdumpAutorp';
import { E0, E1, packetsSentOn, seconds, startMulticastLab, type } from '../../support/multicastLab';

beforeEach(startMulticastLab);

const LISTENER = 'ip pim autorp listener';

async function chain(...settings: readonly (readonly string[])[]): Promise<CiscoRouter[]> {
  const routers: CiscoRouter[] = [];
  for (const [at, lines] of settings.entries()) {
    const n = at + 1;
    const made = new CiscoRouter(`R${n}`);
    const port = (name: string, address: string): string[] => [`interface ${name}`, `ip address ${address}`, 'ip pim sparse-mode', 'no shutdown', 'exit'];
    if (at > 0) new Cable(`c${at}`).connect(routers[at - 1].getPort(E1)!, made.getPort(E0)!);
    await type(made, 'enable', 'configure terminal', 'ip multicast-routing', ...port('Loopback0', `${n}.${n}.${n}.${n} 255.255.255.255`), ...port(E0, `10.0.${at}.2 255.255.255.0`), ...port(E1, `10.0.${n}.1 255.255.255.0`),
      ...settings.flatMap((_, to) => (to === at ? [] : [`ip route ${to + 1}.${to + 1}.${to + 1}.${to + 1} 255.255.255.255 ${to < at ? `10.0.${at}.1` : `10.0.${n}.2`}`])), ...lines, 'end');
    routers.push(made);
  }
  await seconds(40);
  return routers;
}

const known = async (router: CiscoRouter): Promise<string[]> => [...(await type(router, 'show ip pim rp mapping')).matchAll(/^Group\(s\) (\S+)\n {2}RP (\S+)/gm)].map(([, range, rp]) => `${range} ${rp}`);

describe('Auto-RP', () => {
  it('writes and reads the message that tcpdump reads', () => {
    const bytes = encodeAutoRp({ kind: 'announce', holdtimeSec: 180, candidates: [{ address: '1.1.1.1', ranges: [{ address: '239.1.0.0', maskBits: 16 }, { address: '239.1.2.0', maskBits: 24, denied: true }] }] });
    expect(autorpText([...bytes], bytes.length, (address) => address)).toBe(' auto-rp candidate-advert Hold 3m RP 1.1.1.1 PIMv1+2 239.1.0.0/16,!239.1.2.0/24');
    expect(decodeAutoRp(bytes)?.candidates[0].ranges[1]).toEqual({ address: '239.1.2.0', maskBits: 24, denied: true });
    expect(decodeAutoRp(bytes.slice(0, -1))).toBeNull();
  });

  it('elects the highest candidate and teaches it to the routers beyond the mapping agent', async () => {
    const [low, agent, high] = await chain(['ip pim send-rp-announce Loopback0 scope 16', LISTENER], [LISTENER, 'ip pim send-rp-discovery Loopback0 scope 16'], ['ip pim send-rp-announce Loopback0 scope 16', LISTENER]);
    const sent = packetsSentOn(low, E1);
    await seconds(90);
    for (const router of [low, high]) expect(await known(router)).toEqual(['224.0.0.0/4 3.3.3.3']);
    expect(await type(low, 'show ip pim rp mapping')).toMatch(/^PIM Group-to-RP Mappings\nThis system is an RP \(Auto-RP\)\n\nGroup\(s\) 224\.0\.0\.0\/4\n {2}RP 3\.3\.3\.3 \(\?\), v2v1\n {4}Info source: 2\.2\.2\.2 \(\?\), elected via Auto-RP\n {9}Uptime: 00:0\d:\d\d, expires: 00:02:\d\d$/);
    expect(await type(agent, 'show ip pim rp mapping')).toMatch(/This system is an RP-mapping agent\n\nGroup\(s\) 224\.0\.0\.0\/4\n {2}RP 3\.3\.3\.3 \(\?\), v2v1\n {4}Info source: 3\.3\.3\.3 \(\?\), elected via Auto-RP\n[^\n]+\n {2}RP 1\.1\.1\.1 \(\?\), v2v1\n {4}Info source: 1\.1\.1\.1 \(\?\), via Auto-RP\n/);
    const [announcement] = sent().filter(({ destinationIP }) => destinationIP.toString() === '224.0.1.39');
    expect([announcement.sourceIP.toString(), announcement.ttl, (announcement.payload as UDPPacket).destinationPort]).toEqual(['1.1.1.1', 16, 496]);
    await type(high, 'configure terminal', 'no ip pim send-rp-announce Loopback0', 'end');
    await seconds(400);
    expect(await known(low)).toEqual(['224.0.0.0/4 1.1.1.1']);
  });

  it('does not cross a sparse interface without the listener, and stops with no ip pim autorp', async () => {
    const [, middle, far] = await chain(['ip pim send-rp-announce Loopback0 scope 16'], [], ['ip pim send-rp-discovery Loopback0 scope 16']);
    await seconds(130);
    expect(await known(far)).toEqual([]);
    await type(middle, 'configure terminal', LISTENER, 'end');
    await seconds(130);
    expect(await known(far)).toEqual(['224.0.0.0/4 1.1.1.1']);
    expect(await type(middle, 'show ip pim autorp')).toMatch(/^AutoRP Information:\n {2}AutoRP is enabled\.\n {2}RP Discovery packet MTU is 0\.\n {2}224\.0\.1\.40 is joined on Loopback0\.\n {2}AutoRP groups over sparse mode interface is enabled\n\nPIM AutoRP Statistics: Sent\/Received\n {2}RP Announce: 0\/0, RP Discovery: 0\/[1-9]\d*$/);
    await type(middle, 'configure terminal', 'no ip pim autorp', 'end');
    expect(await type(middle, 'show ip pim autorp')).toBe('AutoRP Information:\n  AutoRP is disabled.');
    expect(await type(middle, 'show running-config')).toContain('\nno ip pim autorp\nip pim autorp listener\n');
  });

  it('gives the groups of its list, the denied ones excepted, and does not outlive its scope', async () => {
    const [, , far] = await chain(['access-list 7 deny 239.1.2.0 0.0.0.255', 'access-list 7 permit 239.1.0.0 0.0.255.255', 'ip pim send-rp-announce Loopback0 scope 16 group-list 7 interval 20', LISTENER], [LISTENER], [LISTENER, 'ip pim send-rp-discovery Loopback0 scope 16']);
    await seconds(70);
    const rendezvousPoint = (group: string): string | null => far.getPimAgent().resolveRpForGroup(group);
    expect([rendezvousPoint('239.1.1.1'), rendezvousPoint('239.1.2.1'), rendezvousPoint('239.2.1.1')]).toEqual(['1.1.1.1', null, null]);
    expect(await type(far, 'show ip pim rp mapping')).toContain('Group(s) (-)239.1.2.0/24');
    startMulticastLab();
    const [, , beyond] = await chain(['ip pim send-rp-announce Loopback0 scope 1', LISTENER], [LISTENER], [LISTENER, 'ip pim send-rp-discovery Loopback0 scope 16']);
    await seconds(130);
    expect(await known(beyond)).toEqual([]);
  });
});

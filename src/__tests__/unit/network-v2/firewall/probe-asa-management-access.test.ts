/*
 * ASA `management-access <nameif>`, and the far interface rule that it lifts.
 *
 * Authorities: official_docs/cisco/asa, I - R commands. `icmp`: "The ASA only responds to ICMP traffic sent to the interface that traffic comes in on; you
 * cannot send ICMP traffic through an interface to a far interface. VPN access to an interface other than the one from which you entered the ASA is not
 * supported"; the `ssh` page says the same of SSH. `management-access`: "allows you to connect to an interface other than the one you entered the ASA from
 * when using a full tunnel IPsec VPN or SSL VPN client or across a site-to-site IPsec tunnel. You can use Telnet, SSH, Ping, or ASDM ... You can also use
 * a management access interface as the source interface for syslog messages sent through the VPN tunnel"; "This feature is not supported for SNMP in 9.14(1)".
 *
 * Measured before the change: the command was stored and displayed, and every interface answered from everywhere, tunnel or not.
 * Discriminated on the parent tree: 5 of the 9 cases fall. The 4 that pass either way are the WITNESS (the sites talk through the tunnel, each
 * interface answers its own side), the named interface that answers through the tunnel (it did, like every other), SNMP (the station is declared behind
 * `inside`, and the agent already checked that) and the ASA's own ping, whose answer comes back to a far interface.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { IPv4Packet, UDPPacket } from '@/network/core/types';
import type { LinuxPC } from '@/network/devices/LinuxPC';
import { framesReceivedOn } from '@/__tests__/support/wireWatch';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { IKEV2, LEFT, reaches, RIGHT, twoSites, type AsaSite } from '../../../support/asaTunnelLab';
import { connect, lab as remoteAccess, reaches as laptopReaches, startClock } from '../../../support/anyConnectLab';

const SERVICES = [
  'username admin password Secret123 privilege 15', 'aaa authentication telnet console LOCAL', 'telnet 0.0.0.0 0.0.0.0 inside', 'telnet 0.0.0.0 0.0.0.0 outside',
  'snmp-server host inside 10.1.1.10 community public version 2c', 'snmp-server host inside 10.2.2.10 community public version 2c',
];

beforeEach(() => { restoreProductionDefaults(); });

async function sites(...lines: string[]): Promise<{ left: AsaSite; right: AsaSite }> {
  const { left, right } = await twoSites();
  left.run(...IKEV2(LEFT.peer), ...SERVICES, ...lines);
  right.run(...IKEV2(RIGHT.peer));
  expect(await reaches(right.host, '10.1.1.10')).toBe(true);
  return { left, right };
}

const opens = async (pc: LinuxPC, address: string, port: number): Promise<boolean> => (await pc.executeCommand(`nc -zv -w 2 ${address} ${port} 2>&1`)).includes('succeeded');

describe('ASA management-access', () => {
  it('WITNESS: the sites talk through the tunnel, and an interface answers its own side', async () => {
    const { left } = await sites();
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
    expect(await reaches(left.host, '10.1.1.1')).toBe(true);
    expect(await opens(left.host, '10.1.1.1', 23)).toBe(true);
  });

  it('does not answer on a far interface, tunnel or not', async () => {
    const { left, right } = await sites();
    expect(await reaches(right.host, '10.1.1.1')).toBe(false);
    expect(await opens(right.host, '10.1.1.1', 23)).toBe(false);
    expect(await reaches(left.host, '203.0.113.1')).toBe(false);
    expect(await opens(left.host, '203.0.113.1', 23)).toBe(false);
  });

  it('opens the named interface to ping and telnet through the site-to-site tunnel', async () => {
    const { right } = await sites('management-access inside');
    expect(await reaches(right.host, '10.1.1.1')).toBe(true);
    expect(await opens(right.host, '10.1.1.1', 23)).toBe(true);
  });

  it('opens it again for nobody once removed', async () => {
    const { left, right } = await sites('management-access inside');
    expect(await reaches(right.host, '10.1.1.1')).toBe(true);
    left.run('no management-access inside');
    expect(await reaches(right.host, '10.1.1.1')).toBe(false);
  });

  it('opens nothing to the traffic that does not come through a tunnel', async () => {
    const { left } = await sites('management-access outside');
    expect(await reaches(left.host, '203.0.113.1')).toBe(false);
    expect(await opens(left.host, '203.0.113.1', 23)).toBe(false);
  });

  it('does not serve SNMP that way', async () => {
    const { left, right } = await sites('management-access inside');
    const ask = async ({ host }: AsaSite): Promise<string> => {
      await host.executeCommand('sudo apt-get install -y snmp');
      return host.executeCommand('snmpget -v2c -c public -t 1 -r 0 10.1.1.1 1.3.6.1.2.1.1.5.0');
    };
    expect(await ask(left)).toContain('ASA1');
    expect(await ask(right)).toContain('Timeout: No Response from 10.1.1.1');
  });

  it('opens it to a remote access client', async () => {
    startClock();
    const network = await remoteAccess();
    expect(await connect(network)).toContain('SSL connected');
    expect(await laptopReaches(network.pc, '10.1.1.10')).toBe(true);
    expect(await laptopReaches(network.pc, '10.1.1.1')).toBe(false);
    network.site.run('management-access inside');
    expect(await laptopReaches(network.pc, '10.1.1.1')).toBe(true);
  });

  it('sends the syslog messages through the tunnel with the address of the interface', async () => {
    const { left, right } = await sites('logging enable', 'logging trap informational', 'logging host inside 10.2.2.10');
    const heard = framesReceivedOn(right.host, 'eth0');
    const lines = (): string[] => heard.map(({ payload }) => payload as IPv4Packet).filter(({ payload }) => (payload as UDPPacket)?.destinationPort === 514).map(({ sourceIP }) => sourceIP.toString());
    await reaches(left.host, '10.2.2.10');
    expect(lines()).toEqual([]);
    left.run('management-access inside');
    await reaches(left.host, '10.2.2.10');
    expect(new Set(lines())).toEqual(new Set(['10.1.1.1']));
  });

  it('still receives the answers to what it asks itself', async () => {
    const { left } = await sites();
    expect(left.run('ping inside 10.2.2.10')).toContain('Success rate is 100 percent');
  });
});

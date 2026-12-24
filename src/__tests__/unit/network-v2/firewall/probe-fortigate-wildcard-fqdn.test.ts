/*
 * Probe: `config firewall wildcard-fqdn custom|group` (captured on a real FortiOS 7.6.2 build3462: wildcard-fqdn must contain a wildcard
 * (`Warning: invalid wildcard-fqdn 'nope'`, -651; empty at `next` answers `Warning: no wildcard in wildcard-fqdn:`), color 0-32, a group needs
 * `member` (`Attribute 'member' MUST be set.`)). A wildcard FQDN cannot be resolved to addresses, so a policy that names one as dstaddr matches a
 * destination only once the firewall has SEEN a DNS answer for a name that fits the pattern (DnsObservations, fed by the DNS replies it forwards,
 * honouring the record TTL). Not measured on the container: the real learning path (DNS session helper, FortiGuard) is not reachable there; the rule
 * is the documented one. IPv6 answers (AAAA) are not learned.
 * Discriminated with `git stash push -- src/network/`: 4 of the 6 cases fall (schema, the learned destination, the group, the pattern that fits);
 * the two others pass either way and are the witnesses: no answer seen, so the destination is refused; a name outside the pattern is refused.
 *
 * PC -- port1 FortiGate port2 -- SRV (dnsmasq on 10.2.0.53, answer 10.2.0.77 for cdn.example.com, which the server also holds).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

interface Cmd { executeCommand(c: string): Promise<string> }
async function type(device: Cmd, commands: readonly string[]): Promise<string[]> {
  const out: string[] = [];
  for (const command of commands) out.push(await device.executeCommand(command));
  return out;
}

async function lab(pattern: string, viaGroup = false) {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC', -200, 0);
  const srv = new LinuxServer('linux-server', 'SRV', 200, 0);
  new Cable('a').connect(pc.getPort('eth0')!, fgt.getPort('port1')!);
  new Cable('b').connect(srv.getPort('eth0')!, fgt.getPort('port2')!);
  await type(pc, ['sudo ip addr add 10.1.0.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 10.1.0.1']);
  await type(srv, ['sudo ip addr add 10.2.0.53/24 dev eth0', 'sudo ip addr add 10.2.0.77/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 10.2.0.1',
    `echo 'address=/cdn.example.com/10.2.0.77' > /tmp/dnsmasq.conf`, 'sudo dnsmasq -C /tmp/dnsmasq.conf --no-daemon &']);
  const target = viaGroup ? 'WG' : 'WF';
  const replies = await type(fgt, [
    'config system interface', 'edit "port1"', 'set mode static', 'set ip 10.1.0.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit "port2"', 'set mode static', 'set ip 10.2.0.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
    'config firewall wildcard-fqdn custom', 'edit "WF"', `set wildcard-fqdn "${pattern}"`, 'next', 'end',
    'config firewall wildcard-fqdn group', 'edit "WG"', 'set member "WF"', 'next', 'end',
    'config firewall address', 'edit "dns"', 'set subnet 10.2.0.53 255.255.255.255', 'next', 'end',
    'config firewall policy', 'edit 1', 'set srcintf "port1"', 'set dstintf "port2"', 'set srcaddr "all"', 'set dstaddr "dns"',
    'set service "DNS"', 'set action accept', 'set schedule "always"', 'next',
    'edit 2', 'set srcintf "port1"', 'set dstintf "port2"', 'set srcaddr "all"', `set dstaddr "${target}"`,
    'set service "ALL"', 'set action accept', 'set schedule "always"', 'next', 'end',
  ]);
  return { fgt, pc, replies };
}

const reaches = async (pc: LinuxPC) => (await pc.executeCommand('ping -c 1 -W 1 10.2.0.77')).includes('1 received');
const resolve = (pc: LinuxPC) => pc.executeCommand('dig @10.2.0.53 cdn.example.com +short');

describe('firewall wildcard-fqdn', () => {
  it('witness: with no DNS answer seen the destination is refused', async () => {
    const { pc } = await lab('*.example.com');
    expect(await reaches(pc)).toBe(false);
  }, 30000);

  it('witness: an answer for a name outside the pattern does not open the destination', async () => {
    const { pc } = await lab('*.example.org');
    expect(await resolve(pc)).toContain('10.2.0.77');
    expect(await reaches(pc)).toBe(false);
  }, 30000);

  it('a destination learned from a forwarded DNS answer that fits the pattern is reachable', async () => {
    const { pc } = await lab('*.example.com');
    expect(await resolve(pc)).toContain('10.2.0.77');
    expect(await reaches(pc)).toBe(true);
  }, 30000);

  it('the same through a wildcard-fqdn group', async () => {
    const { pc } = await lab('*.example.com', true);
    await resolve(pc);
    expect(await reaches(pc)).toBe(true);
  }, 30000);

  it('the schema keeps the real checks', async () => {
    const { replies } = await lab('*.example.com');
    expect(replies.join('\n')).not.toContain('command parse error');
    const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    const answers = await type(fgt, ['config firewall wildcard-fqdn custom', 'edit "x"', 'set wildcard-fqdn "nope"', 'set color 99', 'next']);
    expect(answers[2]).toContain("Warning: invalid wildcard-fqdn 'nope'");
    expect(answers[3]).toContain('The color value 99 must be in the range of 0-32.');
    expect(answers[4]).toContain('no wildcard in wildcard-fqdn');
  }, 30000);

  it('a group without member is refused at next', async () => {
    const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    const answers = await type(fgt, ['config firewall wildcard-fqdn group', 'edit "g"', 'next']);
    expect(answers[2]).toContain("Attribute 'member' MUST be set.");
  });
});

describe('wildcard-fqdn and AAAA answers', () => {
  it('an AAAA answer teaches an IPv6 destination, which then matches the pattern', async () => {
    const { DnsObservations } = await import('@/network/devices/firewall/inspection/DnsObservations');
    const { encodeDnsMessage } = await import('@/network/dns/wire/DnsMessageCodec');
    const { makeAaaaRecord } = await import('@/network/dns/wire/ResourceRecord');
    const { wildcardFqdnAddress, addressObjectMatches } = await import('@/network/devices/firewall/model/AddressObject');
    const { wildcardFqdnMatches } = await import('@/network/devices/firewall/inspection/DnsObservations');
    const observations = new DnsObservations();
    const reply = encodeDnsMessage({
      id: 1, flags: { qr: true, opcode: 0, aa: false, tc: false, rd: true, ra: true, ad: false, cd: false, rcode: 0 } as never,
      questions: [], answers: [makeAaaaRecord('cdn.example.com', 60, '2001:db8::77')], authorities: [], additionals: [],
    });
    observations.observe({ payload: { type: 'udp', sourcePort: 53, payload: reply } }, 0);
    const context = { observedNames: (ip: string) => observations.namesOf(ip, 1000), wildcardMatches: wildcardFqdnMatches };
    const object = wildcardFqdnAddress('WF', '*.example.com');
    expect(addressObjectMatches(object, '2001:db8::77', context)).toBe(true);
    expect(addressObjectMatches(object, '2001:db8::78', context)).toBe(false);
  });
});

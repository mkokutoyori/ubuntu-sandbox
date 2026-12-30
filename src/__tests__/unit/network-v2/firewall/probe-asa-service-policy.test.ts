/*
 * ASA Modular Policy Framework: class-map, policy-map, service-policy, inspections, connection limits, timeouts.
 *
 * Authorities: official_docs/cisco/asa, command references A-H (class-map, dns-guard), I-R (inspect, match, message-length,
 * policy-map, the default configuration), S (service-policy, set connection, set connection timeout, show service-policy),
 * T-Z (timeout). The wording of the "class-map is being used" and "already configured as a service policy" refusals comes
 * from search summaries of Cisco Community threads; the pages themselves could not be read.
 *
 * Measured before the change: none of these commands existed; an ICMP reply always came back through the ASA, `inspect sip`
 * and `inspect h323` were refused as unimplemented and every other word of the framework as invalid.
 * Discriminated with git stash: see the count in the commit message; the witness (TCP crosses inside to outside) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import type { Equipment } from '@/network/equipment/Equipment';
import { buildConnection } from '@/store/networkStore';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { pingOnSimulatedClock } from '@/__tests__/support/fastPing';
import { watchHalfOpen } from '@/__tests__/support/tcpHalfOpen';
import { CiscoRouter } from '@/network/devices/CiscoRouter';

interface Cli { executeCommand(line: string): Promise<string> }

beforeEach(() => { restoreProductionDefaults(); });

async function play(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

function join(host: LinuxPC | LinuxServer, address: string, gateway: string): void {
  host.getPort('eth0')!.configureIP(new IPAddress(address), new SubnetMask('255.255.255.0'));
  host.setDefaultGateway(new IPAddress(gateway));
}

async function lab(...lines: string[]): Promise<{ fw: AsaFirewall; pc: LinuxPC; srv: LinuxServer }> {
  const fw = new AsaFirewall('firewall-cisco', 'ASA1', 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC1', 0, 0);
  const srv = new LinuxServer('linux-server', 'SRV1', 0, 0);
  buildConnection(pc, 'eth0', fw, 'GigabitEthernet0/0', 'ethernet');
  buildConnection(srv, 'eth0', fw, 'GigabitEthernet0/1', 'ethernet');
  join(pc, '10.0.0.9', '10.0.0.1');
  join(srv, '203.0.113.9', '203.0.113.1');
  await play(fw, 'enable', 'configure terminal',
    'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'nameif outside', 'ip address 203.0.113.1 255.255.255.0', 'no shutdown', 'exit', ...lines);
  return { fw, pc, srv };
}

const IN_DEFAULT_CLASS = ['policy-map global_policy', 'class inspection_default'];
const ping = (pc: LinuxPC): Promise<string> => pingOnSimulatedClock(pc, 'ping -c 1 203.0.113.9');
const tcp = (pc: LinuxPC, port = 22): Promise<string> => play(pc, `nc -zv -w 1 203.0.113.9 ${port}`);
const ftp = async (srv: LinuxServer): Promise<string> => play(srv, 'apt install -y vsftpd',
  "sed -i 's/^anonymous_enable=NO/anonymous_enable=YES/' /etc/vsftpd.conf; systemctl restart vsftpd", 'echo FTP_DATA > /srv/ftp/test.txt');

describe('ASA inspections', () => {
  it('witness: TCP crosses from inside to outside', async () => {
    const { pc } = await lab();
    expect(await tcp(pc)).toContain('succeeded');
  });

  it('an echo reply comes back only when ICMP is inspected', async () => {
    const { fw, pc } = await lab();
    expect(await ping(pc)).toContain('100% packet loss');
    await play(fw, ...IN_DEFAULT_CLASS, 'inspect icmp');
    expect(await ping(pc)).toContain(' 0% packet loss');
    expect(await play(fw, 'show service-policy inspect icmp')).toContain('      Inspect: icmp, packet 2, drop 0, reset-drop 0');
  });

  it('an access list on the outside also lets the reply back', async () => {
    const { pc } = await lab('access-list BACK extended permit icmp any any', 'access-group BACK in interface outside');
    expect(await ping(pc)).toContain(' 0% packet loss');
  });

  it('the inspected exchange leaves no connection behind, unless icmp-error keeps it', async () => {
    const { fw, pc } = await lab(...IN_DEFAULT_CLASS, 'inspect icmp');
    await ping(pc);
    expect(await play(fw, 'show conn')).not.toContain('ICMP outside');
    await play(fw, 'timeout icmp 0:00:30', 'timeout icmp-error 0:00:20');
    await ping(pc);
    expect(await play(fw, 'show conn')).toContain('ICMP outside');
  });

  it('active FTP from the server needs inspect ftp', async () => {
    const { fw, pc, srv } = await lab();
    await ftp(srv);
    expect(await play(pc, 'curl -sS -P - ftp://203.0.113.9/test.txt')).toBe('FTP_DATA');
    await play(fw, ...IN_DEFAULT_CLASS, 'no inspect ftp');
    expect(await play(pc, 'curl -sS -m 5 -P - ftp://203.0.113.9/test.txt')).not.toBe('FTP_DATA');
  });

  it('a TFTP transfer needs inspect tftp, because the server answers from another port', async () => {
    const { fw, srv } = await lab('interface GigabitEthernet0/2', 'nameif lan', 'security-level 90', 'ip address 10.2.0.1 255.255.255.0', 'no shutdown', 'exit');
    const router = new CiscoRouter('R1', 0, 0);
    buildConnection(router, 'GigabitEthernet0/0', fw, 'GigabitEthernet0/2', 'ethernet');
    await play(router, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.2.0.2 255.255.255.0', 'no shutdown', 'exit', 'ip route 0.0.0.0 0.0.0.0 10.2.0.1', 'end');
    await play(srv, 'apt install -y tftpd-hpa', 'touch /srv/tftp/r1.cfg /srv/tftp/r2.cfg', 'chmod 666 /srv/tftp/r1.cfg /srv/tftp/r2.cfg');
    expect(await play(router, 'copy running-config tftp://203.0.113.9/r1.cfg')).toContain('bytes copied');
    await play(fw, ...IN_DEFAULT_CLASS, 'no inspect tftp');
    expect(await play(router, 'copy running-config tftp://203.0.113.9/r2.cfg')).not.toContain('bytes copied');
  });

  it('a datagram that is not DNS is dropped on port 53 while the protocol is enforced', async () => {
    const { fw, pc } = await lab();
    await play(pc, 'echo x | nc -u -w 1 203.0.113.9 53');
    expect(await play(fw, 'show service-policy inspect dns')).toContain('Inspect: dns preset_dns_map, packet 1, drop 1, reset-drop 0');
    await play(fw, 'policy-map type inspect dns preset_dns_map', 'parameters', 'no protocol-enforcement', 'end', 'clear service-policy', 'clear conn all');
    await play(pc, 'echo x | nc -u -w 1 203.0.113.9 53');
    expect(await play(fw, 'show service-policy inspect dns')).toContain('packet 1, drop 0');
  });
});

describe('ASA service policies', () => {
  it('the factory policy is the one of the command reference and survives a save', async () => {
    const { fw } = await lab();
    const config = await play(fw, 'show running-config');
    expect(config).toContain('class-map inspection_default\n match default-inspection-traffic\n');
    expect(config).toContain('policy-map global_policy\n class inspection_default\n  inspect dns preset_dns_map\n  inspect ftp\n');
    expect(config).toContain('service-policy global_policy global');
    await play(fw, 'no service-policy global_policy global', 'policy-map global_policy', 'class inspection_default', 'no inspect sip', 'end', 'write memory');
    await fw.executeCommand('show version');
    const back = await importTopology(JSON.parse(JSON.stringify(exportTopology('lab', new Map<string, Equipment>([[fw.getId(), fw]]), []))));
    const restored = [...back.deviceInstances.values()][0] as AsaFirewall;
    await play(restored, 'enable');
    const after = await play(restored, 'show running-config');
    expect(after).not.toContain('service-policy');
    expect(after).not.toContain('inspect sip');
    expect(after).toContain('  inspect xdmcp');
  });

  it('an interface policy wins over the global one, feature by feature', async () => {
    const { fw, pc } = await lab(...IN_DEFAULT_CLASS, 'inspect icmp', 'exit', 'exit', 'policy-map LOCAL', 'class inspection_default', 'inspect ftp', 'exit', 'exit', 'service-policy LOCAL interface outside');
    expect(await ping(pc)).toContain('100% packet loss');
    await play(fw, 'no service-policy LOCAL interface outside');
    expect(await ping(pc)).toContain(' 0% packet loss');
  });

  it('a class based on an access list covers only what the list permits', async () => {
    const { fw, pc } = await lab('access-list PINGS extended deny icmp host 10.0.0.9 any', 'access-list PINGS extended permit icmp any any',
      'class-map PINGS', 'match access-list PINGS', 'policy-map global_policy', 'class PINGS', 'inspect icmp');
    expect(await ping(pc)).toContain('100% packet loss');
    await play(fw, 'exit', 'exit', 'no access-list PINGS extended deny icmp host 10.0.0.9 any');
    expect(await ping(pc)).toContain(' 0% packet loss');
  });

  it('references are protected and reserved names refused', async () => {
    const { fw } = await lab();
    expect(await play(fw, 'no class-map inspection_default')).toBe('ERROR: % class-map inspection_default is being used');
    expect(await play(fw, 'policy-map P2', 'exit', 'service-policy P2 global')).toBe('ERROR: Policy map global_policy is already configured as a service policy');
    expect(await play(fw, 'class-map class-default')).toContain('Invalid input');
    expect(await play(fw, 'class-map C', 'match access-list NOWHERE')).toContain('NOWHERE');
    expect(await play(fw, 'policy-map P2', 'class NOWHERE')).toContain('Invalid input');
    expect(fw.getPrompt()).toBe('ASA1(config-pmap)#');
  });

  it('show service-policy flow names the class and its actions', async () => {
    const { fw } = await lab('access-list WEB extended permit tcp any any eq www', 'class-map WEB', 'match access-list WEB', 'policy-map global_policy', 'class WEB', 'set connection conn-max 10');
    const out = await play(fw, 'show service-policy flow tcp host 10.0.0.9 host 203.0.113.9 eq 80');
    expect(out).toContain('    Class-map: WEB\n      Match: access-list WEB\n        Access rule: permit tcp any any eq www\n      Action:\n        Input flow: set connection conn-max 10');
    expect(out).not.toContain('inspection_default');
  });
});

describe('ASA connection settings', () => {
  const LIMITED = (setting: string): string[] => ['class-map ALL', 'match any', 'policy-map global_policy', 'class ALL', setting];

  it('conn-max refuses the connection that follows the last one admitted', async () => {
    const { fw, pc, srv } = await lab(...LIMITED('set connection conn-max 1'));
    await play(srv, 'nc -lk 7000 &', 'nc -lk 7001 &');
    void pc.executeCommand('nc 203.0.113.9 7000 &');
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    expect(await tcp(pc, 7001)).not.toContain('succeeded');
    expect(await play(fw, 'show service-policy set connection')).toMatch(/Set connection policy: conn-max 1\n {8}current embryonic conns 0, current conns 1, drop [1-9]/);
    await play(fw, 'no set connection conn-max 1', 'clear conn all');
    expect(await tcp(pc, 7001)).toContain('succeeded');
  });

  it('beyond embryonic-conn-max the firewall answers the SYN itself and the server sees only completed handshakes', async () => {
    const { pc, srv } = await lab(...LIMITED('set connection embryonic-conn-max 1'));
    await play(srv, 'nc -lk 7000 &', 'nc -lk 7001 &', 'nc -lk 7002 &');
    const seen = watchHalfOpen(srv);
    const deaf = 'iptables -A INPUT -p tcp --tcp-flags SYN,ACK SYN,ACK -j DROP';
    await play(pc, `sudo ${deaf}`);
    await tcp(pc, 7000);
    expect(seen.map((each) => each.localPort)).toContain(7000);
    await tcp(pc, 7001);
    expect(seen.map((each) => each.localPort)).not.toContain(7001);
    await play(pc, `sudo ${deaf.replace('-A', '-D')}`);
    expect(await tcp(pc, 7002)).toContain('succeeded');
    expect(seen.map((each) => each.localPort)).toContain(7002);
  });

  it('tcp-state-bypass lets a segment through that belongs to no connection', async () => {
    const { fw, pc } = await lab();
    const segment = 'nping --tcp -p 22 --flags ack -c 1 203.0.113.9';
    await play(pc, `sudo ${segment}`);
    expect(await play(fw, 'show conn count')).toMatch(/^0 in use/);
    await play(fw, ...LIMITED('set connection advanced-options tcp-state-bypass'));
    await play(pc, `sudo ${segment}`);
    expect(await play(fw, 'show conn count')).toMatch(/^1 in use/);
  });

  it('the settings render on one line in the order of the reference', async () => {
    const { fw } = await lab(...LIMITED('set connection embryonic-conn-max 20 conn-max 10'), 'set connection random-sequence-number disable', 'set connection timeout idle 2:00:00 reset embryonic 0:00:20');
    expect(await play(fw, 'show running-config policy-map')).toContain(
      ' class ALL\n  set connection conn-max 10 embryonic-conn-max 20 random-sequence-number disable\n  set connection timeout embryonic 0:00:20 idle 2:00:00 reset');
    expect(await play(fw, 'set connection conn-max 2000001')).toContain('Invalid input');
  });

  it('timeout udp decides when an idle connection is freed', async () => {
    const clock = new VirtualTimeScheduler();
    __setDefaultScheduler(clock);
    try {
      const { fw, pc } = await lab('timeout udp 0:01:00');
      await play(pc, 'echo x | nc -u -w 1 203.0.113.9 9000');
      expect(await play(fw, 'show conn')).toContain('UDP outside');
      clock.advance(50_000);
      expect(await play(fw, 'show conn')).toContain('UDP outside');
      clock.advance(20_000);
      expect(await play(fw, 'show conn')).not.toContain('UDP outside');
    } finally {
      __setDefaultScheduler(null);
    }
  });

  it('timeout refuses what is out of range and clear configure puts the defaults back', async () => {
    const { fw } = await lab();
    expect(await play(fw, 'timeout conn 0:04:59')).toContain('Invalid input');
    await play(fw, 'timeout conn 2:00:00 udp 0:05:00');
    expect(await play(fw, 'show running-config timeout')).toContain('timeout conn 2:00:00 half-closed 0:10:00 udp 0:05:00 sctp 0:02:00 icmp 0:00:02');
    await play(fw, 'clear configure timeout');
    expect(await play(fw, 'show running-config timeout')).toContain('timeout conn 1:00:00 half-closed 0:10:00 udp 0:02:00 sctp 0:02:00 icmp 0:00:02');
  });
});

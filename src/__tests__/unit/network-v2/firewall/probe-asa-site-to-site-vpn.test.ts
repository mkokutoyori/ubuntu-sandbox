/*
 * Site-to-site IPsec of an ASA, measured on the wire: crypto maps and virtual
 * tunnel interfaces, IKEv1 and IKEv2, facing an ASA, an IOS router and a
 * FortiGate; the mismatches that must keep the tunnel down; the NAT exemption
 * by identity twice NAT; `sysopt connection permit-vpn`, `vpn-filter`,
 * `vpn-tunnel-protocol`, the idle and session timeouts, the reverse route,
 * `same-security-traffic permit intra-interface`, and a configuration that
 * survives a reload, an export and the renaming of an interface.
 * Authority: ASA command reference (crypto map, crypto ikev1/ikev2 policy,
 * tunnel-group, group-policy, sysopt, interface tunnel).
 *
 * Before the change every case falls but one: the witness, two ASA that reach
 * each other in clear, which proves the lab, the hosts and the capture.
 */
import { describe, expect, it } from 'vitest';
import type { EthernetFrame, IPv4Packet } from '@/network/core/types';
import { IP_PROTO_ESP } from '@/network/core/types';
import type { Equipment } from '@/network/equipment/Equipment';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { __setDefaultScheduler, VirtualTimeScheduler } from '@/events/Scheduler';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import type { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { framesSentOn } from '../../../support/wireWatch';
import { asaSite, hostBehind, IKEV1, IKEV2, joinOutside, LEFT, reaches, resetLab, RIGHT, twoSites, type AsaSite } from '../../../support/asaTunnelLab';

const OUTSIDE = 'GigabitEthernet0/1';

const packetsOf = (frames: readonly EthernetFrame[]): IPv4Packet[] => frames.map((frame) => frame.payload as IPv4Packet).filter((packet) => packet?.type === 'ipv4');

const sentOutside = (site: AsaSite): EthernetFrame[] => framesSentOn(site.fw as unknown as Equipment, OUTSIDE);

const inClear = (frames: readonly EthernetFrame[], address: string): IPv4Packet[] => (
  packetsOf(frames).filter((packet) => packet.destinationIP.toString() === address || packet.sourceIP.toString() === address));

const sealed = (frames: readonly EthernetFrame[]): IPv4Packet[] => packetsOf(frames).filter(({ protocol }) => protocol === IP_PROTO_ESP);

const childrenOf = (site: AsaSite): number => site.fw.getIpsecEngine().ipsecSecurityAssociations().length;

async function pair(left: readonly string[], right: readonly string[]) {
  const lab = await twoSites();
  lab.left.run(...left);
  lab.right.run(...right);
  return lab;
}

async function facing(peer: Equipment, port: string, inner: string, form: readonly string[]) {
  const site = await asaSite('ASA1', LEFT);
  joinOutside(site.fw.getPort(OUTSIDE)!, peer.getPort(port)!);
  const far = await hostBehind('FAR', peer.getPort(inner)!, RIGHT.network);
  site.run(...form);
  return { site, far };
}

async function typed(device: { executeCommand(line: string): Promise<string> }, lines: readonly string[]): Promise<void> {
  for (const line of lines) await device.executeCommand(line);
}

async function iosPeer(crypto: readonly string[]): Promise<CiscoRouter> {
  const router = new CiscoRouter('R2');
  await typed(router, ['enable', 'configure terminal',
    'interface GigabitEthernet0/0', 'ip address 10.2.2.1 255.255.255.0', 'no shutdown', 'interface GigabitEthernet0/1', 'ip address 203.0.113.2 255.255.255.0', 'no shutdown', 'exit',
    'ip route 0.0.0.0 0.0.0.0 203.0.113.1', 'ip access-list extended VPN', 'permit ip 10.2.2.0 0.0.0.255 10.1.1.0 0.0.0.255', 'exit', ...crypto, 'end']);
  return router;
}

const IOS_MAP = ['set peer 203.0.113.1', 'set transform-set TS', 'match address VPN', 'exit', 'interface GigabitEthernet0/1', 'crypto map CMAP', 'exit'];

const IOS_IKEV1 = ['crypto isakmp policy 10', 'encryption aes 256', 'hash sha', 'authentication pre-share', 'group 14', 'exit', 'crypto isakmp key Secret123 address 203.0.113.1',
  'crypto ipsec transform-set TS esp-aes 256 esp-sha-hmac', 'mode tunnel', 'exit', 'crypto map CMAP 10 ipsec-isakmp', ...IOS_MAP];

const IOS_IKEV2_PROFILE = ['crypto ikev2 proposal P', 'encryption aes-cbc-256', 'integrity sha256', 'group 19', 'exit', 'crypto ikev2 policy POL', 'proposal P', 'exit',
  'crypto ikev2 keyring K', 'peer ASA', 'address 203.0.113.1', 'pre-shared-key LocalKey', 'exit', 'exit',
  'crypto ikev2 profile PROF', 'match identity remote address 203.0.113.1 255.255.255.255', 'authentication remote pre-share', 'authentication local pre-share', 'keyring local K', 'exit',
  'crypto ipsec transform-set TS esp-aes 256 esp-sha256-hmac', 'mode tunnel', 'exit'];

const IOS_IKEV2 = [...IOS_IKEV2_PROFILE, 'crypto map CMAP 10 ipsec-isakmp', 'set ikev2-profile PROF', ...IOS_MAP];

async function fortiPeer(version: 1 | 2): Promise<FortiGate> {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  await typed(fgt, ['config system interface', 'edit port1', 'set mode static', 'set ip 203.0.113.2 255.255.255.0', 'next', 'edit port2', 'set mode static', 'set ip 10.2.2.1 255.255.255.0', 'next', 'end',
    'config vpn ipsec phase1-interface', 'edit "ASA"', 'set interface "port1"', `set ike-version ${version}`, 'set remote-gw 203.0.113.1',
    `set proposal ${version === 1 ? 'aes256-sha1' : 'aes256-sha256'}`, `set dhgrp ${version === 1 ? 14 : 19}`, `set psksecret "${version === 1 ? 'Secret123' : 'LocalKey'}"`, 'next', 'end',
    'config vpn ipsec phase2-interface', 'edit "ASA-P2"', 'set phase1name "ASA"', `set proposal ${version === 1 ? 'aes256-sha1' : 'aes256-sha256'}`, 'set pfs disable',
    'set src-subnet 10.2.2.0 255.255.255.0', 'set dst-subnet 10.1.1.0 255.255.255.0', 'next', 'end',
    'config router static', 'edit 1', 'set dst 10.1.1.0 255.255.255.0', 'set device "ASA"', 'next', 'end',
    'config firewall policy', ...[['1', 'port2', 'ASA'], ['2', 'ASA', 'port2']].flatMap(([id, from, to]) => [`edit ${id}`, `set srcintf "${from}"`, `set dstintf "${to}"`,
      'set srcaddr "all"', 'set dstaddr "all"', 'set action accept', 'set schedule "always"', 'set service "ALL"', 'next']), 'end']);
  return fgt;
}

describe('two ASA', () => {
  it('witness: without a crypto map the two sites reach each other in clear once the access list admits it', async () => {
    const { left, right } = await pair([], ['access-list IN extended permit ip any any', 'access-group IN in interface outside']);
    left.run('access-list IN extended permit ip any any', 'access-group IN in interface outside');
    const wire = sentOutside(left);
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
    expect([inClear(wire, '10.2.2.10').length, sealed(wire).length]).toEqual([2, 0]);
    expect(right.host).toBeDefined();
  });

  it.each([['IKEv1', IKEV1], ['IKEv2', IKEV2]] as const)('%s carries the traffic both ways, and only ESP crosses the wire', async (_name, form) => {
    const { left, right } = await pair(form(LEFT.peer), form(RIGHT.peer));
    const wire = sentOutside(left);
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
    expect(await reaches(right.host, '10.1.1.10')).toBe(true);
    expect(inClear(wire, '10.2.2.10')).toEqual([]);
    expect(sealed(wire).length).toBe(4);
  });

  it('a packet the map should have protected is dropped when it arrives in clear', async () => {
    const { left, right } = await pair(IKEV1(LEFT.peer), ['access-list IN extended permit ip any any', 'access-group IN in interface outside']);
    left.run('access-list IN extended permit ip any any', 'access-group IN in interface outside');
    const wire = framesSentOn(left.fw as unknown as Equipment, 'GigabitEthernet0/0');
    expect(await reaches(right.host, '10.1.1.10')).toBe(false);
    expect(inClear(wire, '10.1.1.10')).toEqual([]);
  });

  it.each([
    ['pre-shared key', IKEV1(LEFT.peer), IKEV1(RIGHT.peer, 'Other')],
    ['IKEv1 Diffie-Hellman group', IKEV1(LEFT.peer), IKEV1(RIGHT.peer).map((line) => (line === 'group 14' ? 'group 15' : line))],
    ['IKEv2 encryption', IKEV2(LEFT.peer), IKEV2(RIGHT.peer).map((line) => (line === 'encryption aes-256' ? 'encryption aes' : line))],
    ['IKEv2 local key', IKEV2(LEFT.peer, 'Wrong'), IKEV2(RIGHT.peer)],
    ['transform set', IKEV1(LEFT.peer), IKEV1(RIGHT.peer).map((line) => line.replace('TS esp-aes-256', 'TS esp-aes'))],
    ['IKE version', IKEV1(LEFT.peer), IKEV2(RIGHT.peer)],
    ['peer address', IKEV1(LEFT.peer), IKEV1('203.0.113.9')],
    ['IKEv1 not enabled on the interface', IKEV1(LEFT.peer), IKEV1(RIGHT.peer).filter((line) => line !== 'crypto ikev1 enable outside')],
  ])('a mismatch of the %s keeps the tunnel down and nothing leaves in clear', async (_what, mine, theirs) => {
    const { left, right } = await pair(mine, theirs);
    const wire = sentOutside(left);
    expect(await reaches(left.host, '10.2.2.10', 1)).toBe(false);
    expect([childrenOf(left), childrenOf(right), inClear(wire, '10.2.2.10').length, sealed(wire).length]).toEqual([0, 0, 0, 0]);
  });

  it('two different IKEv2 keys, one for each direction, match crosswise', async () => {
    const { left } = await pair(IKEV2(LEFT.peer, 'one', 'two'), IKEV2(RIGHT.peer, 'two', 'one'));
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
  });

  it('an answer-only entry waits for the peer', async () => {
    const { left, right } = await pair([...IKEV1(LEFT.peer), 'crypto map CMAP 10 set connection-type answer-only'], IKEV1(RIGHT.peer));
    expect(await reaches(left.host, '10.2.2.10', 1)).toBe(false);
    expect(await reaches(right.host, '10.1.1.10')).toBe(true);
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
  });
});

describe('other vendors', () => {
  it.each([['IKEv1', IOS_IKEV1, IKEV1], ['IKEv2', IOS_IKEV2, IKEV2]] as const)('an IOS router over %s', async (_name, crypto, form) => {
    resetLab();
    const { site, far } = await facing(await iosPeer(crypto), 'GigabitEthernet0/1', 'GigabitEthernet0/0', form(LEFT.peer));
    const wire = sentOutside(site);
    expect(await reaches(site.host, '10.2.2.10', 3)).toBe(true);
    expect(await reaches(far, '10.1.1.10')).toBe(true);
    expect([inClear(wire, '10.2.2.10').length, sealed(wire).length > 0]).toEqual([0, true]);
  });

  it.each([1, 2] as const)('a FortiGate over IKEv%s', async (version) => {
    resetLab();
    const { site, far } = await facing(await fortiPeer(version), 'port1', 'port2', (version === 1 ? IKEV1 : IKEV2)(LEFT.peer));
    const wire = sentOutside(site);
    expect(await reaches(site.host, '10.2.2.10', 3)).toBe(true);
    expect(await reaches(far, '10.1.1.10')).toBe(true);
    expect([inClear(wire, '10.2.2.10').length, sealed(wire).length > 0]).toEqual([0, true]);
  });
});

describe('NAT, access lists and policies', () => {
  const PAT = ['object network LAN', 'subnet 10.1.1.0 255.255.255.0', 'object network REMOTE', 'subnet 10.2.2.0 255.255.255.0', 'exit',
    'nat (inside,outside) after-auto source dynamic LAN interface'];
  const EXEMPT = 'nat (inside,outside) source static LAN LAN destination static REMOTE REMOTE no-proxy-arp route-lookup';

  it('identity twice NAT keeps the protected addresses, so the crypto map still matches', async () => {
    const { left, right } = await pair([...PAT, EXEMPT, ...IKEV1(LEFT.peer)], IKEV1(RIGHT.peer));
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
    expect(await reaches(right.host, '10.1.1.10')).toBe(true);
  });

  it('without the exemption the translated source leaves the crypto map', async () => {
    const { left } = await pair([...PAT, ...IKEV1(LEFT.peer)], IKEV1(RIGHT.peer));
    const wire = sentOutside(left);
    expect(await reaches(left.host, '10.2.2.10', 1)).toBe(false);
    expect([sealed(wire).length, inClear(wire, '10.2.2.10').map(({ sourceIP }) => sourceIP.toString())]).toEqual([0, ['203.0.113.1']]);
  });

  it('no sysopt connection permit-vpn hands the decrypted traffic to the interface access list', async () => {
    const { left, right } = await pair(IKEV1(LEFT.peer), [...IKEV1(RIGHT.peer), 'no sysopt connection permit-vpn']);
    expect(await reaches(left.host, '10.2.2.10')).toBe(false);
    right.run('access-list IN extended permit icmp 10.1.1.0 255.255.255.0 any', 'access-group IN in interface outside');
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
  });

  it('a vpn-filter decides what enters from the peer, written from the peer\'s side', async () => {
    const { left, right } = await pair(IKEV1(LEFT.peer), [...IKEV1(RIGHT.peer),
      'access-list FILTER extended permit tcp 10.1.1.0 255.255.255.0 10.2.2.0 255.255.255.0 eq 22',
      'group-policy GP internal', 'group-policy GP attributes', 'vpn-filter value FILTER', 'exit',
      `tunnel-group ${RIGHT.peer} general-attributes`, 'default-group-policy GP', 'exit']);
    expect(await reaches(left.host, '10.2.2.10')).toBe(false);
    expect(childrenOf(right)).toBe(1);
    right.run('access-list FILTER extended permit icmp 10.1.1.0 255.255.255.0 10.2.2.0 255.255.255.0', 'exit');
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
  });

  it('vpn-tunnel-protocol refuses the version it leaves out', async () => {
    const { left, right } = await pair(IKEV1(LEFT.peer), [...IKEV1(RIGHT.peer), 'group-policy DfltGrpPolicy attributes', 'vpn-tunnel-protocol ikev2']);
    expect(await reaches(left.host, '10.2.2.10', 1)).toBe(false);
    right.run('vpn-tunnel-protocol ikev1 ikev2', 'exit');
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
  });

  it('traffic that enters and leaves by the same interface needs same-security-traffic permit intra-interface', async () => {
    const { left } = await twoSites();
    left.run('access-list IN extended permit ip any any', 'access-group IN in interface outside');
    const hairpin = (): boolean => left.fw.simulate({
      ingressPort: OUTSIDE, protocol: 'tcp', sourceIP: '10.2.2.10', sourcePort: 4000, destinationIP: '192.0.2.9', destinationPort: 80,
    }).allowed;
    expect(hairpin()).toBe(false);
    left.run('same-security-traffic permit intra-interface');
    expect(hairpin()).toBe(true);
  });

  it('set reverse-route puts the remote network in the routing table', async () => {
    const { left } = await pair([...IKEV1(LEFT.peer), 'crypto map CMAP 10 set reverse-route'], IKEV1(RIGHT.peer));
    expect(left.run('show route')).toMatch(/^V\s+10\.2\.2\.0 255\.255\.255\.0 connected by VPN \(advertised\), outside/m);
    left.run('no crypto map CMAP 10 set reverse-route');
    expect(left.run('show route')).not.toContain('connected by VPN');
  });
});

describe('the life of a session', () => {
  async function clocked(policy: readonly string[]) {
    const clock = new VirtualTimeScheduler();
    __setDefaultScheduler(clock);
    const lab = await twoSites();
    lab.left.run(...IKEV1(LEFT.peer), 'group-policy DfltGrpPolicy attributes', ...policy, 'exit');
    lab.right.run(...IKEV1(RIGHT.peer), 'group-policy DfltGrpPolicy attributes', 'vpn-idle-timeout none', 'exit');
    expect(await clock.advanceUntilSettled(reaches(lab.left.host, '10.2.2.10'))).toBe(true);
    return { ...lab, clock };
  }

  it('vpn-idle-timeout closes a silent session, and none keeps it', async () => {
    const closing = await clocked(['vpn-idle-timeout 5']);
    closing.clock.advance(4 * 60_000);
    expect(childrenOf(closing.left)).toBe(1);
    closing.clock.advance(2 * 60_000);
    expect(childrenOf(closing.left)).toBe(0);
    const kept = await clocked(['vpn-idle-timeout none']);
    kept.clock.advance(60 * 60_000);
    expect(childrenOf(kept.left)).toBe(1);
  });

  it('vpn-session-timeout ends a session however busy', async () => {
    const { left, clock } = await clocked(['vpn-idle-timeout none', 'vpn-session-timeout 10']);
    clock.advance(9 * 60_000);
    expect(childrenOf(left)).toBe(1);
    clock.advance(2 * 60_000);
    expect(childrenOf(left)).toBe(0);
  });

  it.each(['clear crypto ikev1 sa', `clear crypto ipsec sa peer ${LEFT.peer}`, 'vpn-sessiondb logoff l2l noconfirm', `vpn-sessiondb logoff index 1 noconfirm`])(
    '%s takes the associations away and the next packet brings them back', async (command) => {
      const { left } = await pair(IKEV1(LEFT.peer), IKEV1(RIGHT.peer));
      expect(await reaches(left.host, '10.2.2.10')).toBe(true);
      expect(left.run(command)).toBe('');
      expect(childrenOf(left)).toBe(0);
      expect(await reaches(left.host, '10.2.2.10')).toBe(true);
    });

  it('removing the crypto map from the interface closes the tunnel', async () => {
    const { left } = await pair(IKEV2(LEFT.peer), IKEV2(RIGHT.peer));
    await reaches(left.host, '10.2.2.10');
    left.run('no crypto map CMAP interface outside');
    expect([childrenOf(left), left.run('show crypto ikev2 sa')]).toEqual([0, '']);
  });
});

describe('virtual tunnel interface', () => {
  const PROFILE = ['crypto ipsec profile VTI', 'set ikev2 ipsec-proposal PROP', 'set pfs group19', 'exit'];
  const vti = (peer: string, address: string, remote: string, next: string): string[] => [
    ...IKEV2(peer).filter((line) => !line.startsWith('crypto map')), ...PROFILE,
    'interface Tunnel1', 'nameif vti', `ip address ${address} 255.255.255.252`, 'tunnel source interface outside', `tunnel destination ${peer}`, 'tunnel mode ipsec ipv4', 'tunnel protection ipsec profile VTI',
    'exit', 'access-list ANY extended permit ip any any', 'access-group ANY in interface vti', `route vti ${remote}.0 255.255.255.0 ${next}`];

  async function tunnelled(): Promise<{ left: AsaSite; right: AsaSite }> {
    return pair(vti(LEFT.peer, '172.31.0.1', LEFT.remote, '172.31.0.2'), vti(RIGHT.peer, '172.31.0.2', RIGHT.remote, '172.31.0.1'));
  }

  it('two ASA route their networks through it, sealed', async () => {
    const { left, right } = await tunnelled();
    const wire = sentOutside(left);
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
    expect(await reaches(right.host, '10.1.1.10')).toBe(true);
    expect([inClear(wire, '10.2.2.10').length, sealed(wire).length]).toEqual([0, 4]);
    expect(left.run('show interface Tunnel1')).toMatch(/^Interface Tunnel1 "vti", is up, line protocol is up/);
  });

  it('its own access list governs it, sysopt connection permit-vpn does not', async () => {
    const { left, right } = await tunnelled();
    right.run('no access-group ANY in interface vti');
    expect(await reaches(left.host, '10.2.2.10')).toBe(false);
    expect(childrenOf(right)).toBe(1);
  });

  it('shutdown closes it and the route goes with it', async () => {
    const { left } = await tunnelled();
    await reaches(left.host, '10.2.2.10');
    left.run('interface Tunnel1', 'shutdown', 'exit');
    expect(childrenOf(left)).toBe(0);
    expect(left.run('show route')).not.toContain('172.31.0');
    left.run('interface Tunnel1', 'no shutdown', 'exit');
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
  });

  it('no interface Tunnel1 removes it', async () => {
    const { left } = await tunnelled();
    left.run('no interface Tunnel1');
    expect([left.run('show running-config interface Tunnel1'), childrenOf(left)]).toEqual(['', 0]);
    expect(left.run('show running-config')).not.toContain('Tunnel1');
  });

  it('an IOS router with tunnel protection answers it', async () => {
    resetLab();
    const router = await iosPeer([...IOS_IKEV2_PROFILE, 'crypto ipsec profile VTI', 'set transform-set TS', 'set ikev2-profile PROF', 'set pfs group19', 'exit',
      'interface Tunnel1', 'ip address 172.31.0.2 255.255.255.252', 'tunnel source GigabitEthernet0/1', 'tunnel mode ipsec ipv4', 'tunnel destination 203.0.113.1', 'tunnel protection ipsec profile VTI', 'exit',
      'ip route 10.1.1.0 255.255.255.0 Tunnel1']);
    const { site } = await facing(router, OUTSIDE, 'GigabitEthernet0/0', vti(LEFT.peer, '172.31.0.1', LEFT.remote, '172.31.0.2'));
    const wire = sentOutside(site);
    expect(await reaches(site.host, '10.2.2.10', 3)).toBe(true);
    expect([inClear(wire, '10.2.2.10').length, sealed(wire).length > 0]).toEqual([0, true]);
  });
});

describe('the configuration survives', () => {
  it('a reload: the saved configuration keeps the keys although show hides them', async () => {
    const { left } = await pair(IKEV1(LEFT.peer), IKEV1(RIGHT.peer));
    left.run('write memory');
    expect(left.run('show startup-config')).toContain(' ikev1 pre-shared-key *****');
    left.run('end', 'reload');
    left.run('configure terminal');
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
  });

  it('an export and an import, with a tunnel interface', async () => {
    const { left } = await pair([...IKEV1(LEFT.peer), 'group-policy GP internal', 'crypto ipsec profile P', 'set ikev1 transform-set TS', 'exit',
      'interface Tunnel7', 'nameif seven', 'ip address 172.31.7.1 255.255.255.252', 'tunnel source interface outside', 'tunnel protection ipsec profile P', 'shutdown', 'exit'], []);
    const file = JSON.parse(JSON.stringify(exportTopology('lab', new Map<string, Equipment>([[left.fw.getId(), left.fw]]), [])));
    const back = await importTopology(file);
    expect(back.warnings ?? []).toEqual([]);
    const again = [...back.deviceInstances.values()][0] as unknown as AsaFirewall;
    const text = async (fw: AsaFirewall): Promise<string> => { await fw.executeCommand('enable'); return fw.executeCommand('more system:running-config'); };
    expect(await text(again)).toBe(await text(left.fw));
    expect(await text(again)).toContain(' ikev1 pre-shared-key Secret123');
  });

  it('renaming the outside interface keeps the map, IKE and the tunnel source on it', async () => {
    const { left } = await pair([...IKEV1(LEFT.peer), 'interface Tunnel7', 'nameif seven', 'tunnel source interface outside', 'exit'], IKEV1(RIGHT.peer));
    left.run(`interface ${OUTSIDE}`, 'nameif wan', 'exit');
    const text = left.run('show running-config');
    for (const line of ['crypto map CMAP interface wan', 'crypto ikev1 enable wan', ' tunnel source interface wan']) expect(text).toContain(line);
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
  });
});

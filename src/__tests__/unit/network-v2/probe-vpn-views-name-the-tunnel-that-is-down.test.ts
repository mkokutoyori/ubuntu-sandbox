/*
 * What the four gateways of the IPsec book say about a tunnel that is down. Lab: the checkpoint 02-fin-partie-2.json of the book.
 *
 * Measured before the fix: `show crypto session` was empty for a peer without SA and said DOWN while IKE was negotiating (Cisco IOS Security
 * Command Reference S to Z, Table 74: DOWN, DOWN-NEGOTIATING); a VRP ike peer offered and accepted every `ike proposal` instead of the one it names, and an
 * IKEv2 refusal was listed as v1; `get vpn ipsec stats tunnel` counted every selector up as soon as its tunnel was; the FortiGate VPN log named
 * the cookies of the previous SA (or none), announced the deletion of an SA that never existed and lost the quotes of an all-digit SPI;
 * a refused IKEv2 proposal or proof left nothing in the log of the responder; `nat outbound` translated nothing on VRP, which has no inside interface;
 * VRP's hmac-sha1-96 was no known hash;
 * what a router answered in TCP to a host behind a tunnel left in clear, and overflowed it once encrypted; iptables knew neither esp nor ah by name;
 * an ESP packet read back from a pcap and replayed was not seen as ESP by the gateway.
 *
 * Discriminated on 6d7fabfd1: 14 of 15 cases fall. The one that passes either way is the witness, the tunnel of the same lab that comes up.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resolve } from 'path';
import type { Equipment } from '@/network';
import { runTutorial } from '@/labs/tutorial/engine';
import { fortios, ios, linux, vrp } from '@/labs/tutorial/deviceSteps';
import { BOOK_OPENS_AT } from '@/labs/ipsecZeroToHero/plan';
import { openBookAt, openedLikeTheImportButton } from '../../support/tutorialBook';

const LAB = resolve(process.cwd(), 'tutoriels/ipsec-de-zero-a-heros/labs/02-fin-partie-2.json');

let devices: Map<string, Equipment>;

type Line = readonly [typeof ios, string, string, number?];

async function play(...lines: readonly Line[]): Promise<string[]> {
  const steps = lines.map(([kind, device, input, advanceMs], index) => kind(`s${index}`, device, input, [], { advanceMs: advanceMs ?? 1_000 }));
  return (await runTutorial(devices, steps)).records.map((record) => record.output);
}

const VPN_LOG = 'execute log filter reset\nexecute log filter category event\nexecute log filter field subtype vpn\nexecute log filter view-lines 100\nexecute log display';
const vpnLogFrom = (line: number): string => VPN_LOG.replace('execute log display', `execute log filter start-line ${line}\nexecute log display`);
const editPhaseOne = (name: string, setting: string): string => `config vpn ipsec phase1-interface\nedit "${name}"\n${setting}\nnext\nend`;

beforeEach(async () => {
  openBookAt(BOOK_OPENS_AT);
  devices = (await openedLikeTheImportButton(LAB)).devices;
});

describe('the views of a tunnel that is down', () => {
  it('witness: the lab is sound, Ancelin reaches Treval', async () => {
    const [ping] = await play([linux, 'PC-ANCELIN', 'ping -c 2 10.10.0.20']);
    expect(ping).toContain('2 received');
  });

  it('IOS lists a peer without SA as DOWN, with one flow per line of its crypto ACL', async () => {
    const [out] = await play([ios, 'R-KERMARIC', 'enable\nshow crypto session']);
    expect(out).toMatch(/Session status: DOWN\nPeer: 203\.0\.113\.14 port 500\n {2}IPSEC FLOW: permit ip 10\.20\.0\.0\/255\.255\.255\.0 10\.30\.0\.0\/255\.255\.255\.0\n {8}Active SAs: 0, origin: crypto map\n {2}IPSEC FLOW: permit ip 10\.21\.0\.0/);
  });

  it('IOS says DOWN-NEGOTIATING while phase 1 finds no answer, and shows the flow that is not up beside the one that is', async () => {
    const blocked = await play(
      [ios, 'R-KERMARIC', 'enable\nconfigure terminal\nip access-list extended F\npermit icmp any any\ndeny ip any any\ninterface GigabitEthernet0/0\nip access-group F in\nend'],
      [linux, 'PC-ANCELIN', 'true'], [linux, 'SRV-ERP', 'true'],
      [ios, 'R-KERMARIC', 'ping 10.30.0.10 source GigabitEthernet0/1'],
      [ios, 'R-KERMARIC', 'show crypto session'],
      [ios, 'R-KERMARIC', 'configure terminal\ninterface GigabitEthernet0/0\nno ip access-group F in\nend\nclear crypto session'],
      [ios, 'R-KERMARIC', 'ping 10.30.0.10 source GigabitEthernet0/1'],
      [ios, 'R-KERMARIC', 'show crypto session'],
    );
    expect(blocked[4]).toContain('Session status: DOWN-NEGOTIATING\nPeer: 203.0.113.14 port 500');
    expect(blocked[7]).toMatch(/UP-ACTIVE\nPeer: 203\.0\.113\.14[\s\S]*Active SAs: 2, origin: crypto map\n {2}IPSEC FLOW: permit ip 10\.21\.0\.0\/255\.255\.255\.0 10\.30\.0\.0\/255\.255\.255\.0\n {8}Active SAs: 0/);
  });

  it('a VRP peer offers only the ike proposal it names', async () => {
    const out = await play(
      [vrp, 'R-ANCELIN', 'system-view\nike proposal 5\nencryption-algorithm 3des\nauthentication-algorithm md5\ndh group2\nquit\nquit'],
      [linux, 'ECOUTE', 'tcpdump -i eth0 -n -w p.pcap udp port 500 &'],
      [linux, 'PC-ANCELIN', 'ping -c 1 10.20.0.10'],
      [linux, 'ECOUTE', 'kill %1\ntcpdump -n -v -c 1 -r p.pcap'],
    );
    expect(out[3]).toContain('transform=1');
    expect(out[3]).not.toContain('3des');
  });

  it('a VRP peer refuses in IKEv2 what only the proposal of another peer allows', async () => {
    const out = await play(
      [vrp, 'R-ANCELIN', 'system-view\nike proposal 30\nencryption-algorithm aes-128\nauthentication-algorithm sha2-512\nintegrity-algorithm hmac-sha2-512\ndh group14\nquit\nike peer TREVAL\nike-proposal 30\nquit\nike peer KERMARIC\nversion 2\nundo version 1\nike-proposal 20\nquit\nquit'],
      [linux, 'SRV-ERP', 'ping -c 1 10.30.0.10'], [linux, 'PC-ANCELIN', 'ping -c 1 10.10.0.20'],
    );
    expect(out.slice(1).map((text) => text.includes('1 received'))).toEqual([false, false]);
  });

  it('hmac-sha1-96 is SHA-1 for the negotiation and for the view', async () => {
    const out = await play(
      [fortios, 'FGT-TREVAL', editPhaseOne('VPN-ANCELIN', 'set proposal 3des-sha1\nset dhgrp 2')],
      [vrp, 'R-ANCELIN', 'system-view\nike proposal 20\nencryption-algorithm 3des\nauthentication-algorithm sha1\nintegrity-algorithm hmac-sha1-96\ndh group2\nquit\nquit\ndisplay ike proposal number 20'],
      [linux, 'PC-ANCELIN', 'ping -c 1 10.10.0.20'],
    );
    expect(out[1]).toMatch(/Authentication algorithm +: SHA1\n/);
    expect(out[2]).toContain('1 received');
  });

  it('the TCP a router answers through a tunnel is encrypted like its pings', async () => {
    const out = await play(
      [ios, 'R-KERMARIC', 'enable\nconfigure terminal\nip domain-name moulins.example\ncrypto key generate rsa modulus 2048\nline vty 0 4\ntransport input ssh\nend'],
      [linux, 'SRV-ERP', 'ping -c 1 10.20.0.1'], [linux, 'SRV-ERP', 'nc -z -v -w 3 10.20.0.1 22'],
    );
    expect(out[1]).toContain('1 received');
    expect(out[2]).toContain('succeeded');
  });

  it('a long answer of a router fits in its own tunnel', async () => {
    const out = await play(
      [vrp, 'R-ANCELIN', 'system-view\nrsa local-key-pair create\nstelnet server enable\naaa\nlocal-user gerant password irreversible-cipher Tamis-Fin-7719\nlocal-user gerant privilege level 15\nlocal-user gerant service-type ssh\nquit\nssh user gerant authentication-type password\nssh user gerant service-type stelnet\nuser-interface vty 0 4\nauthentication-mode aaa\nprotocol inbound ssh\nquit\nquit'],
      [fortios, 'FGT-TREVAL', 'config firewall policy\nedit 20\nset service "ALL"\nnext\nend'],
      [linux, 'SRV-ERP', 'timeout 20 sshpass -p Tamis-Fin-7719 ssh -o StrictHostKeyChecking=accept-new gerant@10.30.0.1 "display current-configuration" | wc -l'],
    );
    expect(Number(out[2])).toBeGreaterThan(60);
  }, 60_000);

  it('iptables knows the protocols of /etc/protocols by name', async () => {
    const [out] = await play([linux, 'GW-BREZAC', 'iptables -A INPUT -p esp -j ACCEPT\niptables -A INPUT -p zorglub -j ACCEPT\niptables -S INPUT']);
    expect(out).toContain('-A INPUT -p esp -j ACCEPT');
    expect(out).toContain('unknown protocol "zorglub"');
  });

  it('a refused IKEv2 negotiation is a v2 error on VRP, and the FortiGate that refused it logs it with the cookies of the attempt', async () => {
    const [history] = await play([fortios, 'FGT-TREVAL', VPN_LOG]);
    const earlier = Number(/(\d+) logs found/.exec(history)?.[1]);
    const out = await play(
      [fortios, 'FGT-TREVAL', editPhaseOne('VPN-ANCELIN', 'set proposal aes256-sha512')],
      [linux, 'PC-ANCELIN', 'ping -c 1 10.10.0.20'],
      [vrp, 'R-ANCELIN', 'display ike error-info\ndisplay ike sa'],
      [fortios, 'FGT-TREVAL', vpnLogFrom(earlier + 1)],
    );
    expect(out[2]).toMatch(/203\.0\.113\.2 +500 +phase1 proposal mismatch +v2 /);
    expect(out[2]).toMatch(/203\.0\.113\.2:500 +v2:1/);
    expect(out[3]).toMatch(/cookies="(?!0{16})[0-9a-f]{16}\/[0-9a-f]{16}".*reason="peer SA proposal not match local policy"/);
    expect(out[3]).not.toContain('delete_phase1_sa');
  });

  it('a wrong key presented to the FortiGate is an error of its log too', async () => {
    const out = await play(
      [vrp, 'R-ANCELIN', 'system-view\nike peer TREVAL\npre-shared-key cipher Autre-Cle\nquit\nquit'],
      [linux, 'PC-ANCELIN', 'ping -c 1 10.10.0.20'],
      [fortios, 'FGT-TREVAL', VPN_LOG],
    );
    expect(out[2]).toMatch(/logid="0101037124".*reason="probable preshared key mismatch"/);
  });

  it('the FortiGate counts the selectors that are up, not those of a tunnel that is up', async () => {
    const [, out] = await play([linux, 'SRV-ERP', 'ping -c 1 10.20.0.10'], [fortios, 'FGT-TREVAL', 'get vpn ipsec stats tunnel']);
    expect(out).toMatch(/selectors\n {2}total: 4\n {2}up: 1/);
  });

  it('the SPI of a VPN record is quoted whatever its digits', async () => {
    const out = await play(...Array.from({ length: 40 }, (): Line[] => [
      [linux, 'PC-ANCELIN', 'ping -c 1 10.10.0.20'], [fortios, 'FGT-TREVAL', 'diagnose vpn ike gateway clear name VPN-ANCELIN'],
    ]).flat(), [fortios, 'FGT-TREVAL', VPN_LOG.replace('100', '1000')]);
    expect(out[out.length - 1]).toContain('in_spi="');
    expect(out[out.length - 1]).not.toMatch(/(?:in|out)_spi=\d/);
  });

  it('VRP translates what leaves by the interface of nat outbound, and an ACL deny keeps the tunnel out of it', async () => {
    const nat = (acl: string, undo: string): string => `system-view\n${acl}\nquit\ninterface GigabitEthernet0/0/0\n${undo}nat outbound ${/\d{4}/.exec(acl)![0]}\nquit\nquit`;
    const out = await play(
      [vrp, 'R-ANCELIN', nat('acl number 2000\nrule 5 permit source 10.30.0.0 0.0.0.255', '')],
      [linux, 'PC-ANCELIN', 'ping -c 1 203.0.113.22'],
      [linux, 'PC-ANCELIN', 'ping -c 1 10.10.0.20'],
      [vrp, 'R-ANCELIN', nat('acl number 3999\nrule 5 deny ip source 10.30.0.0 0.0.0.255 destination 10.0.0.0 0.255.255.255\nrule 10 permit ip source 10.30.0.0 0.0.0.255', 'undo nat outbound 2000\n')],
      [vrp, 'R-ANCELIN', 'reset nat session all'],
      [linux, 'PC-ANCELIN', 'ping -c 1 203.0.113.22'],
      [linux, 'PC-ANCELIN', 'ping -c 1 10.10.0.20'],
    );
    expect(out.map((text) => text.includes('1 received'))).toEqual([false, true, false, false, false, true, true]);
  });

  it('a captured ESP packet replayed on the wire is counted as a replay and never delivered', async () => {
    const out = await play(
      [linux, 'ECOUTE', 'apt install -y tcpreplay\ntcpdump -i eth0 -n -w esp.pcap esp and dst host 203.0.113.14 &'],
      [linux, 'PC-ANCELIN', 'ping -c 3 10.20.0.10'],
      [linux, 'ECOUTE', 'kill %1\ntcpreplay -i eth0 esp.pcap'],
      [vrp, 'R-ANCELIN', 'display ipsec sa remote 203.0.113.10 | include Failure|decap'],
    );
    expect(out[2]).toContain('Actual: 3 packets (');
    expect(out[3]).toMatch(/Inpacket decap count +: 3[\s\S]*Authentication Failure: 0[\s\S]*Replay Failure: 3/);
  });
});

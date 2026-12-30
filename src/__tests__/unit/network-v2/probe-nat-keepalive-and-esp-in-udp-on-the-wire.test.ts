/*
 * Un portable derriere le NAT d'un hotel, avant correctif : `tcpdump` lisait l'ESP transporte dans UDP 4500 comme un message IKE vide
 * (« NONESP-encap: isakmp: »), et charon n'envoyait jamais de « keep alive », alors que son charon.conf annonce `keep_alive = 20s`.
 *
 * Autorites : tcpdump 4.99.1, print-isakmp.c, isakmp_rfc3948_print (« UDP-encap: », « isakmp-nat-keep-alive ») ; strongSwan 5.9.5,
 * src/libcharon/sa/ike_sa.c, send_keepalive (seulement derriere le NAT, seulement apres l'intervalle sans rien emettre, un octet 0xFF,
 * ligne « sending keep alive to %#H ») ; RFC 3948, sections 2.2, 2.3 et 4 (20 secondes par defaut, repris pour le client Windows).
 *
 * Ajoute ensuite : un pair qui repond sur le port 500 et se tait sur le 4500. charon abandonnait sans un mot et sans rien reemettre ;
 * il renvoie IKE_AUTH cinq fois (task_manager_v2.c, « retransmit %d of request with message ID %d », « giving up after %d retransmits »).
 *
 * Avant correctif (git stash), 4 cas tombent sur 6 ; passent dans les deux etats : le TEMOIN (le tunnel porte un ping) et
 * `keep_alive = 0`, qui n'attend aucun octet.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { restoreProductionDefaults } from '../../support/productionDefaults';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { buildMills } from '@/labs/ipsecZeroToHero/mills';
import { runTutorial } from '@/labs/tutorial/engine';
import type { TutorialStep } from '@/labs/tutorial/engine';

type Devices = Parameters<typeof runTutorial>[0];
let devices: Devices;

const type = async (device: string, kind: TutorialStep['kind'], input: string, advanceMs = 0): Promise<string> =>
  (await runTutorial(devices, [{ id: 's', device, kind, input, expects: [], advanceMs, ...(kind === 'shell' ? { user: 'root' } : {}) }])).records[0].output;

const FORTIGATE = `config system interface
edit "wan1"
set mode static
set ip 203.0.113.2 255.255.255.252
next
edit "port1"
set ip 10.10.0.1 255.255.255.0
next
end
config router static
edit 1
set gateway 203.0.113.1
set device "wan1"
next
end
config vpn ipsec phase1-interface
edit "N"
set type dynamic
set interface "wan1"
set ike-version 2
set peertype any
set net-device disable
set mode-cfg enable
set proposal aes256-sha256
set dhgrp 14
set psksecret "Biscotte-1111"
set ipv4-start-ip 10.99.0.10
set ipv4-end-ip 10.99.0.50
set ipv4-netmask 255.255.255.0
next
end
config vpn ipsec phase2-interface
edit "N2"
set phase1name "N"
set proposal aes256-sha256
set pfs disable
next
end
config firewall policy
edit 1
set srcintf "N"
set dstintf "port1"
set srcaddr "all"
set dstaddr "all"
set action accept
set schedule "always"
set service "ALL"
next
end`;

const LAPTOP = `apt install -y strongswan
cat > /etc/ipsec.conf <<'EOF'
conn moulins
    keyexchange=ikev2
    left=%defaultroute
    leftsourceip=%config
    right=203.0.113.2
    rightsubnet=10.10.0.0/24
    authby=secret
    ike=aes256-sha256-modp2048!
    esp=aes256-sha256!
    auto=add
EOF
echo '203.0.113.2 : PSK "Biscotte-1111"' >> /etc/ipsec.secrets`;

const listenThen = async (action: () => Promise<unknown>): Promise<string> => {
  await type('ECOUTE', 'shell', 'tcpdump -i eth0 -n -w /tmp/h.pcap host 203.0.113.6 &');
  await action();
  await type('ECOUTE', 'shell', 'kill %1; pkill tcpdump');
  return type('ECOUTE', 'shell', 'tcpdump -n -r /tmp/h.pcap');
};

beforeEach(async () => {
  __setDefaultScheduler(new VirtualTimeScheduler());
  restoreProductionDefaults();
  devices = (await buildMills()).devices as Devices;
  await type('FGT-TREVAL', 'fortios', FORTIGATE);
  await type('NOMADE-LNX', 'shell', LAPTOP);
}, 60_000);

const connect = (): Promise<string> => type('NOMADE-LNX', 'shell', 'ipsec restart\nipsec up moulins\nping -c 2 10.10.0.20');

describe('a laptop behind the NAT of a hotel', () => {
  it('WITNESS: its tunnel carries a ping', async () => {
    expect(await connect()).toContain('2 received');
  });

  it('its ESP is printed by tcpdump as ESP in UDP', async () => {
    const wire = await listenThen(connect);
    expect(wire).toMatch(/203\.0\.113\.6\.4500 > 203\.0\.113\.2\.4500: UDP-encap: ESP\(spi=0x[0-9a-f]{8},seq=0x1\), length 136$/m);
    expect(wire).not.toMatch(/isakmp:$/m);
  });

  it('after 20 seconds of silence it sends one byte, and says so in its journal', async () => {
    await connect();
    const wire = await listenThen(() => type('NOMADE-LNX', 'shell', 'true', 65_000));
    expect(wire.match(/203\.0\.113\.6\.4500 > 203\.0\.113\.2\.4500: isakmp-nat-keep-alive$/gm)).toHaveLength(3);
    expect(await type('NOMADE-LNX', 'shell', 'cat /var/log/syslog')).toContain('[IKE] sending keep alive to 203.0.113.2[4500]');
  });

  it('it does not while its own traffic keeps the mapping alive', async () => {
    await connect();
    const busy = await listenThen(() => type('NOMADE-LNX', 'shell', 'ping -c 60 10.10.0.20'));
    expect(busy).not.toContain('keep-alive');
    expect(await listenThen(() => type('NOMADE-LNX', 'shell', 'true', 25_000))).toContain('keep-alive');
  });

  it('keep_alive = 0 disables it', async () => {
    await type('NOMADE-LNX', 'shell', "sed -i 's/# keep_alive = 20s/keep_alive = 0/' /etc/strongswan.d/charon.conf");
    await connect();
    expect(await listenThen(() => type('NOMADE-LNX', 'shell', 'true', 65_000))).not.toContain('4500');
  });

  it('a filter on port 4500 leaves it repeating its second request, on the wire and in its trace', async () => {
    await type('BOX-HOTEL', 'ios', 'enable\nconfigure terminal\nip access-list extended F\ndeny udp any any eq 4500\npermit ip any any\nexit\ninterface GigabitEthernet0/1\nip access-group F in\nend');
    const said = await connect();
    expect(said).toContain('retransmit 5 of request with message ID 1\ngiving up after 5 retransmits');
    expect(await type('BOX-HOTEL', 'ios', 'show access-lists F')).toMatch(/eq non500-isakmp \(6 matches\)/);
  });
});

/*
 * Two people of the same company in the same hotel: two IKEv2/EAP clients behind one address-translating router, one FortiGate. Measured
 * before the fix: the FortiGate handed ESP carried in UDP 4500 to its IKE daemon, which ignored it (rx 0/0, "Request timed out" although
 * rasdial said connected); the last IKE_AUTH message repeated the certificate and, sized from the JSON of the certificate, exceeded the MTU
 * with DF set, so the client never saw it; the security associations being kept by address, the second client replaced the first; and the
 * organisation typed between quotes in `execute vpn certificate local generate` kept its quotes in the certificate.
 *
 * Authorities: RFC 3948 section 2.1 and 5.1 (a server tells clients of one NAT apart by their UDP port), RFC 7296 section 2.23 (move to 4500)
 * and 2.16 (after EAP the last message holds AUTH, no certificate).
 *
 * Discriminated on the previous commit: 3 of 4 fall; the witness (the hotel reaches the FortiGate in clear) passes either way.
 *
 * Added later: the last two cases. A NAT keepalive carries no IKE header, was attributed to the first client and moved its port, so its replies
 * went to the second one; the event log lost the user of a tunnel going down and ignored a refusal in IKE_AUTH. Only the event log case falls without the fix. The keepalive
 * case passes either way in this lab (non-regression): the defect was seen in the lab of the IPsec book, chapter 20, where the first client lost
 * its replies twenty seconds after the second one connected.
 *
 * Later still, all measured while writing chapters 19 and 20 of the book, with src/network of 526586c93: the four cases on the UDP source, the
 * reused port, the groups of a VPN user and `gateway clear` fall (the event log case then falls with them, its client having been replaced).
 * strongSwan 5.9.5, src/libcharon/sa/ikev2/tasks/child_create.c, gives "received INTERNAL_ADDRESS_FAILURE notify, no CHILD_SA built".
 *
 * The `diagnose vpn tunnel down` case came with the fix of 97c527bfc; on 2e1c72a50 the client stays connected and the case falls.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { restoreProductionDefaults } from '../../support/productionDefaults';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { buildMills } from '@/labs/ipsecZeroToHero/mills';
import { IdentityTable } from '@/network/devices/firewall/identity/IdentityTable';
import { runTutorial } from '@/labs/tutorial/engine';
import type { TutorialStep } from '@/labs/tutorial/engine';

const AUTHORITY = '/srv/tftp/moulins-ca.crt';

const GATEWAY = [
  'config system interface', 'edit "wan1"', 'set mode static', 'set ip 203.0.113.2 255.255.255.252', 'set allowaccess ping', 'next',
  'edit "port1"', 'set ip 10.10.0.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
  'config router static', 'edit 1', 'set gateway 203.0.113.1', 'set device "wan1"', 'next', 'end',
  'execute vpn certificate local generate rsa FGT-VPN 2048 203.0.113.2 FR Bretagne Treval "Les Moulins de Treval" Informatique',
  'execute vpn certificate local export tftp FGT-VPN csr FGT-VPN.csr 10.10.0.20',
];

const DIALUP = [
  'execute vpn certificate local import tftp FGT-VPN.crt 10.10.0.20',
  'config user local', 'edit "solene"', 'set type password', 'set passwd "Sarrasin2026!"', 'next',
  'edit "yannick"', 'set type password', 'set passwd "Froment2026!"', 'next', 'end',
  'config user group', 'edit "GRP-Nomades"', 'set member "solene" "yannick"', 'next', 'end',
  'config vpn ipsec phase1-interface', 'edit "VPN-NOMADES"', 'set type dynamic', 'set interface "wan1"', 'set ike-version 2',
  'set authmethod signature', 'set certificate "FGT-VPN"', 'set peertype any', 'set net-device disable', 'set mode-cfg enable',
  'set proposal aes256-sha256', 'set dhgrp 14', 'set eap enable', 'set eap-identity send-request', 'set authusrgrp "GRP-Nomades"',
  'set ipv4-start-ip 10.99.0.10', 'set ipv4-end-ip 10.99.0.50', 'set ipv4-netmask 255.255.255.0', 'set dpd on-idle', 'set dpd-retryinterval 20', 'next', 'end',
  'config vpn ipsec phase2-interface', 'edit "VPN-NOMADES-P2"', 'set phase1name "VPN-NOMADES"', 'set proposal aes256-sha256', 'set dhgrp 14', 'next', 'end',
  'config firewall policy', 'edit 31', 'set srcintf "VPN-NOMADES"', 'set dstintf "port1"', 'set srcaddr "all"', 'set dstaddr "all"',
  'set action accept', 'set schedule "always"', 'set service "ALL"', 'next', 'end',
];

const profile = (address: string): string[] => [
  `Add-VpnConnection -Name "Moulins" -ServerAddress "${address}" -TunnelType Ikev2 -AuthenticationMethod Eap -SplitTunneling`,
  'Add-VpnConnectionRoute -ConnectionName "Moulins" -DestinationPrefix 10.10.0.0/24',
  'Set-VpnConnectionIPsecConfiguration -ConnectionName "Moulins" -EncryptionMethod AES256 -IntegrityCheckMethod SHA256 -DHGroup Group14'
    + ' -CipherTransformConstants AES256 -AuthenticationTransformConstants SHA256128 -PfsGroup PFS2048 -Force',
];

type Devices = Parameters<typeof runTutorial>[0];
let devices: Devices;
const clock = new VirtualTimeScheduler();

async function type(device: string, kind: TutorialStep['kind'], lines: readonly string[]): Promise<string> {
  const step: TutorialStep = { id: 's', device, kind, input: lines.join('\n'), expects: [], ...(kind === 'shell' ? { user: 'root' } : {}) };
  return (await runTutorial(devices, [step])).records[0].output;
}

beforeAll(async () => {
  __setDefaultScheduler(clock);
  restoreProductionDefaults();
  devices = (await buildMills()).devices as Devices;
  await type('FGT-TREVAL', 'fortios', GATEWAY.slice(0, -2));
  await type('SRV-ERP', 'shell', [
    'apt install -y tftpd-hpa', "sed -i 's/--secure\"/--secure --create\"/' /etc/default/tftpd-hpa", 'mkdir -p /srv/tftp',
    'chown tftp:tftp /srv/tftp', 'systemctl restart tftpd-hpa',
    'openssl genrsa -out /root/ca.key 2048',
    `openssl req -x509 -new -key /root/ca.key -sha256 -days 3650 -subj "/C=FR/O=Les Moulins de Treval/CN=Moulins Root CA" -out ${AUTHORITY}`,
  ]);
  await type('FGT-TREVAL', 'fortios', GATEWAY.slice(-2));
  await type('SRV-ERP', 'shell', [
    `openssl x509 -req -in /srv/tftp/FGT-VPN.csr -CA ${AUTHORITY} -CAkey /root/ca.key -CAcreateserial -days 825 -sha256 -out /srv/tftp/FGT-VPN.crt`,
  ]);
  await type('FGT-TREVAL', 'fortios', DIALUP);
  const pem = await type('SRV-ERP', 'shell', [`cat ${AUTHORITY}`]);
  await type('NOMADE-WIN', 'powershell', [
    `Set-Content -Path C:\\ca.crt -Value "${pem.trim().split('\n').join('`n')}"`,
    'Import-Certificate -FilePath C:\\ca.crt -CertStoreLocation Cert:\\LocalMachine\\Root', ...profile('203.0.113.2'),
  ]);
}, 120_000);

beforeEach(() => __setDefaultScheduler(clock));

describe('IKEv2 clients behind the translating router of a hotel', () => {
  it('WITNESS: the hotel reaches the FortiGate in clear', async () => {
    expect(await type('NOMADE-WIN', 'powershell', ['ping -n 1 203.0.113.2'])).toContain('Reply from 203.0.113.2');
  });

  it('the certificate names the organisation without the quotes of the command line', async () => {
    expect(await type('SRV-ERP', 'shell', ['openssl x509 -in /srv/tftp/FGT-VPN.crt -noout -subject'])).toContain('O = Les Moulins de Treval,');
  });

  it('Windows connects and its traffic, ESP carried in UDP 4500, reaches the LAN of the FortiGate', async () => {
    expect(await type('NOMADE-WIN', 'powershell', ['rasdial Moulins solene Sarrasin2026!'])).toContain('Successfully connected to Moulins.');
    expect(await type('NOMADE-WIN', 'powershell', ['ping -n 2 10.10.0.10'])).toContain('Received = 2');
  });

  it('a second client of the same NAT gets its own association, told apart by its translated port, and the first keeps working', async () => {
    await type('NOMADE-LNX', 'shell', [
      'apt install -y strongswan',
      `cat > /etc/ipsec.d/cacerts/ca.crt <<'EOF'\n${(await type('SRV-ERP', 'shell', [`cat ${AUTHORITY}`])).trim()}\nEOF`,
      "cat >> /etc/ipsec.conf <<'EOF'\n\nconn moulins\n    keyexchange=ikev2\n    left=%defaultroute\n    leftsourceip=%config\n    leftauth=eap-mschapv2\n"
        + '    eap_identity=yannick\n    right=203.0.113.2\n    rightauth=pubkey\n    rightid=%any\n    rightsubnet=10.10.0.0/24\n    ike=aes256-sha256-modp2048!\n'
        + '    esp=aes256-sha256!\n    auto=add\nEOF',
      'echo \'yannick : EAP "Froment2026!"\' >> /etc/ipsec.secrets', 'ipsec restart',
    ]);
    expect(await type('NOMADE-LNX', 'shell', ['ipsec up moulins'])).toContain("connection 'moulins' established successfully");
    const gateways = await type('FGT-TREVAL', 'fortios', ['diagnose vpn ike gateway list']);
    expect(gateways).toContain('eap-user: solene');
    expect(gateways).toContain('eap-user: yannick');
    expect(gateways).toMatch(/-> 203\.0\.113\.6:4500$/m);
    expect(gateways).toMatch(/-> 203\.0\.113\.6:1024$/m);
    expect(await type('NOMADE-WIN', 'powershell', ['ping -n 2 10.10.0.10'])).toContain('Received = 2');
  });

  it('the NAT keepalive of the second client does not move the port of the first', async () => {
    const listings = await runTutorial(devices, Array.from({ length: 45 }, (_, second): TutorialStep => (
      { id: `s${second}`, device: 'FGT-TREVAL', kind: 'fortios', input: 'diagnose vpn ike gateway list', expects: [], advanceMs: 1000 })));
    for (const { output } of listings.records) expect(output).toMatch(/-> 203\.0\.113\.6:4500$/m);
    expect(await type('NOMADE-WIN', 'powershell', ['ping -n 2 10.10.0.10'])).toContain('Received = 2');
  });

  it('a UDP datagram of the Linux client takes the lent address and the tunnel', async () => {
    expect(await type('NOMADE-LNX', 'shell', ['ip route get 10.10.0.20'])).toContain('src 10.99.0.11 ');
    await type('SRV-ERP', 'shell', ['tcpdump -i eth0 -n -c 1 udp port 9999 > /root/udp.txt 2> /dev/null &']);
    await type('NOMADE-LNX', 'shell', ['echo farine | nc -u -w 1 10.10.0.20 9999']);
    expect(await type('SRV-ERP', 'shell', ['cat /root/udp.txt'])).toContain('10.99.0.11.');
  });

  it('a client that comes back once the router has reused its port does not take the place of the other one', async () => {
    await runTutorial(devices, [{ id: 'dinner', device: 'NOMADE-LNX', kind: 'shell', user: 'root', input: 'ipsec down moulins', expects: [], advanceMs: 400_000 }]);
    await type('FGT-TREVAL', 'fortios', ['config vpn ipsec phase1-interface', 'edit "VPN-NOMADES"', 'set ipv4-end-ip 10.99.0.10', 'next', 'end']);
    const refused = await type('NOMADE-LNX', 'shell', ['ipsec up moulins']);
    expect(refused).toContain('received INTERNAL_ADDRESS_FAILURE notify, no CHILD_SA built');
    expect(await type('NOMADE-WIN', 'powershell', ['ping -n 2 10.10.0.10'])).toContain('Received = 2');
  });

  it('a VPN user keeps its groups for as long as the tunnel, a firewall login only until the idle timeout', () => {
    let now = 0;
    const table = new IdentityTable({ now: () => now });
    table.bind({ address: '10.99.0.10', user: 'solene', source: 'local', groups: ['G'], timeoutSec: 86_400, livesWithTunnel: true });
    table.bind({ address: '10.10.0.10', user: 'maelle', source: 'local', groups: ['G'], timeoutSec: 300 });
    for (const address of ['10.99.0.10', '10.10.0.10']) table.touch(address, 'in', 60);
    now = 301_000;
    expect(['10.99.0.10', '10.10.0.10'].map((address) => table.isAuthenticatedFor(address, ['G']))).toEqual([true, false]);
  });

  it('the VPN event log names who left and records a refused password', async () => {
    await type('NOMADE-WIN', 'powershell', ['rasdial Moulins /disconnect', 'rasdial Moulins solene Mauvais']);
    const journal = await type('FGT-TREVAL', 'fortios', ['execute log filter category event', 'execute log filter field subtype vpn', 'execute log filter view-lines 200', 'execute log display']);
    expect(journal).toMatch(/action="tunnel-down".*user="solene".*assignip=10\.99\.0\.10/);
    expect(journal).toMatch(/status="negotiate_error"/);
  });

  it('gateway clear takes the instance name its own list prints and hangs up on that client', async () => {
    expect(await type('NOMADE-WIN', 'powershell', ['rasdial Moulins solene Sarrasin2026!'])).toContain('Successfully connected');
    const list = 'diagnose vpn ike gateway list name VPN-NOMADES';
    expect(await type('FGT-TREVAL', 'fortios', [list])).toContain('name: VPN-NOMADES_0');
    expect(await type('FGT-TREVAL', 'fortios', ['diagnose vpn ike gateway clear name VPN-NOMADES_0', list])).not.toMatch(/not found|eap-user/);
    expect(await type('NOMADE-WIN', 'powershell', ['rasdial', 'ping -n 1 10.10.0.10'])).toMatch(/No connections[\s\S]*Reply from 203\.0\.113\.5: Destination net unreachable/);
  });

  it('`diagnose vpn tunnel down` with the phase 1 of the roamers hangs up on the client that is connected', async () => {
    expect(await type('NOMADE-WIN', 'powershell', ['rasdial Moulins solene Sarrasin2026!'])).toContain('Successfully connected');
    const list = 'diagnose vpn ike gateway list name VPN-NOMADES';
    expect(await type('FGT-TREVAL', 'fortios', [list])).toContain('name: VPN-NOMADES_0');
    expect(await type('FGT-TREVAL', 'fortios', ['diagnose vpn tunnel down VPN-NOMADES', list])).not.toContain('VPN-NOMADES_0');
    expect(await type('NOMADE-WIN', 'powershell', ['rasdial'])).toContain('No connections');
  });
});

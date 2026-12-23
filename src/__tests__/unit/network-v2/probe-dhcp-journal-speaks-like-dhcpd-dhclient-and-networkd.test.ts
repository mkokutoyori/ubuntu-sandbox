/*
 * Ce que le journal d'un serveur isc-dhcp-server et de ses clients Linux dit
 * d'un echange DHCP.
 *
 * Mesure de depart : un serveur isc-dhcp-server, un poste qui lance
 * `dhclient eth0` et un poste dont le bail vient de systemd-networkd
 * (`dhcp4: true` de netplan, `networkctl renew eth0`). Les baux sont
 * accordes, et AUCUNE ligne n'arrive dans aucun journal : la projection qui
 * devait les ecrire filtrait les evenements DHCP sur l'identifiant de la
 * machine, que le moteur DHCP d'un hote Linux publie vide, et lisait un
 * champ `mac` que l'evenement n'a pas. Ses formes etaient d'ailleurs
 * inventees (« DHCPACK on x to y via pool z », « lease x on eth0 expired »,
 * « Address x already in use — declining lease »), et elle attribuait a
 * dhclient le bail que networkd avait pris. Le `dhcpd.conf` livre activait
 * `log-facility local7;`, que le paquet laisse en commentaire, et le
 * parseur acceptait cette directive sans l'appliquer.
 *
 * L'AUTORITE :
 *  - isc-dhcp 4.4.1 (github.com/isc-projects/dhcp, etiquette v4_4_1) :
 *    server/dhcp.c (dhcpdiscover, dhcprequest, dhcprelease, dhcpdecline,
 *    dhcpinform, dhcp_reply, nak_lease : « DHCPOFFER on %s to %s %s%s%svia
 *    %s », le nom du client entre parentheses, « (%sfound) »), server/db.c
 *    (db_printable), common/print.c (print_hw_addr), server/dhcpd.c
 *    (log-facility rouvre syslog sur la facilite nommee ; log_perror tombe a
 *    0 apres le demarrage sous -f), server/stables.c (les vingt facilites),
 *    common/parse.c (« unknown value »), client/dhclient.c (quiet par
 *    defaut : sans -v ni l'en-tete ni les lignes « Listening on » ne sont
 *    ecrites, les lignes du protocole vont toujours a syslog) ;
 *  - Ubuntu 22.04 isc-dhcp 4.4.1-2.3ubuntu2.4 (archive.ubuntu.com) :
 *    debian/patches/dhcp-improved-xid.patch, qui ajoute « (xid=0x%x) » aux
 *    lignes DHCPDISCOVER, DHCPREQUEST, DHCPACK, DHCPNAK, DHCPDECLINE et
 *    DHCPRELEASE de dhclient ; /etc/dhcp/dhcpd.conf du paquet
 *    isc-dhcp-server, ou `#log-facility local7;` est en commentaire ;
 *  - systemd-stable v249.11, src/network/networkd-dhcp4.c : « DHCPv4
 *    address %u.%u.%u.%u/%u via %u.%u.%u.%u » a l'acquisition seulement
 *    (announce est faux au renouvellement), « DHCP lease lost » a
 *    l'expiration.
 *
 * Discrimination (git stash push -- src/network) : 13 des 15 cas tombent
 * avant. Les 2 qui passent des deux cotes : le TEMOIN « les deux postes
 * obtiennent une adresse de la plage », qui prouve que le laboratoire est
 * sain, et « un bail pris par dhclient n'est pas annonce par networkd »,
 * NON-REGRESSION : avant, networkd n'annoncait aucun bail.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

let clock: VirtualTimeScheduler;

beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  Logger.reset();
});

const settle = async (): Promise<void> => { await new Promise(resolve => setTimeout(resolve, 0)); };

async function elapse(seconds: number): Promise<void> {
  clock.advance(seconds * 1000);
  await settle();
}

const SUBNET = 'default-lease-time 600;\nmax-lease-time 600;\nsubnet 192.168.60.0 netmask 255.255.255.0 {\n  range 192.168.60.100 192.168.60.150;\n  option routers 192.168.60.254;\n}\n';

async function writeConf(server: LinuxServer, body: string, redirection: '>' | '>>' = '>'): Promise<void> {
  await server.executeCommand(`printf '%b' ${JSON.stringify(body)} ${redirection} /etc/dhcp/dhcpd.conf`);
}

async function lab(conf = SUBNET, redirection: '>' | '>>' = '>') {
  const server = new LinuxServer('linux-server', 'SRV-DHCP', 0, 0);
  const viaDhclient = new LinuxPC('linux-pc', 'PC1', 0, 0);
  const viaNetworkd = new LinuxPC('linux-pc', 'PC2', 0, 0);
  const sw = new GenericSwitch('switch-generic', 'SW1');
  new Cable('c1').connect(server.getPorts()[0], sw.getPorts()[0]);
  new Cable('c2').connect(viaDhclient.getPorts()[0], sw.getPorts()[1]);
  new Cable('c3').connect(viaNetworkd.getPorts()[0], sw.getPorts()[2]);
  await server.executeCommand('sudo ip addr add 192.168.60.1/24 dev eth0');
  await server.executeCommand('sudo ip link set eth0 up');
  await writeConf(server, conf, redirection);
  await server.executeCommand('systemctl restart isc-dhcp-server');
  return { server, viaDhclient, viaNetworkd };
}

async function journal(host: LinuxServer | LinuxPC, identifier: string): Promise<string[]> {
  const text = await host.executeCommand(`sudo journalctl --no-pager -t ${identifier} -o cat`);
  return text.split('\n').filter(line => line !== '' && !line.startsWith('-- '));
}

const MAC_PC1 = /02:00:00:00:00:[0-9a-f]{2}/.source;

describe('isc-dhcp-server writes server/dhcp.c lines', () => {
  it('a DORA is four lines, the client named from its host-name option once the lease carries it', async () => {
    const { server, viaDhclient } = await lab();
    await viaDhclient.executeCommand('sudo dhclient eth0');

    const lines = await journal(server, 'dhcpd');

    expect(lines).toEqual(expect.arrayContaining([
      expect.stringMatching(new RegExp(`^DHCPDISCOVER from ${MAC_PC1} via eth0$`)),
      expect.stringMatching(new RegExp(`^DHCPOFFER on 192\\.168\\.60\\.\\d+ to ${MAC_PC1} \\(PC1\\) via eth0$`)),
      expect.stringMatching(new RegExp(`^DHCPREQUEST for 192\\.168\\.60\\.\\d+ \\(192\\.168\\.60\\.1\\) from ${MAC_PC1} \\(PC1\\) via eth0$`)),
      expect.stringMatching(new RegExp(`^DHCPACK on 192\\.168\\.60\\.\\d+ to ${MAC_PC1} \\(PC1\\) via eth0$`)),
    ]));
  });

  it('a release names the lease it found', async () => {
    const { server, viaDhclient } = await lab();
    await viaDhclient.executeCommand('sudo dhclient eth0');
    await viaDhclient.executeCommand('sudo dhclient -r eth0');

    expect(await journal(server, 'dhcpd')).toEqual(expect.arrayContaining([
      expect.stringMatching(new RegExp(`^DHCPRELEASE of 192\\.168\\.60\\.\\d+ from ${MAC_PC1} \\(PC1\\) via eth0 \\(found\\)$`)),
    ]));
  });

  it('an authoritative server renumbered away NAKs the old address with the reason on the request line', async () => {
    const { server, viaDhclient } = await lab();
    await viaDhclient.executeCommand('sudo dhclient eth0');
    await server.executeCommand('sudo ip addr del 192.168.60.1/24 dev eth0');
    await server.executeCommand('sudo ip addr add 10.9.9.1/24 dev eth0');
    await writeConf(server, `authoritative;\n${SUBNET.replace(/192\.168\.60/g, '10.9.9')}`);
    await server.executeCommand('systemctl restart isc-dhcp-server');
    const before = (await journal(server, 'dhcpd')).length;

    await viaDhclient.executeCommand('sudo dhclient eth0');
    const served = (await journal(server, 'dhcpd')).slice(before);
    const heard = await journal(viaDhclient, 'dhclient');

    expect(served.slice(0, 3)).toEqual([
      expect.stringMatching(new RegExp(`^DHCPREQUEST for 192\\.168\\.60\\.\\d+ from ${MAC_PC1} via eth0: wrong network\\.$`)),
      expect.stringMatching(new RegExp(`^DHCPNAK on 192\\.168\\.60\\.\\d+ to ${MAC_PC1} via eth0$`)),
      expect.stringMatching(new RegExp(`^DHCPDISCOVER from ${MAC_PC1} via eth0$`)),
    ]);
    expect(heard).toEqual(expect.arrayContaining([expect.stringMatching(/^DHCPNAK from 10\.9\.9\.1 \(xid=0x[0-9a-f]+\)$/)]));
    expect(viaDhclient.getPorts()[0].getIPAddress()?.toString()).toMatch(/^10\.9\.9\.1[0-4]\d$/);
  });

  it('a discover the range cannot serve is an error naming the shared network', async () => {
    const { server, viaDhclient, viaNetworkd } = await lab(SUBNET.replace('192.168.60.150', '192.168.60.100'));
    await viaDhclient.executeCommand('sudo dhclient eth0');
    await viaNetworkd.executeCommand('sudo networkctl renew eth0');
    const verbose = await server.executeCommand('sudo journalctl --no-pager -t dhcpd -o verbose');

    expect(viaDhclient.getPorts()[0].getIPAddress()?.toString()).toBe('192.168.60.100');
    expect(verbose).toMatch(new RegExp(`PRIORITY=3\\n(?:.*\\n)*?\\s*MESSAGE=DHCPDISCOVER from ${MAC_PC1} via eth0: network 192\\.168\\.60\\.0/24: no free leases\\n`));
  });

  it('the shipped dhcpd.conf leaves log-facility commented, so dhcpd logs to daemon', async () => {
    const { server, viaDhclient } = await lab(SUBNET, '>>');
    expect(await server.executeCommand('grep -n "log-facility" /etc/dhcp/dhcpd.conf')).toMatch(/^\d+:#log-facility local7;$/m);

    await viaDhclient.executeCommand('sudo dhclient eth0');
    const verbose = await server.executeCommand('sudo journalctl --no-pager -t dhcpd -o verbose');

    expect(verbose).toContain('MESSAGE=DHCPDISCOVER from');
    expect(verbose).toMatch(/SYSLOG_FACILITY=3\n/);
    expect(verbose).not.toMatch(/SYSLOG_FACILITY=(?!3\n)\d+/);
  });

  it('`log-facility local7;` moves every dhcpd line to local7', async () => {
    const { server, viaDhclient } = await lab(`log-facility local7;\n${SUBNET}`);
    await viaDhclient.executeCommand('sudo dhclient eth0');
    const verbose = await server.executeCommand('sudo journalctl --no-pager -t dhcpd -o verbose');

    expect(verbose).toContain('MESSAGE=DHCPACK on');
    expect(verbose).toMatch(/SYSLOG_FACILITY=23\n/);
    expect(verbose).not.toMatch(/SYSLOG_FACILITY=3\n/);
  });

  it('a facility syslog does not know is refused in parse.c words', async () => {
    const server = new LinuxServer('linux-server', 'SRV-DHCP', 0, 0);
    await writeConf(server, `log-facility local9;\n${SUBNET}`);

    const check = await server.executeCommand('sudo dhcpd -t');

    expect(check).toContain('/etc/dhcp/dhcpd.conf line 1: unknown value');
    expect(check).toContain('Configuration file errors encountered -- exiting');
  });
});

describe('dhclient logs its protocol lines to syslog, quiet or not', () => {
  it('without -v the screen stays silent and the journal holds the exchange under the dhclient process', async () => {
    const { viaDhclient } = await lab();

    const screen = await viaDhclient.executeCommand('sudo dhclient eth0');
    const pid = (await viaDhclient.executeCommand('pgrep -x dhclient')).trim();
    const lines = await viaDhclient.executeCommand('sudo journalctl --no-pager -t dhclient -o short');

    expect(screen).toBe('');
    expect(pid).toMatch(/^\d+$/);
    expect(lines).toMatch(new RegExp(`dhclient\\[${pid}\\]: DHCPDISCOVER on eth0 to 255\\.255\\.255\\.255 port 67 interval 3 \\(xid=0x[0-9a-f]+\\)`));
    expect(lines).toMatch(/dhclient\[\d+\]: DHCPOFFER of 192\.168\.60\.\d+ from 192\.168\.60\.1$/m);
    expect(lines).toMatch(/dhclient\[\d+\]: DHCPREQUEST for 192\.168\.60\.\d+ on eth0 to 255\.255\.255\.255 port 67 \(xid=0x[0-9a-f]+\)$/m);
    expect(lines).toMatch(/dhclient\[\d+\]: DHCPACK of 192\.168\.60\.\d+ from 192\.168\.60\.1 \(xid=0x[0-9a-f]+\)$/m);
    expect(lines).toMatch(/dhclient\[\d+\]: bound to 192\.168\.60\.\d+ -- renewal in \d+ seconds\.$/m);
    expect(lines).not.toContain('Internet Systems Consortium');
  });

  it('with -v the banner is logged too', async () => {
    const { viaDhclient } = await lab();
    await viaDhclient.executeCommand('sudo dhclient -v eth0');

    const lines = await journal(viaDhclient, 'dhclient');

    expect(lines.slice(0, 4)).toEqual([
      'Internet Systems Consortium DHCP Client 4.4.1',
      'Copyright 2004-2018 Internet Systems Consortium.',
      'All rights reserved.',
      'For info, please visit https://www.isc.org/software/dhcp/',
    ]);
    expect(lines).toContain('Sending on   Socket/fallback');
  });

  it('a renewal at T1 is a unicast DHCPREQUEST to the server, its ACK and the new deadline', async () => {
    const { viaDhclient } = await lab();
    await viaDhclient.executeCommand('sudo dhclient eth0');
    const before = (await journal(viaDhclient, 'dhclient')).length;

    await elapse(301);
    const renewal = (await journal(viaDhclient, 'dhclient')).slice(before);

    expect(renewal).toEqual([
      expect.stringMatching(/^DHCPREQUEST for 192\.168\.60\.\d+ on eth0 to 192\.168\.60\.1 port 67 \(xid=0x[0-9a-f]+\)$/),
      expect.stringMatching(/^DHCPACK of 192\.168\.60\.\d+ from 192\.168\.60\.1 \(xid=0x[0-9a-f]+\)$/),
      expect.stringMatching(/^bound to 192\.168\.60\.\d+ -- renewal in \d+ seconds\.$/),
    ]);
  });

  it('a release is logged by dhclient', async () => {
    const { viaDhclient } = await lab();
    await viaDhclient.executeCommand('sudo dhclient eth0');
    await viaDhclient.executeCommand('sudo dhclient -r eth0');

    expect(await journal(viaDhclient, 'dhclient')).toEqual(expect.arrayContaining([
      expect.stringMatching(/^DHCPRELEASE of 192\.168\.60\.\d+ on eth0 to 192\.168\.60\.1 port 67 \(xid=0x[0-9a-f]+\)$/),
    ]));
  });

  it('a lease dhclient took is not announced by networkd', async () => {
    const { viaDhclient } = await lab();
    await viaDhclient.executeCommand('sudo dhclient eth0');

    expect((await journal(viaDhclient, 'systemd-networkd')).filter(line => line.includes('DHCP'))).toEqual([]);
  });
});

describe('systemd-networkd announces the lease it acquired', () => {
  it('acquisition is one networkd-dhcp4.c line, and dhclient says nothing', async () => {
    const { viaNetworkd } = await lab();
    await viaNetworkd.executeCommand('sudo networkctl renew eth0');

    expect(await journal(viaNetworkd, 'systemd-networkd')).toContain(
      `eth0: DHCPv4 address ${viaNetworkd.getPorts()[0].getIPAddress()}/24 via 192.168.60.254`);
    expect(await journal(viaNetworkd, 'dhclient')).toEqual([]);
  });

  it('a lease that expires with its server gone is lost', async () => {
    const { server, viaNetworkd } = await lab();
    await viaNetworkd.executeCommand('sudo networkctl renew eth0');
    await server.executeCommand('systemctl stop isc-dhcp-server');

    await elapse(601);

    expect(await journal(viaNetworkd, 'systemd-networkd')).toContain('eth0: DHCP lease lost');
  });

  it('both hosts take an address from the range', async () => {
    const { viaDhclient, viaNetworkd } = await lab();
    await viaDhclient.executeCommand('sudo dhclient eth0');
    await viaNetworkd.executeCommand('sudo networkctl renew eth0');

    expect(viaDhclient.getPorts()[0].getIPAddress()?.toString()).toMatch(/^192\.168\.60\.1[0-4]\d$/);
    expect(viaNetworkd.getPorts()[0].getIPAddress()?.toString()).toMatch(/^192\.168\.60\.1[0-4]\d$/);
  });
});

/**
 * `-m length` et `-m time` : deux correspondances que le vrai iptables accepte et que le moteur peut DECIDER avec les faits qu'il a deja
 * (la taille du paquet IP, l'horloge de simulation), donc qu'il decide au lieu de les ranger sans effet (iptables 1.8.7 libxt_length.c,
 * libxt_time.c ; noyau xt_length : `(skb->len >= min && skb->len <= max) ^ invert`, xt_time : fenetre horaire, jours de semaine et du mois).
 *
 * Mesure de depart : `length` etait acceptee mais ne correspondait a rien (une regle `-m length ... -j DROP` ne jetait rien) et `time`
 * etait refusee. Les attendus de `-L` sont les `*_print` de la source (« length ! 100:200 », « TIME from 09:00:00 to 17:00:00 UTC »).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import type { LinuxIptablesManager, PacketInfo } from '@/network/devices/linux/LinuxIptablesManager';

interface Firewalled { executor: { iptables: LinuxIptablesManager } }

const packet = (extra: Partial<PacketInfo> = {}): PacketInfo => ({
  direction: 'in', protocol: 6, srcIP: '10.0.0.2', dstIP: '10.0.0.1', srcPort: 40000, dstPort: 80, iface: 'eth0', ipPacketBytes: 60, ...extra,
});

async function verdict(rule: string, facts: PacketInfo): Promise<string> {
  const host = new LinuxPC('H', 0, 0);
  const answer = await host.executeCommand(`sudo iptables -A INPUT ${rule}`);
  expect(answer, rule).toBe('');
  return (host as unknown as Firewalled).executor.iptables.filterPacket(facts);
}

async function listed(rule: string): Promise<string> {
  const host = new LinuxPC('H', 0, 0);
  await host.executeCommand(`sudo iptables -A INPUT ${rule}`);
  return (await host.executeCommand('sudo iptables -L INPUT -n')).split('\n')[2].slice(60).trim();
}

describe('-m length', () => {
  it('une plage : dedans la regle correspond, dehors elle ne correspond pas', async () => {
    expect(await verdict('-m length --length 100:200 -j DROP', packet({ ipPacketBytes: 150 }))).toBe('drop');
    expect(await verdict('-m length --length 100:200 -j DROP', packet({ ipPacketBytes: 99 }))).toBe('accept');
    expect(await verdict('-m length --length 100:200 -j DROP', packet({ ipPacketBytes: 201 }))).toBe('accept');
  });

  it('une valeur seule est une egalite', async () => {
    expect(await verdict('-m length --length 60 -j DROP', packet())).toBe('drop');
    expect(await verdict('-m length --length 61 -j DROP', packet())).toBe('accept');
  });

  it('le « ! » inverse', async () => {
    expect(await verdict('-m length ! --length 100:200 -j DROP', packet({ ipPacketBytes: 150 }))).toBe('accept');
    expect(await verdict('-m length ! --length 100:200 -j DROP', packet({ ipPacketBytes: 50 }))).toBe('drop');
  });

  it('se liste comme length_print', async () => {
    expect(await listed('-m length --length 100:200 -j DROP')).toBe('length 100:200');
    expect(await listed('-m length ! --length 60 -j DROP')).toBe('length !60');
  });
});

describe('-m ttl (libipt_ttl.c, ipt_ttl.c : eq, ne, lt, gt sur le TTL du paquet)', () => {
  it('--ttl-eq, --ttl-gt et --ttl-lt', async () => {
    expect(await verdict('-m ttl --ttl-eq 64 -j DROP', packet({ ttl: 64 }))).toBe('drop');
    expect(await verdict('-m ttl --ttl-eq 64 -j DROP', packet({ ttl: 63 }))).toBe('accept');
    expect(await verdict('-m ttl --ttl-gt 10 -j DROP', packet({ ttl: 11 }))).toBe('drop');
    expect(await verdict('-m ttl --ttl-gt 10 -j DROP', packet({ ttl: 10 }))).toBe('accept');
    expect(await verdict('-m ttl --ttl-lt 10 -j DROP', packet({ ttl: 9 }))).toBe('drop');
    expect(await verdict('-m ttl --ttl-lt 10 -j DROP', packet({ ttl: 10 }))).toBe('accept');
  });

  it('« ! --ttl-eq » est « different de »', async () => {
    expect(await verdict('-m ttl ! --ttl-eq 64 -j DROP', packet({ ttl: 63 }))).toBe('drop');
    expect(await verdict('-m ttl ! --ttl-eq 64 -j DROP', packet({ ttl: 64 }))).toBe('accept');
  });

  it('sans le fait « ttl », la regle ne correspond pas (echec ferme)', async () => {
    expect(await verdict('-m ttl --ttl-eq 64 -j DROP', packet())).toBe('accept');
  });
});

describe('le TTL d\'un vrai paquet recu arrive a la regle', () => {
  async function pingWith(rule: string): Promise<string> {
    const srv = new LinuxServer('linux-server', 'SRV');
    const cli = new LinuxServer('linux-server', 'CLI');
    const sw = new CiscoSwitch('switch-cisco', 'SW', 4);
    srv.powerOn();
    cli.powerOn();
    new Cable('a').connect(srv.getPort('eth0')!, sw.getPort('FastEthernet0/1')!);
    new Cable('b').connect(cli.getPort('eth0')!, sw.getPort('FastEthernet0/2')!);
    srv.getPort('eth0')!.configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
    cli.getPort('eth0')!.configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
    await srv.executeCommand(`iptables -A INPUT ${rule}`);
    return cli.executeCommand('ping -c 1 -W 1 10.0.0.2');
  }

  it('TTL 64 de l\'emetteur : la regle sur 64 jette l\'echo, celle sur 63 le laisse passer', async () => {
    expect(await pingWith('-p icmp -m ttl --ttl-eq 64 -j DROP')).toContain('100% packet loss');
    expect(await pingWith('-p icmp -m ttl --ttl-eq 63 -j DROP')).toMatch(/(?<![0-9])0% packet loss/);
  });
});

describe('-m addrtype (xt_addrtype : le type de la route de l\'adresse, exclusif)', () => {
  it('--dst-type et --src-type lisent le type fourni avec le paquet', async () => {
    expect(await verdict('-m addrtype --dst-type LOCAL -j DROP', packet({ dstAddrType: 'LOCAL' }))).toBe('drop');
    expect(await verdict('-m addrtype --dst-type LOCAL -j DROP', packet({ dstAddrType: 'UNICAST' }))).toBe('accept');
    expect(await verdict('-m addrtype --dst-type BROADCAST,MULTICAST -j DROP', packet({ dstAddrType: 'MULTICAST' }))).toBe('drop');
    expect(await verdict('-m addrtype --src-type UNICAST -j DROP', packet({ srcAddrType: 'UNICAST' }))).toBe('drop');
  });

  it('« ! » inverse, et sans le fait la regle ne correspond pas', async () => {
    expect(await verdict('-m addrtype ! --dst-type LOCAL -j DROP', packet({ dstAddrType: 'UNICAST' }))).toBe('drop');
    expect(await verdict('-m addrtype --dst-type LOCAL -j DROP', packet())).toBe('accept');
  });

  it('un vrai paquet : l\'echo vers une adresse de la machine est LOCAL, vers une autre non', async () => {
    const srv = new LinuxServer('linux-server', 'SRV');
    const cli = new LinuxServer('linux-server', 'CLI');
    const sw = new CiscoSwitch('switch-cisco', 'SW', 4);
    srv.powerOn();
    cli.powerOn();
    new Cable('a').connect(srv.getPort('eth0')!, sw.getPort('FastEthernet0/1')!);
    new Cable('b').connect(cli.getPort('eth0')!, sw.getPort('FastEthernet0/2')!);
    srv.getPort('eth0')!.configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
    cli.getPort('eth0')!.configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
    await srv.executeCommand('iptables -A INPUT -p icmp -m addrtype --dst-type LOCAL -j DROP');
    expect(await cli.executeCommand('ping -c 1 -W 1 10.0.0.2')).toContain('100% packet loss');
    await srv.executeCommand('iptables -F');
    await srv.executeCommand('iptables -A INPUT -p icmp -m addrtype --dst-type UNICAST -j DROP');
    expect(await cli.executeCommand('ping -c 1 -W 1 10.0.0.2')).toMatch(/(?<![0-9])0% packet loss/);
  });
});

describe('-m connlimit (xt_connlimit : connexions suivies par adresse masquee, la connexion courante comptee si elle est nouvelle)', () => {
  const syn = (port: number, src = '10.0.0.2'): PacketInfo => packet({ srcIP: src, srcPort: port, dstPort: 22, tcpFlags: 0x02, ipPacketBytes: 60 });

  async function limited(rule: string, sources: Array<[string, number]>, probe: PacketInfo): Promise<string> {
    const host = new LinuxPC('H', 0, 0);
    expect(await host.executeCommand(`sudo iptables -A INPUT ${rule}`)).toBe('');
    const manager = (host as unknown as Firewalled).executor.iptables;
    for (const [src, port] of sources) manager.filterPacket(syn(port, src), {});
    return manager.filterPacket(probe, {});
  }

  async function limitedWithDefaultDrop(rule: string, sources: Array<[string, number]>, probe: PacketInfo): Promise<string> {
    const host = new LinuxPC('H', 0, 0);
    expect(await host.executeCommand(`sudo iptables -A INPUT ${rule}`)).toBe('');
    const manager = (host as unknown as Firewalled).executor.iptables;
    for (const [src, port] of sources) manager.filterPacket(syn(port, src), {});
    await host.executeCommand('sudo iptables -P INPUT DROP');
    return manager.filterPacket(probe, {});
  }

  it('au-dela de la limite la regle correspond', async () => {
    const rule = '-p tcp --dport 22 -m connlimit --connlimit-above 2 -j DROP';
    const two: Array<[string, number]> = [['10.0.0.2', 40001], ['10.0.0.2', 40002]];
    expect(await limited(rule, two, syn(40003))).toBe('drop');
    expect(await limited(rule, two.slice(0, 1), syn(40003))).toBe('accept');
  });

  it('--connlimit-upto est « ! --connlimit-above »', async () => {
    const two: Array<[string, number]> = [['10.0.0.2', 40001], ['10.0.0.2', 40002]];
    expect(await limitedWithDefaultDrop('-p tcp -m connlimit --connlimit-upto 2 -j ACCEPT', two, syn(40003))).toBe('drop');
    expect(await limitedWithDefaultDrop('-p tcp -m connlimit --connlimit-upto 2 -j ACCEPT', two.slice(0, 1), syn(40003))).toBe('accept');
    expect(await limitedWithDefaultDrop('-p tcp -m connlimit ! --connlimit-above 5 -j ACCEPT', two, syn(40003))).toBe('accept');
  });

  it('chaque adresse a son compteur, sauf sous un masque qui les regroupe', async () => {
    const others: Array<[string, number]> = [['10.0.0.3', 40001], ['10.0.0.4', 40002]];
    expect(await limited('-p tcp -m connlimit --connlimit-above 2 -j DROP', others, syn(40003))).toBe('accept');
    expect(await limited('-p tcp -m connlimit --connlimit-above 2 --connlimit-mask 24 -j DROP', others, syn(40003))).toBe('drop');
  });

  it('se liste comme connlimit_print4', async () => {
    const host = new LinuxPC('H', 0, 0);
    await host.executeCommand('sudo iptables -A INPUT -p tcp -m connlimit --connlimit-above 10 --connlimit-mask 24 -j DROP');
    await host.executeCommand('sudo iptables -A INPUT -p tcp -m connlimit --connlimit-upto 3 --connlimit-daddr -j DROP');
    const lines = (await host.executeCommand('sudo iptables -L INPUT -n')).split('\n');
    expect(lines[2]).toContain('#conn src/24 > 10');
    expect(lines[3]).toContain('#conn dst/32 <= 3');
  });

  it('une regle sans --connlimit-above ni --connlimit-upto est refusee', async () => {
    const host = new LinuxPC('H', 0, 0);
    expect(await host.executeCommand('sudo iptables -A INPUT -p tcp -m connlimit -j DROP'))
      .toContain('You must specify "--connlimit-above" or "--connlimit-upto".');
  });
});

describe('-m dscp et -m tos (xt_dscp : (tos >> 2) == dscp ; xt_tos : (tos & masque) == valeur)', () => {
  it('--dscp, --dscp-class et le « ! »', async () => {
    expect(await verdict('-m dscp --dscp 46 -j DROP', packet({ tos: 46 << 2 }))).toBe('drop');
    expect(await verdict('-m dscp --dscp 46 -j DROP', packet({ tos: 10 << 2 }))).toBe('accept');
    expect(await verdict('-m dscp --dscp-class EF -j DROP', packet({ tos: 0xb8 }))).toBe('drop');
    expect(await verdict('-m dscp ! --dscp 0 -j DROP', packet({ tos: 0xb8 }))).toBe('drop');
  });

  it('--tos valeur[/masque] et symboles', async () => {
    expect(await verdict('-m tos --tos 0x10 -j DROP', packet({ tos: 0x10 }))).toBe('drop');
    expect(await verdict('-m tos --tos 0x10 -j DROP', packet({ tos: 0x08 }))).toBe('accept');
    expect(await verdict('-m tos --tos 0x10/0x30 -j DROP', packet({ tos: 0x1f }))).toBe('drop');
    expect(await verdict('-m tos --tos Minimize-Delay -j DROP', packet({ tos: 0x10 }))).toBe('drop');
    expect(await verdict('-m tos ! --tos 0x10 -j DROP', packet({ tos: 0x08 }))).toBe('drop');
  });

  it('sans le fait « tos » la regle ne correspond pas', async () => {
    expect(await verdict('-m dscp --dscp 0 -j DROP', packet())).toBe('accept');
  });

  it('se listent comme dscp_print et tos_mt_print', async () => {
    expect(await listed('-m dscp --dscp 46 -j DROP')).toBe('DSCP match 0x2e');
    expect(await listed('-m dscp ! --dscp-class CS3 -j DROP')).toBe('DSCP match !0x18');
    expect(await listed('-m tos --tos 0x10/0x30 -j DROP')).toBe('tos match0x10/0x30');
  });

  it('valeurs refusees dans les mots de la source', async () => {
    const host = new LinuxPC('H', 0, 0);
    expect(await host.executeCommand('sudo iptables -A INPUT -m dscp --dscp 64 -j DROP'))
      .toContain('dscp: bad value for option "--dscp", or out of range (0-63).');
    expect(await host.executeCommand('sudo iptables -A INPUT -m dscp --dscp-class ZZ -j DROP'))
      .toContain("Invalid DSCP value `ZZ'");
    expect(await host.executeCommand('sudo iptables -A INPUT -m tos --tos Nope -j DROP'))
      .toContain('Symbolic name "Nope" is unknown');
  });
});

describe('-m tcpmss (xt_tcpmss : le MSS annonce dans le SYN ; sans option MSS le resultat est « invert »)', () => {
  it('une valeur, une plage, et le « ! »', async () => {
    expect(await verdict('-p tcp -m tcpmss --mss 1460 -j DROP', packet({ tcpMss: 1460 }))).toBe('drop');
    expect(await verdict('-p tcp -m tcpmss --mss 1460 -j DROP', packet({ tcpMss: 1400 }))).toBe('accept');
    expect(await verdict('-p tcp -m tcpmss --mss 1400:1500 -j DROP', packet({ tcpMss: 1460 }))).toBe('drop');
    expect(await verdict('-p tcp -m tcpmss ! --mss 1400:1500 -j DROP', packet({ tcpMss: 1200 }))).toBe('drop');
  });

  it('sans option MSS dans le paquet, seule la forme inversee correspond', async () => {
    expect(await verdict('-p tcp -m tcpmss --mss 1460 -j DROP', packet())).toBe('accept');
    expect(await verdict('-p tcp -m tcpmss ! --mss 1460 -j DROP', packet())).toBe('drop');
  });

  it('se liste comme tcpmss_print, une plage inversee est refusee', async () => {
    expect(await listed('-p tcp -m tcpmss --mss 1400:1500 -j DROP')).toBe('tcpmss match 1400:1500');
    expect(await listed('-p tcp -m tcpmss ! --mss 1460 -j DROP')).toBe('tcpmss match !1460');
    const host = new LinuxPC('H', 0, 0);
    expect(await host.executeCommand('sudo iptables -A INPUT -p tcp -m tcpmss --mss 1500:1400 -j DROP')).toContain('tcpmss: invalid range given');
  });

  it('le MSS d\'un vrai SYN arrive a la regle', async () => {
    const srv = new LinuxServer('linux-server', 'SRV');
    const cli = new LinuxServer('linux-server', 'CLI');
    const sw = new CiscoSwitch('switch-cisco', 'SW', 4);
    srv.powerOn();
    cli.powerOn();
    new Cable('a').connect(srv.getPort('eth0')!, sw.getPort('FastEthernet0/1')!);
    new Cable('b').connect(cli.getPort('eth0')!, sw.getPort('FastEthernet0/2')!);
    srv.getPort('eth0')!.configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
    cli.getPort('eth0')!.configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
    await srv.executeCommand('iptables -A INPUT -p tcp --syn -m tcpmss --mss 1459 -j DROP');
    expect(await cli.executeCommand('nc -zv -w 1 10.0.0.2 22 2>&1')).toMatch(/succeeded|open/i);
    await srv.executeCommand('iptables -F');
    await srv.executeCommand('iptables -A INPUT -p tcp --syn -m tcpmss --mss 1400:1500 -j DROP');
    expect(await cli.executeCommand('nc -zv -w 1 10.0.0.2 22 2>&1')).not.toMatch(/succeeded|open/i);
  });
});

describe('-m pkttype (xt_pkttype : unicast = a nous, broadcast, multicast ; alias bcast, mcast, host)', () => {
  it('la classe du paquet vient de l\'adresse de destination', async () => {
    expect(await verdict('-m pkttype --pkt-type broadcast -j DROP', packet({ dstAddrType: 'BROADCAST' }))).toBe('drop');
    expect(await verdict('-m pkttype --pkt-type bcast -j DROP', packet({ dstAddrType: 'BROADCAST' }))).toBe('drop');
    expect(await verdict('-m pkttype --pkt-type multicast -j DROP', packet({ dstAddrType: 'LOCAL' }))).toBe('accept');
    expect(await verdict('-m pkttype --pkt-type unicast -j DROP', packet({ dstAddrType: 'LOCAL' }))).toBe('drop');
    expect(await verdict('-m pkttype ! --pkt-type unicast -j DROP', packet({ dstAddrType: 'MULTICAST' }))).toBe('drop');
  });

  it('un alias se liste sous son nom canonique, un nom inconnu est refuse', async () => {
    expect(await listed('-m pkttype --pkt-type mcast -j DROP')).toBe('PKTTYPE = multicast');
    expect(await listed('-m pkttype --pkt-type host -j DROP')).toBe('PKTTYPE = unicast');
    const host = new LinuxPC('H', 0, 0);
    expect(await host.executeCommand('sudo iptables -A INPUT -m pkttype --pkt-type zorglub -j DROP')).toContain("Bad packet type 'zorglub'");
  });
});

describe('-m mark et -j MARK dans une meme traversee (xt_mark : (mark & masque) == valeur ; xt_MARK : set, xset, and, or, xor)', () => {
  async function marked(...rules: string[]): Promise<string> {
    const host = new LinuxPC('H', 0, 0);
    for (const rule of rules) expect(await host.executeCommand(`sudo iptables -A INPUT ${rule}`), rule).toBe('');
    return (host as unknown as Firewalled).executor.iptables.filterPacket(packet());
  }

  it('une marque posee plus haut est lue par la regle suivante', async () => {
    expect(await marked('-j MARK --set-mark 5', '-m mark --mark 5 -j DROP')).toBe('drop');
    expect(await marked('-j MARK --set-mark 5', '-m mark --mark 6 -j DROP')).toBe('accept');
    expect(await marked('-j MARK --set-mark 5', '-m mark ! --mark 6 -j DROP')).toBe('drop');
  });

  it('sans MARK la marque vaut 0', async () => {
    expect(await marked('-m mark --mark 0 -j DROP')).toBe('drop');
    expect(await marked('-m mark --mark 1 -j DROP')).toBe('accept');
  });

  it('masques et operations', async () => {
    expect(await marked('-j MARK --set-mark 0x10/0xff', '-m mark --mark 0x10/0xf0 -j DROP')).toBe('drop');
    expect(await marked('-j MARK --set-mark 6', '-j MARK --or-mark 1', '-m mark --mark 7 -j DROP')).toBe('drop');
    expect(await marked('-j MARK --set-mark 7', '-j MARK --and-mark 3', '-m mark --mark 3 -j DROP')).toBe('drop');
    expect(await marked('-j MARK --set-mark 5', '-j MARK --xor-mark 1', '-m mark --mark 4 -j DROP')).toBe('drop');
    expect(await marked('-j MARK --set-mark 0xff', '-j MARK --set-xmark 0x1/0xf', '-m mark --mark 0xf1 -j DROP')).toBe('drop');
  });

  it('la marque ne survit pas a la traversee suivante', async () => {
    const host = new LinuxPC('H', 0, 0);
    await host.executeCommand('sudo iptables -A INPUT -j MARK --set-mark 5');
    const manager = (host as unknown as Firewalled).executor.iptables;
    manager.filterPacket(packet());
    await host.executeCommand('sudo iptables -F');
    await host.executeCommand('sudo iptables -A INPUT -m mark --mark 5 -j DROP');
    expect(manager.filterPacket(packet())).toBe('accept');
  });
});

describe('-m time', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2024-03-04T10:30:00Z')); });
  afterEach(() => { vi.useRealTimers(); });

  it('une fenetre horaire en UTC', async () => {
    expect(await verdict('-m time --timestart 09:00 --timestop 17:00 -j DROP', packet())).toBe('drop');
    expect(await verdict('-m time --timestart 11:00 --timestop 17:00 -j DROP', packet())).toBe('accept');
  });

  it('une fenetre qui passe minuit', async () => {
    vi.setSystemTime(new Date('2024-03-04T23:00:00Z'));
    expect(await verdict('-m time --timestart 22:00 --timestop 06:00 -j DROP', packet())).toBe('drop');
    vi.setSystemTime(new Date('2024-03-04T12:00:00Z'));
    expect(await verdict('-m time --timestart 22:00 --timestop 06:00 -j DROP', packet())).toBe('accept');
  });

  it('les jours de la semaine (le 4 mars 2024 est un lundi)', async () => {
    expect(await verdict('-m time --weekdays Mon,Tue -j DROP', packet())).toBe('drop');
    expect(await verdict('-m time --weekdays Wed -j DROP', packet())).toBe('accept');
    expect(await verdict('-m time ! --weekdays Sat,Sun -j DROP', packet())).toBe('drop');
  });

  it('les jours du mois', async () => {
    expect(await verdict('-m time --monthdays 4 -j DROP', packet())).toBe('drop');
    expect(await verdict('-m time --monthdays 5,6 -j DROP', packet())).toBe('accept');
  });

  it('une plage de dates', async () => {
    expect(await verdict('-m time --datestart 2024-03-01T00:00:00 --datestop 2024-03-31T23:59:59 -j DROP', packet())).toBe('drop');
    expect(await verdict('-m time --datestart 2024-04-01T00:00:00 -j DROP', packet())).toBe('accept');
  });

  it('se liste comme time_print', async () => {
    expect(await listed('-m time --timestart 09:00 --timestop 17:00 -j DROP')).toBe('TIME from 09:00:00 to 17:00:00 UTC');
    expect(await listed('-m time --weekdays Mon,Tue -j DROP')).toBe('TIME on Mon,Tue UTC');
    expect(await listed('-m time --monthdays 4,22 -j DROP')).toBe('TIME on 4th,22nd UTC');
    expect(await listed('-m time --timestart 09:00 --kerneltz -j DROP')).toBe('TIME from 09:00:00 to 23:59:59');
  });

  it('une heure hors bornes est refusee dans les mots de la source', async () => {
    const host = new LinuxPC('H', 0, 0);
    expect(await host.executeCommand('sudo iptables -A INPUT -m time --timestart 25:00 -j DROP'))
      .toContain('invalid time "25:00" specified, should be hh:mm[:ss] format and within the boundaries');
  });

  it('TEMOIN : sans la regle time, rien ne change', async () => {
    expect(await verdict('-p tcp -j DROP', packet())).toBe('drop');
  });
});

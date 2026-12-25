/*
 * `ip tcp adjust-mss 1360` (IOS) et `tcp adjust-mss 1360` (VRP) : l'annonce MSS des SYN qui traversent l'interface, dans un sens comme
 * dans l'autre, est abaissee (Cisco, IP Application Services Command Reference : « adjust the maximum segment size value of TCP SYN
 * packets going through a router »). MESURE avant correctif : IOS stockait et affichait la valeur sans jamais toucher un SYN, VRP
 * refusait la commande, et `no ip tcp adjust-mss` laissait une ligne « undefined ». Dans la meme visite, les formes qui defont un
 * reglage du livre IPsec manquaient : `no set security-association lifetime seconds`, `no proposal` d'une police IKEv2,
 * `undo sa duration time-based`, et `dpd idle-time` / `dpd retry-limit`, les mots que `display ike peer verbose` affiche deja, dont la
 * configuration ne gardait rien.
 * `set security-association lifetime kilobytes` d'une crypto map etait refuse d'un caret (Cisco, IOS Security Command Reference, crypto
 * ipsec security-association lifetime : la forme de l'entree prime sur la globale) ; cas ajoute, il tombe sur ses sources d'avant.
 * Avant correctif (git stash), 7 des 8 cas tombent ; passe dans les deux etats : le TEMOIN sans plafond.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { Cable } from '@/network/hardware/Cable';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { HuaweiRouter } from '@/network/devices/HuaweiRouter';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { Equipment } from '@/network';

const type = async (device: Equipment, ...lines: string[]): Promise<string> => {
  const said: string[] = [];
  for (const line of lines) said.push(await device.executeCommand(line));
  return said.join('\n');
};

interface Path { readonly client: LinuxServer; readonly server: LinuxServer; readonly router: Equipment }

async function pathThrough(router: Equipment, ports: readonly [string, string]): Promise<Path> {
  const client = new LinuxServer('linux-server', 'CLIENT');
  const server = new LinuxServer('linux-server', 'SERVEUR');
  for (const device of [client, server, router]) device.powerOn();
  new Cable('client').connect(client.getPort('eth0')!, router.getPort(ports[0])!);
  new Cable('server').connect(server.getPort('eth0')!, router.getPort(ports[1])!);
  await type(client, 'ip addr add 10.1.0.10/24 dev eth0', 'ip link set eth0 up', 'ip route add default via 10.1.0.1');
  await type(server, 'ip addr add 10.2.0.10/24 dev eth0', 'ip link set eth0 up', 'ip route add default via 10.2.0.1');
  return { client, server, router };
}

const ciscoPath = async (): Promise<Path> => {
  const router = new CiscoRouter('R1');
  const path = await pathThrough(router, ['GigabitEthernet0/0', 'GigabitEthernet0/1']);
  await type(router, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.1.0.1 255.255.255.0', 'no shutdown',
    'interface GigabitEthernet0/1', 'ip address 10.2.0.1 255.255.255.0', 'no shutdown');
  return path;
};

const huaweiPath = async (): Promise<Path> => {
  const router = new HuaweiRouter('AR1');
  const path = await pathThrough(router, ['GE0/0/0', 'GE0/0/1']);
  await type(router, 'system-view', 'interface GigabitEthernet0/0/0', 'ip address 10.1.0.1 24', 'quit',
    'interface GigabitEthernet0/0/1', 'ip address 10.2.0.1 24');
  return path;
};

async function announcedAtBothEnds({ client, server }: Path): Promise<string[]> {
  for (const end of [client, server]) await type(end, 'tcpdump -i eth0 -n -c 2 -w /tmp/syn.pcap tcp port 22 &');
  await type(client, 'nc -z -w 2 10.2.0.10 22');
  const heard = await Promise.all([client, server].map((end) => type(end, 'tcpdump -n -r /tmp/syn.pcap')));
  return heard.map((text) => [...text.matchAll(/mss (\d+)/g)].map((match) => match[1]).join(' '));
}

describe('the MSS ceiling of an interface', () => {
  it('WITNESS: without a ceiling both ends announce 1460', async () => {
    expect(await announcedAtBothEnds(await ciscoPath())).toEqual(['1460 1460', '1460 1460']);
  });

  it('IOS lowers the SYN and the SYN-ACK that cross the interface', async () => {
    const path = await ciscoPath();
    await type(path.router, 'ip tcp adjust-mss 1360', 'end');
    expect(await announcedAtBothEnds(path)).toEqual(['1460 1360', '1360 1460']);
  });

  it('IOS forgets the ceiling with no ip tcp adjust-mss', async () => {
    const path = await ciscoPath();
    await type(path.router, 'ip tcp adjust-mss 1360', 'no ip tcp adjust-mss', 'end');
    expect(await type(path.router, 'show running-config interface GigabitEthernet0/1')).not.toMatch(/adjust-mss/);
  });

  it('VRP lowers them too, and writes the line in its configuration', async () => {
    const path = await huaweiPath();
    expect(await type(path.router, 'tcp adjust-mss 1360')).toBe('');
    expect(await type(path.router, 'display this')).toMatch(/^ tcp adjust-mss 1360$/m);
    expect(await announcedAtBothEnds(path)).toEqual(['1460 1360', '1360 1460']);
  });
});

describe('what a crypto setting takes, its undo form gives back', () => {
  let cisco: CiscoRouter;
  let huawei: HuaweiRouter;
  beforeEach(() => {
    cisco = new CiscoRouter('R1');
    huawei = new HuaweiRouter('AR1');
  });

  it('no set security-association lifetime seconds', async () => {
    await type(cisco, 'enable', 'configure terminal', 'crypto map M 10 ipsec-isakmp', 'set security-association lifetime seconds 600',
      'no set security-association lifetime seconds', 'end');
    expect(await type(cisco, 'show running-config | section crypto map')).not.toMatch(/lifetime/);
  });

  it('set security-association lifetime kilobytes holds in the crypto map, and its no form restores the default', async () => {
    await type(cisco, 'enable', 'configure terminal', 'crypto map M 10 ipsec-isakmp', 'set security-association lifetime kilobytes 2560', 'end');
    expect(await type(cisco, 'show running-config | section crypto map')).toMatch(/^ set security-association lifetime kilobytes 2560$/m);
    expect(await type(cisco, 'show crypto map')).toContain('Security association lifetime: 2560 kilobytes/3600 seconds');
    await type(cisco, 'configure terminal', 'crypto map M 10 ipsec-isakmp', 'no set security-association lifetime kilobytes', 'end');
    expect(await type(cisco, 'show crypto map')).toContain('Security association lifetime: 4608000 kilobytes/3600 seconds');
  });

  it('no proposal in an IKEv2 policy', async () => {
    await type(cisco, 'enable', 'configure terminal', 'crypto ikev2 proposal A', 'exit', 'crypto ikev2 proposal B', 'exit', 'crypto ikev2 policy P', 'proposal A', 'proposal B', 'no proposal A', 'end');
    expect(await type(cisco, 'show running-config | section ikev2 policy')).toMatch(/^crypto ikev2 policy P\n proposal B$/m);
  });

  it('undo sa duration time-based', async () => {
    await type(huawei, 'system-view', 'ipsec policy P 10 isakmp', 'sa duration time-based 600');
    expect(await type(huawei, 'undo sa duration time-based', 'quit', 'quit', 'display current-configuration')).not.toMatch(/time-based/);
  });

  it('dpd idle-time and dpd retry-limit are kept, shown, and undone', async () => {
    await type(huawei, 'system-view', 'ike peer NORD', 'dpd type periodic', 'dpd idle-time 20', 'dpd retry-limit 4', 'quit', 'quit');
    expect(await type(huawei, 'display current-configuration')).toMatch(/^ dpd type periodic\n dpd idle-time 20\n dpd retry-limit 4$/m);
    await type(huawei, 'system-view', 'ike peer NORD', 'undo dpd type', 'quit', 'quit');
    expect(await type(huawei, 'display current-configuration')).not.toMatch(/dpd/);
  });
});

import { loadDevicePlatform } from '@/network';
import type { Equipment } from '@/network';
import type { DeviceType } from '@/network/core/types';
import { useNetworkStore } from '@/store/networkStore';
import { LabWorkbench } from '../LabWorkbench';
import { configureCiscoSwitchManagement, configureLinuxAddressing, configureWindowsAddressing, staticAddressing } from '../hostAddressing';
import { asShippedByUbuntu } from '../ubuntuImage';
import { publishWebSite } from '../ecommerceLumiere/services';
import { COMBELUNE, DOMAIN, OFFLINE_DEVICE } from './plan';

export interface CombeluneLab {
  readonly bench: LabWorkbench;
  readonly devices: ReadonlyMap<string, Equipment>;
}

const PLATFORMS: readonly DeviceType[] = ['router-cisco', 'switch-cisco', 'linux-server', 'linux-pc', 'windows-pc', 'windows-server'];

const PUBLISHED_NAMES: readonly (readonly [string, string])[] = [
  ['srv-ac', COMBELUNE.servers.authority], ['pki', COMBELUNE.servers.authority], ['ocsp', COMBELUNE.servers.authority],
  ['srv-web', COMBELUNE.servers.web], ['boutique', COMBELUNE.servers.web], ['artisans', COMBELUNE.servers.web],
  ['srv-domaine', COMBELUNE.servers.domain], ['pc-admin', COMBELUNE.offices.admin], ['pc-blanche', COMBELUNE.offices.blanche],
  ['r-alpage', COMBELUNE.internet.pasture],
];

async function configureRouter(bench: LabWorkbench, router: Equipment): Promise<void> {
  const { router: r } = COMBELUNE;
  await bench.shell(router,
    'enable', 'configure terminal', `hostname ${r.name}`,
    `ip domain name ${DOMAIN}`, 'ip dns server',
    ...PUBLISHED_NAMES.map(([name, address]) => `ip host ${name}.${DOMAIN} ${address}`),
    'interface GigabitEthernet0/0', 'description Bureaux', `ip address ${r.offices} ${r.mask}`, 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'description Serveurs', `ip address ${r.servers} ${r.mask}`, 'no shutdown', 'exit',
    'interface GigabitEthernet0/2', 'description Internet', `ip address ${r.internet} ${r.mask}`, 'no shutdown', 'exit',
    'end', 'write memory');
}

async function configurePastureRouter(bench: LabWorkbench, router: Equipment): Promise<void> {
  const { router: r, internet: i } = COMBELUNE;
  await bench.shell(router,
    'enable', 'configure terminal', 'hostname R-ALPAGE',
    `ip domain name ${DOMAIN}`, `ip name-server ${r.internet}`,
    'interface GigabitEthernet0/0', 'description Internet', `ip address ${i.pasture} ${r.mask}`, 'no shutdown', 'exit',
    `ip route 0.0.0.0 0.0.0.0 ${r.internet}`,
    'end', 'write memory');
}

async function letTheAdministratorIn(bench: LabWorkbench, admin: Equipment, servers: readonly (readonly [Equipment, string])[]): Promise<void> {
  await bench.shell(admin, "sudo ssh-keygen -q -t ed25519 -N '' -C admin@combelune -f /root/.ssh/id_ed25519");
  const publicKey = (await bench.shell(admin, 'sudo cat /root/.ssh/id_ed25519.pub')).trim();
  for (const [server, name] of servers) {
    await bench.shell(server, 'sudo mkdir -p -m 700 /root/.ssh');
    await bench.writeFile(server, '/root/.ssh/authorized_keys', publicKey, '600');
    await bench.shell(admin, `sudo sh -c 'ssh-keyscan -t ed25519 ${name} >> /root/.ssh/known_hosts 2>/dev/null'`);
  }
}

export async function buildCombelune(): Promise<CombeluneLab> {
  for (const platform of PLATFORMS) await loadDevicePlatform(platform);
  useNetworkStore.getState().clearAll();
  const bench = new LabWorkbench();
  const devices = new Map<string, Equipment>();
  const place = (type: DeviceType, name: string, x: number, y: number): Equipment => {
    const device = bench.place(type, name, x, y);
    devices.set(name, device);
    return device;
  };
  const router = place('router-cisco', 'R-COMBELUNE', 460, 220);
  const pasture = place('router-cisco', 'R-ALPAGE', 760, 60);
  const offices = place('switch-cisco', 'SW-BUREAUX', 240, 340);
  const servers = place('switch-cisco', 'SW-SERVEURS', 620, 340);
  const internet = place('switch-cisco', 'SW-INTERNET', 460, 80);
  const admin = place('linux-pc', 'PC-ADMIN', 160, 500);
  const blanche = place('windows-pc', 'PC-BLANCHE', 320, 500);
  const authority = place('linux-server', 'SRV-AC', 500, 500);
  const web = place('linux-server', 'SRV-WEB', 640, 500);
  const domain = place('windows-server', 'SRV-DOMAINE', 780, 500);
  const root = place('linux-pc', OFFLINE_DEVICE, 960, 340);
  const client = place('linux-pc', 'PC-CLIENT', 160, 80);
  const forger = place('linux-pc', 'PC-FAUSSAIRE', 280, 200);

  bench.connect(router, 'GigabitEthernet0/0', offices, 'FastEthernet0/1');
  bench.connect(router, 'GigabitEthernet0/1', servers, 'FastEthernet0/1');
  bench.connect(router, 'GigabitEthernet0/2', internet, 'FastEthernet0/1');
  bench.connect(pasture, 'GigabitEthernet0/0', internet, 'FastEthernet0/2');
  bench.connect(client, 'eth0', internet, 'FastEthernet0/3');
  bench.connect(forger, 'eth0', internet, 'FastEthernet0/4');
  bench.connect(admin, 'eth0', offices, 'FastEthernet0/2');
  bench.connect(blanche, 'eth0', offices, 'FastEthernet0/3');
  bench.connect(authority, 'eth0', servers, 'FastEthernet0/2');
  bench.connect(web, 'eth0', servers, 'FastEthernet0/3');
  bench.connect(domain, 'eth0', servers, 'FastEthernet0/4');

  const { router: r, offices: o, servers: s, internet: i } = COMBELUNE;
  await configureRouter(bench, router);
  await configurePastureRouter(bench, pasture);
  await configureCiscoSwitchManagement(bench, offices, 'SW-BUREAUX', o.switch, r.mask, r.offices);
  await configureCiscoSwitchManagement(bench, servers, 'SW-SERVEURS', s.switch, r.mask, r.servers);
  const host = (address: string, prefix: number, gateway: string, hostname: string) => staticAddressing(address, prefix, gateway, [gateway], hostname, [DOMAIN]);
  await configureLinuxAddressing(bench, authority, host(s.authority, s.prefix, r.servers, 'srv-ac'));
  await configureLinuxAddressing(bench, web, host(s.web, s.prefix, r.servers, 'srv-web'));
  await configureLinuxAddressing(bench, admin, host(o.admin, o.prefix, r.offices, 'pc-admin'));
  await configureLinuxAddressing(bench, client, host(i.client, i.prefix, r.internet, 'pc-client'));
  await configureLinuxAddressing(bench, forger, host(i.forger, i.prefix, r.internet, 'pc-faussaire'));
  await configureWindowsAddressing(bench, blanche, host(o.blanche, o.prefix, r.offices, 'PC-BLANCHE'));
  await configureWindowsAddressing(bench, domain, host(s.domain, s.prefix, r.servers, 'SRV-DOMAINE'));
  await bench.shell(root, 'sudo hostnamectl set-hostname ac-racine');
  for (const machine of [authority, web]) await asShippedByUbuntu(bench, machine, true);
  for (const machine of [admin, client, forger, root]) await asShippedByUbuntu(bench, machine, false);
  await letTheAdministratorIn(bench, admin, [[authority, 'srv-ac'], [web, 'srv-web']]);
  await publishWebSite(bench, web, 'Fruitiere de Combelune - la boutique');
  return { bench, devices };
}

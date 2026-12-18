import { loadDevicePlatform } from '@/network';
import type { Equipment } from '@/network';
import type { DeviceType } from '@/network/core/types';
import { useNetworkStore } from '@/store/networkStore';
import { LabWorkbench } from '../LabWorkbench';
import { configureLinuxAddressing, configureWindowsAddressing, staticAddressing } from '../hostAddressing';
import { publishWebSite } from '../ecommerceLumiere/services';
import { DOMAIN, ROOT_PASSWORD, STAFF, TILLEULS } from './plan';

export interface ClinicLab {
  readonly bench: LabWorkbench;
  readonly devices: ReadonlyMap<string, Equipment>;
}

const PLATFORMS: readonly DeviceType[] = ['router-cisco', 'switch-cisco', 'linux-server', 'linux-pc', 'windows-pc'];

async function configureSwitch(bench: LabWorkbench, device: Equipment, hostname: string, address: string, gateway: string): Promise<void> {
  await bench.shell(device,
    'enable', 'configure terminal', `hostname ${hostname}`,
    'interface vlan 1', `ip address ${address} ${TILLEULS.router.mask}`, 'no shutdown', 'exit',
    `ip default-gateway ${gateway}`, 'end', 'write memory');
}

async function configureRouter(bench: LabWorkbench, router: Equipment): Promise<void> {
  const { router: r, offices: o, servers: s } = TILLEULS;
  await bench.shell(router,
    'enable', 'configure terminal', `hostname ${r.name}`,
    `ip domain name ${DOMAIN}`, 'ip dns server',
    `ip host srv-tilleuls.${DOMAIN} ${s.clinic}`, `ip host srv-sauvegarde.${DOMAIN} ${s.backup}`,
    `ip host pc-admin.${DOMAIN} ${o.admin}`, `ip host pc-accueil.${DOMAIN} ${o.reception}`,
    'interface GigabitEthernet0/0', 'description Postes de la clinique', `ip address ${r.offices} ${r.mask}`, 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'description Serveurs', `ip address ${r.servers} ${r.mask}`, 'no shutdown', 'exit',
    'interface GigabitEthernet0/2', 'description Internet', `ip address ${r.internet} ${r.mask}`, 'no shutdown', 'exit',
    'end', 'write memory');
}

const DEMONSTRATION_ACCOUNTS = ['alice', 'bob', 'carl', 'dave'] as const;

async function asShippedByUbuntu(bench: LabWorkbench, machine: Equipment, server: boolean): Promise<void> {
  await bench.shell(machine, 'sudo apt purge -y auditd fail2ban', ...DEMONSTRATION_ACCOUNTS.map((account) => `sudo userdel -r ${account} 2>/dev/null`));
  if (server) await bench.shell(machine, 'sudo systemctl disable --now oracle-ohasd freeradius');
}

async function configureClinicServer(bench: LabWorkbench, server: Equipment): Promise<void> {
  await publishWebSite(bench, server, 'Clinique veterinaire des Tilleuls - dossiers des patients');
  await bench.shell(server, 'sudo apt install -y vsftpd', 'sudo systemctl enable vsftpd', 'sudo systemctl start vsftpd');
  await bench.shell(server, 'sudo groupadd veto');
  for (const member of STAFF) {
    await bench.shell(server,
      `sudo useradd -m -s /bin/bash -c '${member.fullName}' -G ${member.groups.join(',')} ${member.login}`,
      `echo '${member.login}:${member.password}' | sudo chpasswd`);
  }
  await bench.shell(server, `echo 'root:${ROOT_PASSWORD}' | sudo chpasswd`);
  await bench.shell(server,
    "sudo sed -i 's/^#\\?PermitRootLogin .*/PermitRootLogin yes/' /etc/ssh/sshd_config",
    'sudo systemctl restart ssh');
  await bench.shell(server, 'sudo mkdir -p /srv/dossiers');
  await bench.writeFile(server, '/srv/dossiers/patients.csv', [
    'id;animal;espece;proprietaire;telephone;dernier_soin',
    '1;Moka;chat;Louise Bernard;06 12 34 56 78;vaccin rage',
    '2;Pirouette;chien;Hugo Lambert;06 98 76 54 32;detartrage',
    '3;Caramel;lapin;Ines Garnier;07 11 22 33 44;griffes',
  ].join('\n'), '666');
}

export async function buildClinic(): Promise<ClinicLab> {
  for (const platform of PLATFORMS) await loadDevicePlatform(platform);
  useNetworkStore.getState().clearAll();
  const bench = new LabWorkbench();
  const devices = new Map<string, Equipment>();
  const place = (type: DeviceType, name: string, x: number, y: number): Equipment => {
    const device = bench.place(type, name, x, y);
    devices.set(name, device);
    return device;
  };
  const router = place('router-cisco', 'R-TILLEULS', 420, 80);
  const offices = place('switch-cisco', 'SW-POSTES', 220, 240);
  const servers = place('switch-cisco', 'SW-SERVEURS', 620, 240);
  const admin = place('linux-pc', 'PC-ADMIN', 120, 420);
  const reception = place('windows-pc', 'PC-ACCUEIL', 320, 420);
  const clinic = place('linux-server', 'SRV-TILLEULS', 540, 420);
  const backup = place('linux-server', 'SRV-SAUVEGARDE', 720, 420);
  const attacker = place('linux-pc', 'PC-PIRATE', 820, 80);

  bench.connect(router, 'GigabitEthernet0/0', offices, 'FastEthernet0/1');
  bench.connect(router, 'GigabitEthernet0/1', servers, 'FastEthernet0/1');
  bench.connect(router, 'GigabitEthernet0/2', attacker, 'eth0');
  bench.connect(admin, 'eth0', offices, 'FastEthernet0/2');
  bench.connect(reception, 'eth0', offices, 'FastEthernet0/3');
  bench.connect(clinic, 'eth0', servers, 'FastEthernet0/2');
  bench.connect(backup, 'eth0', servers, 'FastEthernet0/3');

  const { router: r, offices: o, servers: s, internet: i } = TILLEULS;
  await configureRouter(bench, router);
  await configureSwitch(bench, offices, 'SW-POSTES', o.switch, r.offices);
  await configureSwitch(bench, servers, 'SW-SERVEURS', s.switch, r.servers);
  const host = (address: string, prefix: number, gateway: string, hostname: string) => staticAddressing(address, prefix, gateway, [gateway], hostname, [DOMAIN]);
  await configureLinuxAddressing(bench, clinic, host(s.clinic, s.prefix, r.servers, 'srv-tilleuls'));
  await configureLinuxAddressing(bench, backup, host(s.backup, s.prefix, r.servers, 'srv-sauvegarde'));
  await configureLinuxAddressing(bench, admin, host(o.admin, o.prefix, r.offices, 'pc-admin'));
  await configureLinuxAddressing(bench, attacker, staticAddressing(i.attacker, i.prefix, r.internet, [], 'pc-pirate'));
  await configureWindowsAddressing(bench, reception, host(o.reception, o.prefix, r.offices, 'PC-ACCUEIL'));
  for (const machine of [clinic, backup]) await asShippedByUbuntu(bench, machine, true);
  for (const machine of [admin, attacker]) await asShippedByUbuntu(bench, machine, false);
  await configureClinicServer(bench, clinic);
  return { bench, devices };
}

import { loadDevicePlatform } from '@/network';
import type { Equipment } from '@/network';
import type { DeviceType } from '@/network/core/types';
import { useNetworkStore } from '@/store/networkStore';
import { LabWorkbench } from '../LabWorkbench';
import { configureCiscoSwitchManagement, configureLinuxAddressing, configureWindowsAddressing, staticAddressing } from '../hostAddressing';
import { asShippedByUbuntu } from '../ubuntuImage';
import { publishWebSite } from '../ecommerceLumiere/services';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { BRULERIE, DOMAIN, POSH_SYSLOG, WEBMASTER } from './plan';

export interface BrulerieLab {
  readonly bench: LabWorkbench;
  readonly devices: ReadonlyMap<string, Equipment>;
}

const PLATFORMS: readonly DeviceType[] = ['router-cisco', 'switch-cisco', 'linux-server', 'linux-pc', 'windows-pc', 'windows-server'];

const POSH_SYSLOG_ASSETS = './assets/Posh-SYSLOG/4.1.5/';
const POSH_SYSLOG_FILES = import.meta.glob('./assets/Posh-SYSLOG/4.1.5/**/*', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

function stagePoshSyslogPackage(server: Equipment): void {
  if (!(server instanceof WindowsPC)) throw new Error(`${server.getName()} is not a Windows machine`);
  const filesystem = server.getFileSystem();
  for (const [asset, content] of Object.entries(POSH_SYSLOG_FILES)) {
    const path = `${POSH_SYSLOG.package}\\${asset.slice(POSH_SYSLOG_ASSETS.length).replace(/\//g, '\\')}`;
    filesystem.mkdirp(path.slice(0, path.lastIndexOf('\\')));
    const written = filesystem.createFile(path, content);
    if (!written.ok) throw new Error(`${path}: ${written.error}`);
  }
}

export async function buildBrulerie(): Promise<BrulerieLab> {
  for (const platform of PLATFORMS) await loadDevicePlatform(platform);
  useNetworkStore.getState().clearAll();
  const bench = new LabWorkbench();
  const devices = new Map<string, Equipment>();
  const place = (type: DeviceType, name: string, x: number, y: number): Equipment => {
    const device = bench.place(type, name, x, y);
    devices.set(name, device);
    return device;
  };
  const router = place('router-cisco', 'R-MIRABELLE', 420, 80);
  const offices = place('switch-cisco', 'SW-BUREAU', 220, 240);
  const servers = place('switch-cisco', 'SW-SERVEURS', 620, 240);
  const admin = place('linux-pc', 'PC-ADMIN', 120, 420);
  const compta = place('windows-pc', 'PC-COMPTA', 320, 420);
  const logs = place('linux-server', 'SRV-LOGS', 500, 420);
  const web = place('linux-server', 'SRV-WEB', 640, 420);
  const files = place('windows-server', 'SRV-FICHIERS', 780, 420);

  bench.connect(router, 'GigabitEthernet0/0', offices, 'FastEthernet0/1');
  bench.connect(router, 'GigabitEthernet0/1', servers, 'FastEthernet0/1');
  bench.connect(admin, 'eth0', offices, 'FastEthernet0/2');
  bench.connect(compta, 'eth0', offices, 'FastEthernet0/3');
  bench.connect(logs, 'eth0', servers, 'FastEthernet0/2');
  bench.connect(web, 'eth0', servers, 'FastEthernet0/3');
  bench.connect(files, 'eth0', servers, 'FastEthernet0/4');

  const { router: r, offices: o, servers: s } = BRULERIE;
  await bench.shell(router,
    'enable', 'configure terminal', `hostname ${r.name}`,
    `ip domain name ${DOMAIN}`, 'ip dns server',
    `ip host srv-logs.${DOMAIN} ${s.logs}`, `ip host srv-web.${DOMAIN} ${s.web}`, `ip host srv-fichiers.${DOMAIN} ${s.files}`,
    `ip host pc-admin.${DOMAIN} ${o.admin}`, `ip host pc-compta.${DOMAIN} ${o.compta}`,
    'interface GigabitEthernet0/0', 'description Bureaux', `ip address ${r.offices} ${r.mask}`, 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'description Serveurs', `ip address ${r.servers} ${r.mask}`, 'no shutdown', 'exit',
    'end', 'write memory');
  await configureCiscoSwitchManagement(bench, offices, 'SW-BUREAU', o.switch, r.mask, r.offices);
  await configureCiscoSwitchManagement(bench, servers, 'SW-SERVEURS', s.switch, r.mask, r.servers);
  const host = (address: string, prefix: number, gateway: string, hostname: string) => staticAddressing(address, prefix, gateway, [gateway], hostname, [DOMAIN]);
  await configureLinuxAddressing(bench, logs, host(s.logs, s.prefix, r.servers, 'srv-logs'));
  await configureLinuxAddressing(bench, web, host(s.web, s.prefix, r.servers, 'srv-web'));
  await configureLinuxAddressing(bench, admin, host(o.admin, o.prefix, r.offices, 'pc-admin'));
  await configureWindowsAddressing(bench, compta, host(o.compta, o.prefix, r.offices, 'PC-COMPTA'));
  await configureWindowsAddressing(bench, files, host(s.files, s.prefix, r.servers, 'SRV-FICHIERS'));
  for (const server of [logs, web]) await asShippedByUbuntu(bench, server, true);
  await asShippedByUbuntu(bench, admin, false);
  await publishWebSite(bench, web, 'Brulerie Mirabelle - la boutique en ligne');
  stagePoshSyslogPackage(files);
  await bench.shell(web,
    `sudo useradd -m -s /bin/bash -c '${WEBMASTER.fullName}' ${WEBMASTER.login}`,
    `echo '${WEBMASTER.login}:${WEBMASTER.password}' | sudo chpasswd`);
  return { bench, devices };
}

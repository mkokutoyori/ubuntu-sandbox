import { loadDevicePlatform } from '@/network';
import type { Equipment } from '@/network';
import { useNetworkStore } from '@/store/networkStore';
import { LabWorkbench } from '../LabWorkbench';
import { configureLinux, configureWindows } from '../ecommerceLumiere/hosts';
import { publishWebSite } from '../ecommerceLumiere/services';
import { CAMPUS } from './plan';

export interface CampusLab {
  readonly bench: LabWorkbench;
  readonly devices: ReadonlyMap<string, Equipment>;
}

export async function buildCampus(): Promise<CampusLab> {
  await loadDevicePlatform('firewall-fortinet');
  await loadDevicePlatform('windows-pc');
  useNetworkStore.getState().clearAll();
  const bench = new LabWorkbench();
  const devices = new Map<string, Equipment>();
  const place = (type: Parameters<LabWorkbench['place']>[0], name: string, x: number, y: number): Equipment => {
    const device = bench.place(type, name, x, y);
    devices.set(name, device);
    return device;
  };
  const internet = place('linux-server', 'INTERNET', 80, 60);
  const isp = place('router-cisco', 'R-ISP', 280, 60);
  const fgt = place('firewall-fortinet', 'FGT-01', 480, 160);
  const swLan = place('switch-generic', 'SW-LAN', 480, 320);
  const admin = place('linux-pc', 'PC-ADMIN', 380, 460);
  const compta = place('linux-pc', 'PC-COMPTA', 580, 460);
  const web = place('linux-server', 'SRV-WEB', 700, 160);
  const salle = place('linux-pc', 'PC-SALLE', 700, 320);
  const fgt2 = place('firewall-fortinet', 'FGT-02', 280, 240);
  const valmont = place('linux-pc', 'PC-VALMONT', 280, 380);
  const portable = place('linux-pc', 'PORTABLE', 120, 160);
  const swOperator = place('switch-generic', 'SW-OPERATEUR', 160, 300);
  const portableWindows = place('windows-pc', 'PORTABLE-WIN', 40, 420);

  bench.connect(internet, 'eth0', isp, 'GigabitEthernet0/1');
  bench.connect(isp, 'GigabitEthernet0/0', fgt, 'wan1');
  bench.connect(fgt, 'port1', swLan, 'eth0');
  bench.connect(fgt, 'port2', web, 'eth0');
  bench.connect(fgt, 'port3', salle, 'eth0');
  bench.connect(isp, 'GigabitEthernet0/2', swOperator, 'eth0');
  bench.connect(swOperator, 'eth1', fgt2, 'wan1');
  bench.connect(fgt2, 'port1', valmont, 'eth0');
  bench.connect(swOperator, 'eth2', portable, 'eth0');
  bench.connect(swOperator, 'eth3', portableWindows, 'eth0');
  bench.connect(swLan, 'eth1', admin, 'eth0');
  bench.connect(swLan, 'eth2', compta, 'eth0');

  await bench.shell(
    isp,
    'enable', 'configure terminal', 'hostname R-ISP',
    'interface GigabitEthernet0/0', `ip address ${CAMPUS.wan.gateway} ${CAMPUS.wan.mask}`, 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', `ip address ${CAMPUS.internet.gateway} 255.255.255.0`, 'no shutdown', 'exit',
    'interface GigabitEthernet0/2', `ip address ${CAMPUS.valmont.gateway} ${CAMPUS.valmont.mask}`,
    `ip address ${CAMPUS.portable.gateway} ${CAMPUS.portable.mask} secondary`,
    `ip address ${CAMPUS.portableWindows.gateway} ${CAMPUS.portableWindows.mask} secondary`, 'no shutdown', 'exit',
    `ip route 192.168.0.0 255.255.0.0 ${CAMPUS.wan.fortigate}`,
    'end',
  );
  await configureLinux(bench, internet, CAMPUS.internet.address, CAMPUS.internet.prefix, CAMPUS.internet.gateway, [CAMPUS.dns], 'internet');
  await configureLinux(bench, admin, CAMPUS.lan.admin, CAMPUS.lan.prefix, CAMPUS.lan.gateway, [CAMPUS.lan.gateway], 'pc-admin');
  await configureLinux(bench, compta, CAMPUS.lan.compta, CAMPUS.lan.prefix, CAMPUS.lan.gateway, [CAMPUS.lan.gateway], 'pc-compta');
  await configureLinux(bench, web, CAMPUS.dmz.web, CAMPUS.dmz.prefix, CAMPUS.dmz.gateway, [CAMPUS.dns], 'srv-web');
  await configureLinux(bench, valmont, CAMPUS.valmont.host, CAMPUS.valmont.prefix, CAMPUS.valmont.lanGateway, [CAMPUS.dns], 'pc-valmont');
  await configureLinux(bench, portable, CAMPUS.portable.address, CAMPUS.portable.prefix, CAMPUS.portable.gateway, [CAMPUS.dns], 'portable');
  await configureWindows(bench, portableWindows, CAMPUS.portableWindows.address, CAMPUS.portableWindows.prefix, CAMPUS.portableWindows.gateway, [CAMPUS.dns], 'PORTABLE-WIN');
  await publishWebSite(bench, web, 'Caisse locale de Brumevent - prise de rendez-vous');
  await publishWebSite(bench, internet, 'Bienvenue sur Internet');
  return { bench, devices };
}

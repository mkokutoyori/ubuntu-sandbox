import { loadDevicePlatform } from '@/network';
import type { Equipment } from '@/network';
import { useNetworkStore } from '@/store/networkStore';
import { LabWorkbench } from '../LabWorkbench';
import { configureLinux, configureWindows } from '../ecommerceLumiere/hosts';
import { publishWebSite } from '../ecommerceLumiere/services';
import { MILLS, RECIPE, RECIPE_FILE, SALES_ACCOUNT } from './plan';

export interface MillsLab {
  readonly bench: LabWorkbench;
  readonly devices: ReadonlyMap<string, Equipment>;
}

const routerInterface = (name: string, address: string, mask: string, ...extra: string[]): string[] =>
  [`interface ${name}`, `ip address ${address} ${mask}`, ...extra, 'no shutdown', 'exit'];

const backboneRoute = (subnet: string, nextHop: string): string[] => [`ip route ${subnet} ${MILLS.pointToPointMask} ${nextHop}`];

async function openExtranet(bench: LabWorkbench, server: Equipment): Promise<void> {
  const { login, password } = SALES_ACCOUNT;
  await bench.shell(server,
    'sudo apt install -y vsftpd',
    "sudo sed -i 's/^#write_enable=YES/write_enable=YES/' /etc/vsftpd.conf",
    'sudo systemctl restart vsftpd',
    `sudo useradd -m -s /bin/bash ${login}`,
    `echo '${login}:${password}' | sudo chpasswd`);
  await bench.writeFile(server, `/home/${login}/${RECIPE_FILE}`, RECIPE, '600');
  await bench.shell(server, `sudo chown ${login}:${login} /home/${login}/${RECIPE_FILE}`);
}

export async function buildMills(): Promise<MillsLab> {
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
  const west = place('router-cisco', 'R-OUEST', 420, 80);
  const core = place('hub', 'COEUR', 640, 80);
  const listener = place('linux-pc', 'ECOUTE', 640, 220);
  const north = place('router-cisco', 'R-NORD', 860, 80);
  const east = place('router-cisco', 'R-EST', 1060, 80);

  const fortigate = place('firewall-fortinet', 'FGT-TREVAL', 300, 240);
  const trevalSwitch = place('switch-generic', 'SW-TREVAL', 300, 380);
  const desk = place('windows-pc', 'PC-DIRECTION', 200, 520);
  const erp = place('linux-server', 'SRV-ERP', 400, 520);

  const extranet = place('linux-server', 'SRV-EXTRANET', 480, 240);

  const box = place('router-cisco', 'BOX-HOTEL', 100, 80);
  const hotelSwitch = place('switch-generic', 'SW-HOTEL', 60, 220);
  const windowsRoamer = place('windows-pc', 'NOMADE-WIN', 40, 380);
  const linuxRoamer = place('linux-pc', 'NOMADE-LNX', 40, 520);

  const kermaric = place('router-cisco', 'R-KERMARIC', 800, 260);
  const kermaricDesk = place('windows-pc', 'PC-KERMARIC', 800, 420);
  const ancelin = place('router-huawei', 'R-ANCELIN', 1000, 260);
  const ancelinDesk = place('linux-pc', 'PC-ANCELIN', 1000, 420);
  const brezac = place('linux-server', 'GW-BREZAC', 1200, 260);
  const laboratory = place('linux-server', 'SRV-LABO', 1200, 420);

  bench.connect(west, 'GigabitEthernet0/0', fortigate, 'wan1');
  bench.connect(west, 'GigabitEthernet0/1', extranet, 'eth0');
  bench.connect(west, 'GigabitEthernet0/2', core, 'eth0');
  bench.connect(core, 'eth1', north, 'GigabitEthernet0/2');
  bench.connect(core, 'eth2', east, 'GigabitEthernet0/2');
  bench.connect(core, 'eth3', listener, 'eth0');
  bench.connect(north, 'GigabitEthernet0/0', box, 'GigabitEthernet0/0');
  bench.connect(north, 'GigabitEthernet0/1', kermaric, 'GigabitEthernet0/0');
  bench.connect(east, 'GigabitEthernet0/0', ancelin, 'GE0/0/0');
  bench.connect(east, 'GigabitEthernet0/1', brezac, 'eth0');
  bench.connect(fortigate, 'port1', trevalSwitch, 'eth0');
  bench.connect(trevalSwitch, 'eth1', desk, 'eth0');
  bench.connect(trevalSwitch, 'eth2', erp, 'eth0');
  bench.connect(box, 'GigabitEthernet0/1', hotelSwitch, 'eth0');
  bench.connect(hotelSwitch, 'eth1', windowsRoamer, 'eth0');
  bench.connect(hotelSwitch, 'eth2', linuxRoamer, 'eth0');
  bench.connect(kermaric, 'GigabitEthernet0/1', kermaricDesk, 'eth0');
  bench.connect(ancelin, 'GE0/0/1', ancelinDesk, 'eth0');
  bench.connect(brezac, 'eth1', laboratory, 'eth0');

  const { core: backbone, treval, hotel, pointToPointMask: link, lanMask } = MILLS;
  await bench.shell(west, 'enable', 'configure terminal', 'hostname R-OUEST',
    ...routerInterface('GigabitEthernet0/0', treval.gateway, link),
    ...routerInterface('GigabitEthernet0/1', MILLS.extranet.gateway, link),
    ...routerInterface('GigabitEthernet0/2', backbone.west, backbone.mask),
    ...backboneRoute(hotel.subnet, backbone.north), ...backboneRoute(MILLS.kermaric.subnet, backbone.north),
    ...backboneRoute(MILLS.ancelin.subnet, backbone.east), ...backboneRoute(MILLS.brezac.subnet, backbone.east),
    'end', 'write memory');
  await bench.shell(north, 'enable', 'configure terminal', 'hostname R-NORD',
    ...routerInterface('GigabitEthernet0/0', hotel.gateway, link),
    ...routerInterface('GigabitEthernet0/1', MILLS.kermaric.gateway, link),
    ...routerInterface('GigabitEthernet0/2', backbone.north, backbone.mask),
    ...backboneRoute(treval.subnet, backbone.west), ...backboneRoute(MILLS.extranet.subnet, backbone.west),
    ...backboneRoute(MILLS.ancelin.subnet, backbone.east), ...backboneRoute(MILLS.brezac.subnet, backbone.east),
    'end', 'write memory');
  await bench.shell(east, 'enable', 'configure terminal', 'hostname R-EST',
    ...routerInterface('GigabitEthernet0/0', MILLS.ancelin.gateway, link),
    ...routerInterface('GigabitEthernet0/1', MILLS.brezac.gateway, link),
    ...routerInterface('GigabitEthernet0/2', backbone.east, backbone.mask),
    ...backboneRoute(treval.subnet, backbone.west), ...backboneRoute(MILLS.extranet.subnet, backbone.west),
    ...backboneRoute(hotel.subnet, backbone.north), ...backboneRoute(MILLS.kermaric.subnet, backbone.north),
    'end', 'write memory');
  await bench.shell(box, 'enable', 'configure terminal', 'hostname BOX-HOTEL',
    ...routerInterface('GigabitEthernet0/0', hotel.public, link, 'ip nat outside'),
    ...routerInterface('GigabitEthernet0/1', hotel.lanGateway, lanMask, 'ip nat inside'),
    `ip route 0.0.0.0 0.0.0.0 ${hotel.gateway}`,
    'access-list 1 permit 192.168.1.0 0.0.0.255', 'ip nat inside source list 1 interface GigabitEthernet0/0 overload',
    'end', 'write memory');

  await configureLinux(bench, listener, backbone.listener, backbone.prefix, backbone.west, [], 'ecoute');
  await configureWindows(bench, desk, treval.desk, 24, treval.lanGateway, [], 'PC-DIRECTION');
  await configureLinux(bench, erp, treval.server, 24, treval.lanGateway, [], 'srv-erp');
  await configureWindows(bench, windowsRoamer, hotel.windows, 24, hotel.lanGateway, [], 'NOMADE-WIN');
  await configureLinux(bench, linuxRoamer, hotel.linux, 24, hotel.lanGateway, [], 'nomade-lnx');
  await configureWindows(bench, kermaricDesk, MILLS.kermaric.desk, 24, MILLS.kermaric.lanGateway, [], 'PC-KERMARIC');
  await configureLinux(bench, ancelinDesk, MILLS.ancelin.desk, 24, MILLS.ancelin.lanGateway, [], 'pc-ancelin');
  await configureLinux(bench, extranet, MILLS.extranet.public, MILLS.extranet.prefix, MILLS.extranet.gateway, [], 'srv-extranet');
  await configureLinux(bench, laboratory, MILLS.brezac.server, 24, MILLS.brezac.lanGateway, [], 'srv-labo');
  await publishWebSite(bench, erp, 'Moulins de Treval - commandes de farine');
  await openExtranet(bench, extranet);
  await publishWebSite(bench, laboratory, 'Laboratoire de Brezac - analyses des bles');
  return { bench, devices };
}

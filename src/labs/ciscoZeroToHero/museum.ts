import { configureLinux, configureWindows } from '@/labs/ecommerceLumiere/hosts';
import { publishWebSite } from '@/labs/ecommerceLumiere/services';
import { LabWorkbench } from '@/labs/LabWorkbench';
import { loadDevicePlatform, type Equipment } from '@/network';
import { useNetworkStore } from '@/store/networkStore';
import { MUSEUM } from './plan';

export interface MuseumLab {
  readonly bench: LabWorkbench;
  readonly devices: ReadonlyMap<string, Equipment>;
}

const PREFIX = 24;
const { flat, operator, reserve } = MUSEUM;

export async function buildMuseum(): Promise<MuseumLab> {
  for (const platform of ['router-cisco', 'switch-generic', 'linux-pc', 'windows-pc'] as const) await loadDevicePlatform(platform);
  useNetworkStore.getState().clearAll();
  const bench = new LabWorkbench();
  const devices = new Map<string, Equipment>();
  const place = (type: Parameters<LabWorkbench['place']>[0], name: string, x: number, y: number): Equipment => {
    const device = bench.place(type, name, x, y);
    devices.set(name, device);
    return device;
  };
  const isp = place('router-cisco', 'R-FAI', 760, 60);
  const access = place('switch-generic', 'SW-OPERATEUR', 520, 60);
  const internet = place('linux-server', 'SRV-INTERNET', 980, 60);

  const edge = place('router-cisco', 'R-ORVALLE', 420, 180);
  const backup = place('router-cisco', 'R-SECOURS', 620, 180);
  const core = place('switch-cisco', 'SW-COEUR', 520, 300);
  const welcome = place('switch-cisco', 'SW-ACCUEIL', 320, 440);
  const workshop = place('switch-cisco', 'SW-ATELIER', 720, 440);

  const tickets = place('windows-pc', 'PC-BILLETTERIE', 160, 580);
  const visitor = place('linux-pc', 'PC-VISITEUR', 320, 580);
  const intruder = place('linux-pc', 'PC-INTRUS', 460, 580);
  const direction = place('windows-pc', 'PC-DIRECTION', 640, 580);
  const station = place('linux-pc', 'PC-RESEAU', 800, 580);
  const server = place('linux-server', 'SRV-MUSEE', 740, 300);

  const reserveRouter = place('router-cisco', 'R-RESERVES', 980, 220);
  const reserveSwitch = place('switch-cisco', 'SW-RESERVES', 980, 360);
  const reserveDesk = place('linux-pc', 'PC-RESERVES', 980, 500);

  bench.connect(isp, 'GigabitEthernet0/0', access, 'eth0');
  bench.connect(isp, 'GigabitEthernet0/1', reserveRouter, 'GigabitEthernet0/0');
  bench.connect(isp, 'GigabitEthernet0/2', internet, 'eth0');
  bench.connect(access, 'eth1', edge, 'GigabitEthernet0/0');
  bench.connect(access, 'eth2', backup, 'GigabitEthernet0/0');
  bench.connect(edge, 'GigabitEthernet0/1', core, 'GigabitEthernet0/1');
  bench.connect(backup, 'GigabitEthernet0/1', core, 'GigabitEthernet0/2');
  bench.connect(core, 'FastEthernet0/21', welcome, 'FastEthernet0/21');
  bench.connect(core, 'FastEthernet0/22', welcome, 'FastEthernet0/22');
  bench.connect(core, 'FastEthernet0/23', workshop, 'FastEthernet0/23');
  bench.connect(welcome, 'FastEthernet0/24', workshop, 'FastEthernet0/24');
  bench.connect(core, 'FastEthernet0/1', server, 'eth0');
  bench.connect(welcome, 'FastEthernet0/1', tickets, 'eth0');
  bench.connect(welcome, 'FastEthernet0/2', visitor, 'eth0');
  bench.connect(welcome, 'FastEthernet0/3', intruder, 'eth0');
  bench.connect(workshop, 'FastEthernet0/1', direction, 'eth0');
  bench.connect(workshop, 'FastEthernet0/2', station, 'eth0');
  bench.connect(edge, 'GigabitEthernet0/2', reserveRouter, 'GigabitEthernet0/2');
  bench.connect(reserveRouter, 'GigabitEthernet0/1', reserveSwitch, 'GigabitEthernet0/1');
  bench.connect(reserveSwitch, 'FastEthernet0/1', reserveDesk, 'eth0');

  await bench.shell(isp, 'enable', 'configure terminal', 'hostname R-FAI', 'no ip domain-lookup',
    'interface GigabitEthernet0/0', 'description Clients : Musee d Orvalle', `ip address ${operator.museumSide} ${operator.museumMask}`, 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'description Clients : Reserves du musee', `ip address ${operator.reserveSide} ${operator.reserveMask}`, 'no shutdown', 'exit',
    'interface GigabitEthernet0/2', 'description Internet', `ip address ${operator.webSide} ${MUSEUM.mask}`, 'no shutdown', 'exit',
    'end', 'write memory');

  await configureLinux(bench, internet, operator.web, PREFIX, operator.webSide, [], 'srv-internet');
  await configureLinux(bench, station, flat.admin, PREFIX, flat.gateway, [], 'pc-reseau');
  await configureLinux(bench, server, flat.server, PREFIX, flat.gateway, [], 'srv-musee');
  await configureWindows(bench, tickets, flat.tickets, PREFIX, flat.gateway, [], 'PC-BILLETTERIE');
  await configureWindows(bench, direction, flat.direction, PREFIX, flat.gateway, [], 'PC-DIRECTION');
  await configureLinux(bench, visitor, flat.visitor, PREFIX, flat.gateway, [], 'pc-visiteur');
  await bench.shell(intruder, 'sudo hostnamectl set-hostname pc-intrus');
  await configureLinux(bench, reserveDesk, reserve.desk, PREFIX, reserve.gateway, [], 'pc-reserves');
  await publishWebSite(bench, internet, 'Gazette des Musees - edition du jour');
  await publishWebSite(bench, server, 'Musee des Automates - caisse et reservations');
  return { bench, devices };
}

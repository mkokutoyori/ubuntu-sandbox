import { loadDevicePlatform } from '@/network';
import type { Equipment } from '@/network';
import { useNetworkStore } from '@/store/networkStore';
import { LabWorkbench } from '../LabWorkbench';
import { configureLinux } from '../ecommerceLumiere/hosts';
import { publishWebSite } from '../ecommerceLumiere/services';
import type { CampusLab } from './campus';

export const HEADQUARTERS_PROJECT = 'FortiGate de zero a heros - Siege de Port-Aurel';
export const HEADQUARTERS_DEVICES = [
  'FGT-SRG', 'R-OPN', 'R-OPS', 'SW-ECH', 'EXTERNE', 'SW-SRG', 'PC-SRG', 'SRV-SUP', 'SRV-PUB', 'PC-FILIALE',
] as const;

export const HEADQUARTERS = {
  lan: { gateway: '10.70.10.1', host: '10.70.10.10', supervision: '10.70.10.20' },
  dmz: { gateway: '203.0.113.1', web: '203.0.113.10', prefix: 25 },
  subsidiary: { gateway: '10.80.10.1', host: '10.80.10.10' },
  north: { fortigate: '198.18.10.2', router: '198.18.10.1', as: 64501, exchange: '198.51.100.1' },
  south: { fortigate: '198.18.20.2', router: '198.18.20.1', as: 64502, exchange: '198.51.100.2' },
  outside: { host: '198.51.100.50', prefix: 24 },
  bankAs: 64500,
  v6: { link: '2001:db8:f1::', lan: '2001:db8:70:10::', dmz: '2001:db8:70:20::', outside: '2001:db8:cafe::' },
} as const;

const SLASH_30 = '255.255.255.252';

async function configureOperator(
  bench: LabWorkbench, router: Equipment, name: string,
  side: typeof HEADQUARTERS.north | typeof HEADQUARTERS.south, peer: typeof HEADQUARTERS.north | typeof HEADQUARTERS.south, extra: readonly string[],
): Promise<void> {
  await bench.shell(
    router,
    'enable', 'configure terminal', `hostname ${name}`, ...extra,
    'interface GigabitEthernet0/0', `ip address ${side.router} ${SLASH_30}`, 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', `ip address ${side.exchange} 255.255.255.0`, 'no shutdown', 'exit',
    `router bgp ${side.as}`, `bgp router-id ${side.exchange}`, 'timers bgp 10 30',
    `neighbor ${side.fortigate} remote-as ${HEADQUARTERS.bankAs}`, `neighbor ${peer.exchange} remote-as ${peer.as}`,
    'network 198.51.100.0 mask 255.255.255.0', 'exit',
    'end',
  );
}

export async function buildHeadquartersLab(): Promise<CampusLab> {
  await loadDevicePlatform('firewall-fortinet');
  useNetworkStore.getState().clearAll();
  const bench = new LabWorkbench();
  const devices = new Map<string, Equipment>();
  const place = (type: Parameters<LabWorkbench['place']>[0], name: string, x: number, y: number): Equipment => {
    const device = bench.place(type, name, x, y);
    devices.set(name, device);
    return device;
  };
  const fgt = place('firewall-fortinet', 'FGT-SRG', 420, 240);
  const north = place('router-cisco', 'R-OPN', 620, 100);
  const south = place('router-cisco', 'R-OPS', 620, 380);
  const exchange = place('switch-generic', 'SW-ECH', 800, 240);
  const outside = place('linux-server', 'EXTERNE', 980, 240);
  const access = place('switch-cisco', 'SW-SRG', 240, 160);
  const desk = place('linux-pc', 'PC-SRG', 80, 80);
  const supervision = place('linux-server', 'SRV-SUP', 80, 220);
  const web = place('linux-server', 'SRV-PUB', 420, 420);
  const subsidiary = place('linux-pc', 'PC-FILIALE', 200, 420);

  bench.connect(desk, 'eth0', access, 'FastEthernet0/1');
  bench.connect(supervision, 'eth0', access, 'FastEthernet0/2');
  bench.connect(access, 'FastEthernet0/24', fgt, 'port1');
  bench.connect(web, 'eth0', fgt, 'port2');
  bench.connect(subsidiary, 'eth0', fgt, 'port3');
  bench.connect(fgt, 'wan1', north, 'GigabitEthernet0/0');
  bench.connect(fgt, 'wan2', south, 'GigabitEthernet0/0');
  bench.connect(north, 'GigabitEthernet0/1', exchange, 'eth0');
  bench.connect(south, 'GigabitEthernet0/1', exchange, 'eth1');
  bench.connect(outside, 'eth0', exchange, 'eth2');

  const { v6 } = HEADQUARTERS;
  await configureOperator(bench, north, 'R-OPN', HEADQUARTERS.north, HEADQUARTERS.south, [
    'ipv6 unicast-routing',
    'interface GigabitEthernet0/0', `ipv6 address ${v6.link}1/64`, 'exit',
    'interface GigabitEthernet0/1', `ipv6 address ${v6.outside}1/64`, 'exit',
    `ipv6 route 2001:db8:70::/48 ${v6.link}2`,
  ]);
  await configureOperator(bench, south, 'R-OPS', HEADQUARTERS.south, HEADQUARTERS.north, []);
  await bench.shell(access, 'enable', 'configure terminal', 'hostname SW-SRG', 'end');
  await configureLinux(bench, desk, HEADQUARTERS.lan.host, 24, HEADQUARTERS.lan.gateway, [], 'pc-srg');
  await configureLinux(bench, supervision, HEADQUARTERS.lan.supervision, 24, HEADQUARTERS.lan.gateway, [], 'srv-sup');
  await configureLinux(bench, web, HEADQUARTERS.dmz.web, HEADQUARTERS.dmz.prefix, HEADQUARTERS.dmz.gateway, [], 'srv-pub');
  await configureLinux(bench, subsidiary, HEADQUARTERS.subsidiary.host, 24, HEADQUARTERS.subsidiary.gateway, [], 'pc-filiale');
  await configureLinux(bench, outside, HEADQUARTERS.outside.host, HEADQUARTERS.outside.prefix, HEADQUARTERS.north.exchange, [], 'externe');
  await bench.shell(outside, `sudo ip -6 addr add ${v6.outside}50/64 dev eth0`, `sudo ip -6 route add default via ${v6.outside}1`);
  await publishWebSite(bench, web, 'Caisse de Brumevent - site public');
  await publishWebSite(bench, outside, 'Un site sur Internet');
  for (const server of [web, outside]) {
    await bench.shell(server, "sudo sed -i 's/listen 80 default_server;/listen 80 default_server;\\n    listen [::]:80 default_server;/' /etc/nginx/sites-available/site.conf", 'sudo systemctl restart nginx');
  }
  return { bench, devices };
}

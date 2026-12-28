import { loadDevicePlatform } from '@/network';
import type { Equipment } from '@/network';
import { useNetworkStore } from '@/store/networkStore';
import { LabWorkbench } from '../LabWorkbench';
import { configureLinux } from '../ecommerceLumiere/hosts';
import type { CampusLab } from './campus';

export const HA_ROUTING_DEVICES = ['FGT-A', 'FGT-B', 'SW-HA-LAN', 'SW-HA-REGION', 'PC-HA', 'R-REGION', 'SRV-REGION'] as const;

export const HA_ROUTING = {
  lan: { gateway: '192.168.10.1', host: '192.168.10.10', prefix: 24 },
  link: { cluster: '10.80.1.1', router: '10.80.1.2', mask: '255.255.255.0' },
  region: { gateway: '10.80.0.1', host: '10.80.0.10', mask: '255.255.255.0', prefix: 24 },
} as const;

const memberConfiguration = (hostname: string, priority: number): string[] => [
  'config system global', `set hostname ${hostname}`, 'end',
  'config system interface',
  'edit "port1"', 'set alias "LAN"', 'set mode static', `set ip ${HA_ROUTING.lan.gateway} 255.255.255.0`, 'set allowaccess ping', 'next',
  'edit "port2"', 'set alias "REGION"', 'set mode static', `set ip ${HA_ROUTING.link.cluster} ${HA_ROUTING.link.mask}`, 'set allowaccess ping', 'next', 'end',
  'config firewall policy', 'edit 1', 'set name "LAN-vers-REGION"', 'set srcintf "port1"', 'set dstintf "port2"', 'set srcaddr "all"', 'set dstaddr "all"',
  'set service "ALL"', 'set action accept', 'set schedule "always"', 'next', 'end',
  'config system ha', 'set group-name "CLUSTER-BRUMEVENT"', 'set mode a-p', 'set password "HAdeBrumevent2026!"', 'set hbdev "port5" 50 "port6" 100',
  'set session-pickup enable', `set priority ${priority}`, 'set override disable', 'set ha-uptime-diff-margin 10', 'set monitor "port1" "port2"', 'end',
];

export async function buildHaRoutingLab(): Promise<CampusLab> {
  await loadDevicePlatform('firewall-fortinet');
  useNetworkStore.getState().clearAll();
  const bench = new LabWorkbench();
  const devices = new Map<string, Equipment>();
  const place = (type: Parameters<LabWorkbench['place']>[0], name: string, x: number, y: number): Equipment => {
    const device = bench.place(type, name, x, y);
    devices.set(name, device);
    return device;
  };
  const a = place('firewall-fortinet', 'FGT-A', 400, 120);
  const b = place('firewall-fortinet', 'FGT-B', 400, 320);
  const lan = place('switch-generic', 'SW-HA-LAN', 200, 220);
  const uplink = place('switch-generic', 'SW-HA-REGION', 600, 220);
  const pc = place('linux-pc', 'PC-HA', 40, 220);
  const router = place('router-cisco', 'R-REGION', 760, 220);
  const server = place('linux-server', 'SRV-REGION', 920, 220);

  bench.connect(a, 'port5', b, 'port5');
  bench.connect(a, 'port6', b, 'port6');
  bench.connect(a, 'port1', lan, 'eth0');
  bench.connect(b, 'port1', lan, 'eth1');
  bench.connect(pc, 'eth0', lan, 'eth2');
  bench.connect(a, 'port2', uplink, 'eth0');
  bench.connect(b, 'port2', uplink, 'eth1');
  bench.connect(router, 'GigabitEthernet0/0', uplink, 'eth2');
  bench.connect(server, 'eth0', router, 'GigabitEthernet0/1');

  const { lan: agency, link, region } = HA_ROUTING;
  await configureLinux(bench, pc, agency.host, agency.prefix, agency.gateway, [agency.gateway], 'pc-ha');
  await configureLinux(bench, server, region.host, region.prefix, region.gateway, [region.gateway], 'srv-region');
  await bench.shell(
    router,
    'enable', 'configure terminal', 'hostname R-REGION',
    'interface GigabitEthernet0/0', `ip address ${link.router} ${link.mask}`, 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', `ip address ${region.gateway} ${region.mask}`, 'no shutdown', 'exit',
    'router ospf 1', 'router-id 10.255.80.1', 'passive-interface GigabitEthernet0/1',
    'network 10.80.0.0 0.0.0.255 area 0', 'network 10.80.1.0 0.0.0.255 area 0', 'end',
  );
  await bench.shell(a, ...memberConfiguration('FGT-A', 200));
  await bench.shell(b, ...memberConfiguration('FGT-B', 100));
  return { bench, devices };
}

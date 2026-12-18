import { loadDevicePlatform } from '@/network';
import type { Equipment } from '@/network';
import { useNetworkStore } from '@/store/networkStore';
import { LabWorkbench } from '../LabWorkbench';
import { configureLinux } from '../ecommerceLumiere/hosts';
import type { CampusLab } from './campus';

export const HA_PROJECT = 'FortiGate de zero a heros - Cluster de Brumevent';
export const HA_DEVICES = ['FGT-A', 'FGT-B', 'SW-HA-LAN', 'SW-HA-DMZ', 'PC-HA', 'SRV-HA'] as const;

export const HA = {
  lan: { gateway: '192.168.10.1', host: '192.168.10.10', prefix: 24 },
  dmz: { gateway: '192.168.20.1', host: '192.168.20.10', prefix: 24 },
} as const;

export async function buildHaLab(): Promise<CampusLab> {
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
  const swLan = place('switch-generic', 'SW-HA-LAN', 200, 220);
  const swDmz = place('switch-generic', 'SW-HA-DMZ', 600, 220);
  const pc = place('linux-pc', 'PC-HA', 40, 220);
  const server = place('linux-server', 'SRV-HA', 780, 220);

  bench.connect(a, 'port5', b, 'port5');
  bench.connect(a, 'port6', b, 'port6');
  bench.connect(a, 'port1', swLan, 'eth0');
  bench.connect(b, 'port1', swLan, 'eth1');
  bench.connect(a, 'port2', swDmz, 'eth0');
  bench.connect(b, 'port2', swDmz, 'eth1');
  bench.connect(pc, 'eth0', swLan, 'eth2');
  bench.connect(server, 'eth0', swDmz, 'eth2');

  await configureLinux(bench, pc, HA.lan.host, HA.lan.prefix, HA.lan.gateway, [HA.lan.gateway], 'pc-ha');
  await configureLinux(bench, server, HA.dmz.host, HA.dmz.prefix, HA.dmz.gateway, [HA.dmz.gateway], 'srv-ha');
  return { bench, devices };
}

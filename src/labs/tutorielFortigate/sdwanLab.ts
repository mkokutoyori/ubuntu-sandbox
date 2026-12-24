import { loadDevicePlatform } from '@/network';
import type { Equipment } from '@/network';
import { useNetworkStore } from '@/store/networkStore';
import { LabWorkbench } from '../LabWorkbench';
import { configureLinux } from '../ecommerceLumiere/hosts';
import type { CampusLab } from './campus';

export const SDWAN_PROJECT = 'FortiGate de zero a heros - Sombreval (deux liens)';
export const SDWAN_DEVICES = ['FGT-SD', 'R-OPA', 'R-OPB', 'SW-DORSALE', 'CIBLE', 'PC-SD'] as const;

export const SDWAN = {
  lan: { gateway: '192.168.40.1', host: '192.168.40.10', prefix: 24 },
  linkA: { fortigate: '198.18.1.2', gateway: '198.18.1.1', mask: '255.255.255.252', backbone: '100.64.0.1' },
  linkB: { fortigate: '198.18.2.2', gateway: '198.18.2.1', mask: '255.255.255.252', backbone: '100.64.0.2' },
  probes: ['100.64.0.10', '100.64.0.11'],
} as const;

export async function buildSdwanLab(): Promise<CampusLab> {
  await loadDevicePlatform('firewall-fortinet');
  useNetworkStore.getState().clearAll();
  const bench = new LabWorkbench();
  const devices = new Map<string, Equipment>();
  const place = (type: Parameters<LabWorkbench['place']>[0], name: string, x: number, y: number): Equipment => {
    const device = bench.place(type, name, x, y);
    devices.set(name, device);
    return device;
  };
  const fgt = place('firewall-fortinet', 'FGT-SD', 300, 200);
  const opA = place('router-cisco', 'R-OPA', 500, 100);
  const opB = place('router-cisco', 'R-OPB', 500, 300);
  const backbone = place('switch-generic', 'SW-DORSALE', 700, 200);
  const target = place('linux-server', 'CIBLE', 880, 200);
  const pc = place('linux-pc', 'PC-SD', 100, 200);

  bench.connect(pc, 'eth0', fgt, 'port2');
  bench.connect(fgt, 'port1', opA, 'GigabitEthernet0/0');
  bench.connect(fgt, 'port4', opB, 'GigabitEthernet0/0');
  bench.connect(opA, 'GigabitEthernet0/1', backbone, 'eth0');
  bench.connect(opB, 'GigabitEthernet0/1', backbone, 'eth1');
  bench.connect(target, 'eth0', backbone, 'eth2');

  for (const [router, name, link] of [[opA, 'R-OPA', SDWAN.linkA], [opB, 'R-OPB', SDWAN.linkB]] as const) {
    await bench.shell(
      router,
      'enable', 'configure terminal', `hostname ${name}`,
      'interface GigabitEthernet0/0', `ip address ${link.gateway} ${link.mask}`, 'no shutdown', 'exit',
      'interface GigabitEthernet0/1', `ip address ${link.backbone} 255.255.255.0`, 'no shutdown', 'exit',
      `ip route 192.168.40.0 255.255.255.0 ${link.fortigate}`,
      'end',
    );
  }
  await configureLinux(bench, pc, SDWAN.lan.host, SDWAN.lan.prefix, SDWAN.lan.gateway, [SDWAN.lan.gateway], 'pc-sd');
  await bench.shell(
    target,
    'sudo ip addr add 100.64.0.10/24 dev eth0', 'sudo ip addr add 100.64.0.11/24 dev eth0',
    'sudo ip route add 198.18.1.0/30 via 100.64.0.1', 'sudo ip route add 198.18.2.0/30 via 100.64.0.2',
  );
  return { bench, devices };
}

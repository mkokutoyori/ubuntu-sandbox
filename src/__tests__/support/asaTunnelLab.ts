import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { AsaShell } from '@/network/devices/firewall/vendors/asa/AsaShell';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import type { Port } from '@/network/hardware/Port';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';

export interface AsaSite {
  readonly fw: AsaFirewall;
  readonly run: (...lines: string[]) => string;
  readonly host: LinuxPC;
}

export interface Side { readonly outside: string; readonly network: string; readonly peer: string; readonly remote: string }

export const LEFT: Side = { outside: '203.0.113.1', network: '10.1.1', peer: '203.0.113.2', remote: '10.2.2' };
export const RIGHT: Side = { outside: '203.0.113.2', network: '10.2.2', peer: '203.0.113.1', remote: '10.1.1' };

export function resetLab(): void { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); }

export async function hostBehind(name: string, port: Port, network: string): Promise<LinuxPC> {
  const pc = new LinuxPC('linux-pc', name, 0, 0);
  new Cable(name).connect(pc.getPort('eth0')!, port);
  for (const line of ['ip link set eth0 up', `ip addr add ${network}.10/24 dev eth0`, `ip route add default via ${network}.1`]) await pc.executeCommand(`sudo ${line}`);
  return pc;
}

export async function asaSite(name: string, side: Side): Promise<AsaSite> {
  const fw = new AsaFirewall('firewall-cisco', name, 0, 0);
  const shell = new AsaShell(fw);
  const run = (...lines: string[]): string => lines.reduce((_, line) => {
    const answer = shell.execute(line);
    if (/^ERROR|% (Invalid|Incomplete|Ambiguous)/m.test(answer) && lines.length > 1) throw new Error(`${line} -> ${answer}`);
    return answer;
  }, '');
  run('enable', 'configure terminal', `hostname ${name}`,
    'interface GigabitEthernet0/0', 'nameif inside', `ip address ${side.network}.1 255.255.255.0`, 'no shutdown',
    'interface GigabitEthernet0/1', 'nameif outside', `ip address ${side.outside} 255.255.255.0`, 'no shutdown', 'exit',
    `route outside 0.0.0.0 0.0.0.0 ${side.peer}`,
    `access-list VPN extended permit ip ${side.network}.0 255.255.255.0 ${side.remote}.0 255.255.255.0`);
  return { fw, run, host: await hostBehind(`${name}-PC`, fw.getPort('GigabitEthernet0/0')!, side.network) };
}

export const IKEV1 = (peer: string, key = 'Secret123'): string[] => [
  'crypto ikev1 policy 10', 'authentication pre-share', 'encryption aes-256', 'hash sha', 'group 14', 'lifetime 86400', 'exit',
  'crypto ikev1 enable outside', 'crypto ipsec ikev1 transform-set TS esp-aes-256 esp-sha-hmac',
  `tunnel-group ${peer} type ipsec-l2l`, `tunnel-group ${peer} ipsec-attributes`, `ikev1 pre-shared-key ${key}`, 'exit',
  'crypto map CMAP 10 match address VPN', `crypto map CMAP 10 set peer ${peer}`, 'crypto map CMAP 10 set ikev1 transform-set TS',
  'crypto map CMAP interface outside',
];

export const IKEV2 = (peer: string, local = 'LocalKey', remote = 'LocalKey'): string[] => [
  'crypto ikev2 policy 1', 'encryption aes-256', 'integrity sha256', 'group 19', 'prf sha256', 'lifetime seconds 86400', 'exit',
  'crypto ikev2 enable outside', 'crypto ipsec ikev2 ipsec-proposal PROP', 'protocol esp encryption aes-256', 'protocol esp integrity sha-256', 'exit',
  `tunnel-group ${peer} type ipsec-l2l`, `tunnel-group ${peer} ipsec-attributes`, `ikev2 local-authentication pre-shared-key ${local}`,
  `ikev2 remote-authentication pre-shared-key ${remote}`, 'exit',
  'crypto map CMAP 10 match address VPN', `crypto map CMAP 10 set peer ${peer}`, 'crypto map CMAP 10 set ikev2 ipsec-proposal PROP',
  'crypto map CMAP interface outside',
];

export function joinOutside(left: Port, right: Port): Cable {
  const cable = new Cable('wan');
  cable.connect(left, right);
  return cable;
}

export async function twoSites(): Promise<{ left: AsaSite; right: AsaSite; wan: Cable }> {
  resetLab();
  const left = await asaSite('ASA1', LEFT);
  const right = await asaSite('ASA2', RIGHT);
  return { left, right, wan: joinOutside(left.fw.getPort('GigabitEthernet0/1')!, right.fw.getPort('GigabitEthernet0/1')!) };
}

export const reaches = async (from: LinuxPC, address: string, count = 2): Promise<boolean> => (
  !/ 0 received|100% packet loss/.test(await from.executeCommand(`ping -c ${count} -W 1 ${address}`)));

/**
 * A FortiGate VLAN interface (`edit "port1.10"`, `set interface "port1"`, `set vlanid 10`) receives the frames tagged 10 on its parent and
 * sends its own frames tagged 10 there, through the 802.1Q sub-interface table the Linux and Windows hosts use
 * (src/network/layers/link/vlan/VlanSubInterfaces.ts). A frame tagged with a VID that no VLAN interface carries is not handed to ARP or IP
 * in NAT mode, as the Linux kernel FortiOS runs on marks it PACKET_OTHERHOST.
 *
 * MESURÉ avant correctif (git stash de src/network, la sonde gardée) : 6 cas sur 8 tombent. Un PC d'un VLAN d'accès 10 derrière un
 * trunk Catalyst appelait 192.168.10.1 par ARP trois fois et recevait `Destination Host Unreachable`; `type`, `interface` et `vlanid`
 * étaient transmis à applyInterface et jamais lus ; un hôte du VLAN 30, que le pare-feu ne porte pas, était appris dans `get system arp`
 * sur port1 comme s'il était dans le VLAN natif (son ping échouait quand même : la réponse partait non étiquetée dans le VLAN natif).
 * Passent dans les deux états : le TÉMOIN (le VLAN natif, non étiqueté, joint port1 : le labo est sain) et l'isolation sans politique
 * (rien ne passait avant, et rien ne doit passer après).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

interface Cmd { executeCommand(cmd: string): Promise<string> }

async function type(device: Cmd, commands: readonly string[]): Promise<string[]> {
  const out: string[] = [];
  for (const command of commands) out.push(await device.executeCommand(command));
  return out;
}

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
});

const PASSES = /(?<![0-9])0% packet loss/;
const FAILS = /100% packet loss|Destination Host Unreachable/;

async function host(name: string, address: string, gateway: string): Promise<LinuxPC> {
  const pc = new LinuxPC('linux-pc', name, 0, 0);
  await type(pc, ['sudo ip link set eth0 up', `sudo ip addr add ${address} dev eth0`, `sudo ip route add default via ${gateway}`]);
  return pc;
}

async function laboratory() {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const sw = new CiscoSwitch('switch-cisco', 'SW', 12, 0, 0);
  const native = await host('PC-NATIF', '192.168.1.10/24', '192.168.1.1');
  const ten = await host('PC-10', '192.168.10.50/24', '192.168.10.1');
  const twenty = await host('PC-20', '192.168.20.50/24', '192.168.20.1');
  const thirty = await host('PC-30', '192.168.1.30/24', '192.168.1.1');
  const direct = new LinuxPC('linux-pc', 'PC-DIRECT', 0, 0);
  new Cable('trunk').connect(sw.getPort('FastEthernet0/1')!, fgt.getPort('port1')!);
  new Cable('natif').connect(native.getPort('eth0')!, sw.getPort('FastEthernet0/2')!);
  new Cable('v10').connect(ten.getPort('eth0')!, sw.getPort('FastEthernet0/3')!);
  new Cable('v20').connect(twenty.getPort('eth0')!, sw.getPort('FastEthernet0/4')!);
  new Cable('v30').connect(thirty.getPort('eth0')!, sw.getPort('FastEthernet0/5')!);
  new Cable('direct').connect(direct.getPort('eth0')!, fgt.getPort('port2')!);
  await type(sw, [
    'enable', 'configure terminal',
    'interface FastEthernet0/1', 'switchport mode trunk', 'exit',
    'interface FastEthernet0/3', 'switchport mode access', 'switchport access vlan 10', 'exit',
    'interface FastEthernet0/4', 'switchport mode access', 'switchport access vlan 20', 'exit',
    'interface FastEthernet0/5', 'switchport mode access', 'switchport access vlan 30', 'end',
  ]);
  await type(direct, [
    'sudo ip link set eth0 up',
    'sudo ip link add link eth0 name eth0.40 type vlan id 40',
    'sudo ip link set eth0.40 up',
    'sudo ip addr add 192.168.40.50/24 dev eth0.40',
  ]);
  await type(fgt, [
    'config system interface',
    'edit "port1"', 'set mode static', 'set ip 192.168.1.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit "port1.10"', 'set vdom "root"', 'set interface "port1"', 'set vlanid 10', 'set ip 192.168.10.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit "port1.20"', 'set vdom "root"', 'set interface "port1"', 'set vlanid 20', 'set ip 192.168.20.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit "port2.40"', 'set vdom "root"', 'set interface "port2"', 'set vlanid 40', 'set ip 192.168.40.1 255.255.255.0', 'set allowaccess ping', 'next',
    'end',
  ]);
  return { fgt, native, ten, twenty, thirty, direct };
}

const POLICY_10_TO_20 = [
  'config firewall policy', 'edit 10',
  'set srcintf "port1.10"', 'set dstintf "port1.20"', 'set srcaddr "all"', 'set dstaddr "all"',
  'set action accept', 'set schedule "always"', 'set service "PING"', 'next', 'end',
];

describe('FortiGate 802.1Q VLAN interfaces carry tagged traffic', () => {
  it('WITNESS: the native VLAN, untagged on the trunk, reaches port1', async () => {
    const { native } = await laboratory();
    expect(await native.executeCommand('ping -c 2 192.168.1.1')).toMatch(PASSES);
  });

  it('a host of access VLAN 10 behind the trunk reaches port1.10', async () => {
    const { ten } = await laboratory();
    expect(await ten.executeCommand('ping -c 2 192.168.10.1')).toMatch(PASSES);
  });

  it('the FortiGate learns that host on port1.10, not on port1', async () => {
    const { fgt, ten } = await laboratory();
    await ten.executeCommand('ping -c 1 192.168.10.1');
    expect(await fgt.executeCommand('get system arp')).toMatch(/192\.168\.10\.50\s+\d+\s+[0-9a-f:]{17}\s+port1\.10/);
  });

  it('a Linux VLAN sub-interface cabled straight to port2 reaches port2.40', async () => {
    const { direct } = await laboratory();
    expect(await direct.executeCommand('ping -c 2 192.168.40.1')).toMatch(PASSES);
  });

  it('a policy port1.10 -> port1.20 routes VLAN 10 to VLAN 20 through the same trunk', async () => {
    const { fgt, ten } = await laboratory();
    await type(fgt, POLICY_10_TO_20);
    expect(await ten.executeCommand('ping -c 2 192.168.20.50')).toMatch(PASSES);
  });

  it('without that policy VLAN 10 does not reach VLAN 20', async () => {
    const { ten } = await laboratory();
    expect(await ten.executeCommand('ping -c 2 -W 1 192.168.20.50')).toMatch(FAILS);
  });

  it('a host of VLAN 30, which the FortiGate does not carry, neither reaches port1 nor is learned on it', async () => {
    const { fgt, thirty } = await laboratory();
    expect(await thirty.executeCommand('ping -c 2 -W 1 192.168.1.1')).toMatch(FAILS);
    expect(await fgt.executeCommand('get system arp')).not.toContain('192.168.1.30');
  });

  it('a deleted VLAN interface stops answering', async () => {
    const { fgt, ten } = await laboratory();
    expect(await ten.executeCommand('ping -c 1 192.168.10.1')).toMatch(PASSES);
    await type(fgt, ['config firewall address', 'delete "port1.10 address"', 'end', 'config system interface', 'delete "port1.10"', 'end']);
    expect(await ten.executeCommand('ping -c 2 -W 1 192.168.10.1')).toMatch(FAILS);
  });
});

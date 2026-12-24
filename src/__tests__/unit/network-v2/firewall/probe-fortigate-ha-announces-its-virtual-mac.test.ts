/**
 * Joining an FGCP cluster changes the MAC address of every data interface (the virtual MAC of the group); the member elected primary
 * announces it with a gratuitous ARP (as a real FortiGate does at every election, not only at a takeover), so a host that resolved the gateway BEFORE the cluster formed keeps reaching it.
 *
 * MESURÉ avant correctif (git stash de src/network) : 1 cas sur 2 tombe — le ping du poste, dont le cache ARP avait été rempli avant
 * `config system ha`, perdait 100 % des paquets ; le témoin (un poste qui n'avait rien résolu avant) passe dans les deux états.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

interface Cmd { executeCommand(cmd: string): Promise<string> }

async function type(device: Cmd, commands: string[]): Promise<void> {
  for (const command of commands) await device.executeCommand(command);
}

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
});

async function laboratory() {
  const primary = new FortiGate('firewall-fortinet', 'FGT-A', 0, -60);
  const secondary = new FortiGate('firewall-fortinet', 'FGT-B', 0, 60);
  const pc = new LinuxPC('linux-pc', 'PC', -200, 0);
  const lan = new GenericSwitch('switch-generic', 'SW', 8, -100, 0);
  new Cable('hb1').connect(primary.getPort('port5')!, secondary.getPort('port5')!);
  new Cable('hb2').connect(primary.getPort('port6')!, secondary.getPort('port6')!);
  new Cable('a').connect(primary.getPort('port1')!, lan.getPort('eth0')!);
  new Cable('b').connect(secondary.getPort('port1')!, lan.getPort('eth1')!);
  new Cable('p').connect(pc.getPort('eth0')!, lan.getPort('eth2')!);
  await type(pc, ['sudo ip link set eth0 up', 'sudo ip addr add 192.168.10.10/24 dev eth0', 'sudo ip route add default via 192.168.10.1']);
  for (const fgt of [primary, secondary]) {
    await type(fgt, ['config system interface', 'edit "port1"', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'set allowaccess ping', 'next', 'end']);
  }
  return { primary, secondary, pc };
}

const ha = (priority: number): string[] => ['config system ha', 'set group-name "C"', 'set mode a-p', 'set password "HALab2026!"', 'set hbdev "port5" 50 "port6" 100',
  `set priority ${priority}`, 'set override disable', 'set monitor "port1"', 'end'];

async function formCluster(primary: FortiGate, secondary: FortiGate): Promise<void> {
  await type(primary, ha(200));
  await type(secondary, ha(100));
  for (let round = 0; round < 4; round++) { primary.getHa().tick(); secondary.getHa().tick(); }
}

describe('joining a cluster announces the virtual MAC', () => {
  it('witness: a host that had resolved nothing reaches the gateway after the cluster formed', async () => {
    const { primary, secondary, pc } = await laboratory();
    await formCluster(primary, secondary);
    expect(await pc.executeCommand('ping -c 1 192.168.10.1')).toMatch(/1 received/);
  });

  it('a host that resolved the gateway before the cluster still reaches it', async () => {
    const { primary, secondary, pc } = await laboratory();
    expect(await pc.executeCommand('ping -c 1 192.168.10.1')).toMatch(/1 received/);
    await formCluster(primary, secondary);
    expect(await pc.executeCommand('ping -c 1 192.168.10.1')).toMatch(/1 received/);
  });
});

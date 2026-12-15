/**
 * An SD-WAN health check probes continuously: reading `diagnose sys sdwan health-check` after the clock has moved shows what the probes
 * measured meanwhile, with no one calling the prober by hand (the simulator had no timer, so the view stayed on the initial
 * `state(dead)` forever). The probes owed since the configuration are replayed when the view is read (at most 12 rounds).
 *
 * MESURÉ avant correctif (git stash de src/network) : 1 cas sur 2 tombe — après 30 s d'horloge la sonde restait `dead` ; le témoin
 * (sans temps écoulé la vue est la valeur initiale, `dead`) passe dans les deux états.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Cmd { executeCommand(cmd: string): Promise<string> }

async function type(device: Cmd, commands: string[]): Promise<void> {
  for (const command of commands) await device.executeCommand(command);
}

let clock: VirtualTimeScheduler;

beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
});

async function laboratory() {
  const fgt = new FortiGate('firewall-fortinet', 'FGT-01', 0, 0);
  const router = new CiscoRouter('R1', 100, 0);
  const target = new LinuxServer('linux-server', 'CIBLE', 200, 0);
  new Cable('a').connect(fgt.getPort('port1')!, router.getPort('GigabitEthernet0/0')!);
  new Cable('b').connect(router.getPort('GigabitEthernet0/1')!, target.getPort('eth0')!);
  await type(router, ['enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 198.18.1.1 255.255.255.252', 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'ip address 100.64.0.1 255.255.255.0', 'no shutdown', 'exit', 'end']);
  await type(target, ['ip addr add 100.64.0.10/24 dev eth0', 'ip link set eth0 up', 'ip route add 198.18.1.0/30 via 100.64.0.1']);
  await type(fgt, [
    'config system interface', 'edit "port1"', 'set mode static', 'set ip 198.18.1.2 255.255.255.252', 'set allowaccess ping', 'next', 'end',
    'config system sdwan', 'set status enable', 'config zone', 'edit "Z"', 'next', 'end',
    'config members', 'edit 1', 'set interface "port1"', 'set zone "Z"', 'set gateway 198.18.1.1', 'next', 'end',
    'config health-check', 'edit "Q"', 'set server "100.64.0.10"', 'set protocol ping', 'set interval 500', 'set failtime 5', 'set recoverytime 5', 'set members 1', 'next', 'end', 'end',
  ]);
  return { fgt };
}

describe('SD-WAN probes while the clock moves', () => {
  it('witness: right after the configuration the view is the initial one', async () => {
    const { fgt } = await laboratory();
    expect(await fgt.executeCommand('diagnose sys sdwan health-check')).toMatch(/Seq\(1 port1\): state\(dead\)/);
  });

  it('after 30 seconds of clock the link measured by the probes is alive', async () => {
    const { fgt } = await laboratory();
    clock.advance(30_000);
    expect(await fgt.executeCommand('diagnose sys sdwan health-check')).toMatch(/Seq\(1 port1\): state\(alive\), packet-loss\(0\.000%\)/);
  });
});

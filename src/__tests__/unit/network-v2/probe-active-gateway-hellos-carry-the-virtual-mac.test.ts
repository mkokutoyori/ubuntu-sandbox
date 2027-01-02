/*
 * Measured in the Cisco book, lab 04: once the HSRP standby router had been active for a few seconds and given the role back, the switch
 * kept the virtual MAC address on the port of the standby router, and every frame sent to the gateway went to the router that drops it.
 * The active router sent its Hello messages from its own MAC address, so nothing taught the switch where the virtual address had gone.
 * RFC 2281 section 6: « If and only if the router is in the Active state, the router MUST use the group's virtual MAC address as the source
 * MAC address for its Hello messages ». RFC 5798 section 7.2: VRRP packets are transmitted with the virtual router MAC address as source.
 *
 * Before the fix three cases fall: the two source addresses and the switch that learns the address again. « the standby router speaks from
 * its own address » passes either way: it is the witness that Hellos are seen, and the « only if » of the RFC.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { ETHERTYPE_ARP, IPAddress, MACAddress, type EthernetFrame, type IPv4Packet } from '@/network/core/types';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

const HSRP_MAC = '00:00:0c:07:ac:01';
const VRRP_MAC = '00:00:5e:00:01:05';
const LAN = 'GigabitEthernet0/0';

let clock: VirtualTimeScheduler;
beforeEach(() => { clock = new VirtualTimeScheduler(); __setDefaultScheduler(clock); });

async function pair(gateway: (priority: number) => string[]) {
  const first = new CiscoRouter('R1');
  const second = new CiscoRouter('R2');
  const sw = new CiscoSwitch('switch-cisco', 'SW1');
  new Cable('a').connect(first.getPort(LAN)!, sw.getPort('GigabitEthernet0/1')!);
  new Cable('b').connect(second.getPort(LAN)!, sw.getPort('GigabitEthernet0/2')!);
  const heard: { from: string; mac: string }[] = [];
  for (const [name, port] of [['R1', 'GigabitEthernet0/1'], ['R2', 'GigabitEthernet0/2']] as const) {
    const receiving = sw.getPort(port)!;
    const receive = receiving.receiveFrame.bind(receiving);
    receiving.receiveFrame = (frame: EthernetFrame) => {
      const packet = frame.payload as Partial<IPv4Packet> | undefined;
      if (packet?.type === 'ipv4' && packet.destinationIP?.toString().startsWith('224.0.0.')) heard.push({ from: name, mac: frame.srcMAC.toString().toLowerCase() });
      return receive(frame);
    };
  }
  for (const [router, address, priority] of [[first, '10.0.0.2', 110], [second, '10.0.0.3', 100]] as const) {
    for (const line of ['enable', 'configure terminal', `interface ${LAN}`, `ip address ${address} 255.255.255.0`, 'no shutdown', ...gateway(priority), 'end']) await router.executeCommand(line);
  }
  clock.advance(60_000);
  const sent = (name: string) => { const macs = new Set(heard.filter(({ from }) => from === name).map(({ mac }) => mac)); return macs; };
  return { first, second, sw, heard, sent };
}

const hsrp = (priority: number) => ['standby 1 ip 10.0.0.1', `standby 1 priority ${priority}`, 'standby 1 preempt'];
const vrrp = (priority: number) => ['vrrp 5 ip 10.0.0.1', `vrrp 5 priority ${priority}`];

describe('the gateway announces itself from its virtual MAC address', () => {
  it('an active HSRP router sends its Hello messages from the virtual MAC address', async () => {
    const lab = await pair(hsrp);
    lab.heard.length = 0;
    clock.advance(10_000);
    expect([...lab.sent('R1')]).toEqual([HSRP_MAC]);
  });

  it('the standby router speaks from its own address', async () => {
    const lab = await pair(hsrp);
    lab.heard.length = 0;
    clock.advance(10_000);
    expect([...lab.sent('R2')]).toEqual([lab.second.getPort(LAN)!.getMAC().toString().toLowerCase()]);
  });

  it('a VRRP master sends its advertisements from the virtual router MAC address', async () => {
    const lab = await pair(vrrp);
    lab.heard.length = 0;
    clock.advance(10_000);
    expect([...lab.sent('R1')]).toEqual([VRRP_MAC]);
  });

  it('the switch finds the gateway again after the standby router claimed the address for a moment', async () => {
    const lab = await pair(hsrp);
    await lab.sw.executeCommand('enable');
    const claim = { type: 'arp', operation: 'request', senderMAC: new MACAddress(HSRP_MAC), senderIP: new IPAddress('10.0.0.1'), targetMAC: MACAddress.broadcast(), targetIP: new IPAddress('10.0.0.1') };
    lab.second.getPort(LAN)!.sendFrame({ srcMAC: new MACAddress(HSRP_MAC), dstMAC: MACAddress.broadcast(), etherType: ETHERTYPE_ARP, payload: claim } as EthernetFrame);
    expect(await lab.sw.executeCommand('show mac address-table')).toMatch(/0000\.0c07\.ac01 +DYNAMIC +Gi0\/2/);
    clock.advance(10_000);
    const table = await lab.sw.executeCommand('show mac address-table');
    expect(table).toMatch(/0000\.0c07\.ac01 +DYNAMIC +Gi0\/1/);
  });
});

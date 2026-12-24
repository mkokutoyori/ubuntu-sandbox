/**
 * Catalyst `mac address-table static <multicast-mac> vlan <id> interface <if1> <if2> ...` (the Microsoft NLB multicast case): a group address
 * can name several ports; a frame to it egresses exactly those ports (and not the ingress), ahead of flooding; `show mac address-table static`
 * lists them and the running-config renders the same line. A unicast address with several ports is refused. The refusal wording is recalled from
 * IOS, not from the 9600 reference (which has no page for this command): treat the text as unverified.
 *
 * Measured on the base: the multi-interface form was refused as an invalid interface and the frame flooded every port: 4 of 5 cases fall (the static unicast entry was stored in dotted form and never matched the colon-form key the data plane looks up, so the frame flooded); the
 * witness (a single-port static unicast entry is shown) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Port } from '@/network/hardware/Port';
import { Cable } from '@/network/hardware/Cable';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

const GROUP = '03bf.0a0a.0a64';

async function lab(config: string[]) {
  const sw = new CiscoSwitch('switch-cisco', 'SW', 8, 0, 0);
  const hosts = [1, 2, 3, 4].map((index) => {
    const port = new Port(`h${index}`);
    new Cable(`c${index}`).connect(port, sw.getPort(`FastEthernet0/${index}`)!);
    const seen: number[] = [];
    port.onFrame((_name, frame) => { if (frame.etherType === 0x88b5) seen.push(index); });
    return { port, seen };
  });
  for (const line of ['enable', 'configure terminal', 'no spanning-tree vlan 1', ...config, 'end']) await sw.executeCommand(line);
  return { sw, hosts };
}

function send(from: { port: Port }, destination = '03:bf:0a:0a:0a:64'): void {
  from.port.sendFrame({
    srcMAC: from.port.getMAC(), dstMAC: new MACAddress(destination),
    etherType: 0x88b5, payload: new Uint8Array(4),
  } as never);
}

describe('static multicast MAC with several ports', () => {
  it('witness: a single-port static unicast entry is shown', async () => {
    const { sw } = await lab(['mac address-table static 0000.1111.2222 vlan 1 interface FastEthernet0/2']);
    expect(await sw.executeCommand('show mac address-table static')).toContain('Fa0/2');
  });

  it('is accepted, listed with its ports and rendered in the running-config', async () => {
    const { sw } = await lab([`mac address-table static ${GROUP} vlan 1 interface FastEthernet0/2 FastEthernet0/3`]);
    expect(await sw.executeCommand('show mac address-table static')).toContain('Fa0/2,Fa0/3');
    expect(await sw.executeCommand('show running-config')).toContain(`mac address-table static ${GROUP} vlan 1 interface FastEthernet0/2 FastEthernet0/3`);
  });

  it('a frame to the group reaches only the listed ports', async () => {
    const { hosts } = await lab([`mac address-table static ${GROUP} vlan 1 interface FastEthernet0/2 FastEthernet0/3`]);
    send(hosts[0]);
    expect(hosts[1].seen).toHaveLength(1);
    expect(hosts[2].seen).toHaveLength(1);
    expect(hosts[3].seen).toHaveLength(0);
  });

  it('a static unicast entry is used by the data plane: the frame leaves by its port only', async () => {
    const { hosts } = await lab(['mac address-table static 0000.1111.2222 vlan 1 interface FastEthernet0/3']);
    send(hosts[0], '00:00:11:11:22:22');
    expect(hosts[2].seen).toHaveLength(1);
    expect(hosts[1].seen).toHaveLength(0);
    expect(hosts[3].seen).toHaveLength(0);
  });

  it('refuses several ports for a unicast address', async () => {
    const sw = new CiscoSwitch('switch-cisco', 'SW', 8, 0, 0);
    await sw.executeCommand('enable'); await sw.executeCommand('configure terminal');
    expect(await sw.executeCommand('mac address-table static 0000.1111.2222 vlan 1 interface FastEthernet0/2 FastEthernet0/3'))
      .toContain('Only static multicast addresses');
  });
});

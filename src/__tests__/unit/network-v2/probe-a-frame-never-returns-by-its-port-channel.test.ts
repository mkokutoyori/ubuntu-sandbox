/**
 * A frame received on a member of a Port-channel or of an Eth-Trunk never
 * leaves by another member of it: the bundle is ONE bridge port (IEEE 802.1AX
 * places the aggregator below the bridge, IEEE 802.1Q never relays a frame to
 * the port it came from).
 *
 * `floodFrame` already refused the bundle of the ingress port. `forwardToPort`,
 * taken when the destination is in the MAC table, read the same refusal
 * (`aggregationEgressPort` answers null) and fell back on the port the address
 * was learned on. When the two ends of the bundle hash differently, the frame
 * went back to its sender, which learned its own hosts behind the bundle and
 * sent it again: seen in part 3 of the Cisco book, where SW-COEUR and
 * SW-ACCUEIL passed one datagram back and forth over Po1 without end.
 *
 * Discriminated against 67019a8a9: 2 cases of 4 fall there (the frame sent
 * back, on each vendor). Pass either way: the frame that does cross the bundle
 * to a host behind it (witness of the lab, on each vendor).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { HuaweiSwitch } from '@/network/devices/HuaweiSwitch';
import type { Switch } from '@/network/devices/Switch';
import { Cable } from '@/network/hardware/Cable';
import type { Port } from '@/network/hardware/Port';
import { ETHERTYPE_IPV4, MACAddress, type EthernetFrame } from '@/network/core/types';

const [ALICE, BOB, CAROL] = ['02:00:00:00:0a:01', '02:00:00:00:0b:01', '02:00:00:00:0c:01'];

function frame(source: string, destination: string): EthernetFrame {
  return { srcMAC: new MACAddress(source), dstMAC: new MACAddress(destination), etherType: ETHERTYPE_IPV4, payload: { type: 'opaque' } } as unknown as EthernetFrame;
}

interface Vendor {
  readonly name: string;
  readonly members: readonly [string, string];
  readonly hosts: readonly [string, string];
  readonly make: (name: string) => Switch;
  readonly bundle: readonly string[];
}

const VENDORS: readonly Vendor[] = [
  {
    name: 'Cisco', members: ['FastEthernet0/1', 'FastEthernet0/2'], hosts: ['FastEthernet0/3', 'FastEthernet0/4'],
    make: (name) => new CiscoSwitch('switch-cisco', name, 8),
    bundle: ['enable', 'configure terminal', 'interface range fa0/1 - 2', 'channel-group 1 mode on', 'end'],
  },
  {
    name: 'Huawei', members: ['GigabitEthernet0/0/1', 'GigabitEthernet0/0/2'], hosts: ['GigabitEthernet0/0/3', 'GigabitEthernet0/0/4'],
    make: (name) => new HuaweiSwitch('switch-huawei', name, 8),
    bundle: ['system-view', 'interface Eth-Trunk 1', 'quit', 'interface GigabitEthernet0/0/1', 'eth-trunk 1', 'quit', 'interface GigabitEthernet0/0/2', 'eth-trunk 1', 'return'],
  },
];

describe.each(VENDORS)('$name: a bundle is one bridge port', ({ members, hosts, make, bundle }) => {
  let near: Switch;
  let sent: string[];

  const receive = (port: string, received: EthernetFrame): void => near.getPort(port)!.receiveFrame(received);

  beforeEach(async () => {
    near = make('NEAR');
    const far = make('FAR');
    const third = make('THIRD');
    for (const [index, port] of [...members, ...hosts].entries()) {
      new Cable(`c${index}`).connect(near.getPort(port)!, (index < 2 ? far : third).getPort(port)!);
    }
    for (const device of [near, far]) for (const line of bundle) await device.executeCommand(line);
    near.getStpAgent().setEnabled(false);
    const names = new Map<Port, string>([...members, ...hosts].map((port) => [near.getPort(port)!, port]));
    sent = [];
    vi.spyOn(Cable.prototype, 'transmit').mockImplementation((_frame, from) => {
      sent.push(names.get(from) ?? 'ailleurs');
      return true;
    });
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('a frame for a host behind the bundle crosses it once', () => {
    receive(members[0], frame(ALICE, 'ff:ff:ff:ff:ff:ff'));
    sent.length = 0;
    receive(hosts[0], frame(CAROL, ALICE));
    expect(sent).toHaveLength(1);
    expect(members).toContain(sent[0]);
  });

  it('a frame that comes by the bundle for that host is not sent back', () => {
    receive(members[0], frame(ALICE, 'ff:ff:ff:ff:ff:ff'));
    sent.length = 0;
    receive(members[1], frame(BOB, ALICE));
    expect(sent).toEqual([]);
  });
});

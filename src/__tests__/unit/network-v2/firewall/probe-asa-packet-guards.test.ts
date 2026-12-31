/*
 * Probe: `ip verify reverse-path`, `fragment`, `sysopt connection tcpmss|timewait`, `sysopt noproxyarp` and `service reset...`.
 * Authority: official_docs/cisco/asa, command reference (ip verify reverse-path, show ip verify statistics, fragment, show fragment,
 * clear fragment, sysopt connection tcpmss, sysopt connection timewait, sysopt noproxyarp, service (global)). The texts of messages
 * 106021, 209003 and 209005 come from published log lines (ManageEngine and EventTracker references), the syslog guide being unreachable.
 * On the previous sources every case falls but the witness, which only needs the lab.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { createIPv4Packet, ETHERTYPE_IPV4, IPAddress, IP_PROTO_UDP, MACAddress, resetCounters, type IPv4Packet } from '@/network/core/types';
import { fragmentIPv4 } from '@/network/core/Ipv4Fragmentation';
import type { TcpSegment } from '@/network/tcp/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { restoreProductionDefaults } from '../../../support/productionDefaults';

interface Cli { executeCommand(line: string): Promise<string> }

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

beforeEach(() => {
  restoreProductionDefaults();
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
});

async function lab() {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const wire = async (name: string, port: string, nameif: string, network: string) => {
    const host = new LinuxServer('linux-server', name, 0, 0);
    host.powerOn();
    const cable = new Cable(name);
    cable.connect(fw.getPort(port)!, host.getPort('eth0')!);
    await type(fw, 'enable', 'configure terminal', `interface ${port}`, `nameif ${nameif}`, `ip address ${network}.1 255.255.255.0`, 'no shutdown', 'exit');
    await type(host, `sudo ip addr add ${network}.10/24 dev eth0`, 'sudo ip link set eth0 up', `sudo ip route add default via ${network}.1`);
    const received: IPv4Packet[] = [];
    const transmit = cable.transmit.bind(cable);
    cable.transmit = ((frame: { payload?: unknown }, from: unknown, ...others: unknown[]) => {
      const packet = frame.payload as IPv4Packet | undefined;
      if (from === fw.getPort(port) && packet?.type === 'ipv4') received.push(packet);
      return (transmit as (...all: unknown[]) => unknown)(frame, from, ...others);
    }) as typeof cable.transmit;
    return { host, received, segments: () => received.map((packet) => packet.payload as TcpSegment).filter((segment) => segment?.type === 'tcp') };
  };
  const inside = await wire('PC', 'GigabitEthernet0/0', 'inside', '10.0.0');
  const outside = await wire('SRV', 'GigabitEthernet0/1', 'outside', '203.0.113');
  await type(fw, 'logging enable', 'logging buffered debugging', 'route outside 0.0.0.0 0.0.0.0 203.0.113.10',
    'access-list OUT extended permit ip any any', 'access-group OUT in interface outside');
  await type(inside.host, 'ping -c 1 203.0.113.10');
  await type(outside.host, 'ping -c 1 10.0.0.10');
  inside.received.length = 0;
  outside.received.length = 0;
  const deliver = (from: 'inside' | 'outside', packet: IPv4Packet): void => {
    const port = fw.getPort(fw.portNamed(from)!)!;
    const sender = (from === 'inside' ? inside : outside).host.getPort('eth0')!;
    port.receiveFrame({ srcMAC: sender.getMAC(), dstMAC: port.getMAC(), etherType: ETHERTYPE_IPV4, payload: packet });
  };
  const datagram = (from: string, to: string, bytes = 100): IPv4Packet => createIPv4Packet(new IPAddress(from), new IPAddress(to), IP_PROTO_UDP, 64,
    { type: 'udp', sourcePort: 4000, destinationPort: 5000, length: bytes, checksum: 0, payload: 'x' } as never, bytes);
  return { fw, inside, outside, deliver, datagram };
}

describe('ip verify reverse-path', () => {
  it('witness: without it, a spoofed packet crosses', async () => {
    const { inside, deliver, datagram } = await lab();
    deliver('outside', datagram('10.0.0.77', '10.0.0.10'));
    expect(inside.received.some((packet) => packet.sourceIP.toString() === '10.0.0.77')).toBe(true);
  });

  it('drops an inside address that arrives from outside, counts it and logs it', async () => {
    const { fw, inside, deliver, datagram } = await lab();
    await type(fw, 'ip verify reverse-path interface outside');
    deliver('outside', datagram('10.0.0.77', '10.0.0.10'));
    deliver('outside', datagram('10.0.0.77', '203.0.113.1'));
    expect(inside.received).toHaveLength(0);
    expect(await type(fw, 'show ip verify statistics')).toBe('interface outside: 2 unicast rpf drops');
    expect(await type(fw, 'show asp drop')).toMatch(/Reverse-path verify failed \(rpf-violated\) +2/);
    expect(await type(fw, 'show logging')).toContain('%ASA-1-106021: Deny UDP reverse path check from 10.0.0.77 to 10.0.0.10 on interface outside');
    await type(fw, 'clear ip verify statistics');
    expect(await type(fw, 'show ip verify statistics')).toBe('interface outside: 0 unicast rpf drops');
  });

  it('accepts what the default route covers, and refuses on inside what only that route knows', async () => {
    const { fw, inside, outside, deliver, datagram } = await lab();
    await type(fw, 'ip verify reverse-path interface outside', 'ip verify reverse-path interface inside');
    deliver('outside', datagram('198.51.100.5', '10.0.0.10'));
    expect(inside.received).toHaveLength(1);
    outside.received.length = 0;
    deliver('inside', datagram('198.51.100.5', '203.0.113.10'));
    expect(outside.received).toHaveLength(0);
  });
});

describe('fragment', () => {
  it('forwards the pieces as they came, or a single packet with full reassembly', async () => {
    const { fw, inside, deliver, datagram } = await lab();
    const send = (): void => { for (const piece of fragmentIPv4(datagram('203.0.113.10', '10.0.0.10', 1200), 620)) deliver('outside', piece); };
    send();
    expect(inside.received.map(({ totalLength }) => totalLength)).toEqual([620, 620]);
    inside.received.length = 0;
    await type(fw, 'fragment reassembly full outside');
    send();
    expect(inside.received.map(({ totalLength }) => totalLength)).toEqual([1220]);
    expect(await type(fw, 'show fragment outside')).toContain('    Configuration: Size: 200, Chain: 24, Timeout: 5, Reassembly: full\n    Run-time stats: Queue: 0, Full assembly: 2');
  });

  it('refuses every fragment with a chain of 1', async () => {
    const { fw, inside, deliver, datagram } = await lab();
    await type(fw, 'fragment chain 1 outside');
    for (const piece of fragmentIPv4(datagram('203.0.113.10', '10.0.0.10', 1200), 620)) deliver('outside', piece);
    expect(inside.received).toHaveLength(0);
    expect(await type(fw, 'show fragment outside')).toContain('Chain overflow: 2');
    expect(await type(fw, 'show logging')).toMatch(/%ASA-4-209005: Discard IP fragment set with more than 1 elements: src = 203\.0\.113\.10, dest = 10\.0\.0\.10, proto = udp, id = \d+/);
  });

  it('keeps two thirds of the queue for new packets, empties it on demand and refuses an overlap', async () => {
    const { fw, deliver, datagram } = await lab();
    await type(fw, 'fragment size 3 outside');
    const first = () => fragmentIPv4(datagram('203.0.113.10', '10.0.0.10', 1200), 620)[0];
    const kept = first();
    for (const piece of [kept, first(), first()]) deliver('outside', piece);
    expect(await type(fw, 'show fragment outside')).toMatch(/Queue: 2,[^]*threshold exceeded: 1/);
    deliver('outside', kept);
    expect(await type(fw, 'show fragment outside')).toMatch(/Queue: 1,[^]*Reassembly overlap: 1/);
    await type(fw, 'clear fragment queue outside', 'clear fragment statistics');
    expect(await type(fw, 'show fragment outside')).toMatch(/Queue: 0,[^]*threshold exceeded: 0/);
  });
});

describe('sysopt', () => {
  const offered = (segments: readonly TcpSegment[]): number | undefined => segments.find(({ flags }) => flags.syn)?.options.find((option) => option.kind === 'mss')?.value as number | undefined;

  it('bounds the segment size to 1380, to the value typed, or not at all', async () => {
    const { fw, inside, outside } = await lab();
    const sizeAfter = async (...lines: string[]): Promise<number | undefined> => {
      await type(fw, ...lines);
      outside.received.length = 0;
      await type(inside.host, 'nc -z -w 1 203.0.113.10 22');
      return offered(outside.segments());
    };
    expect(await sizeAfter()).toBe(1380);
    expect(await sizeAfter('sysopt connection tcpmss 1200')).toBe(1200);
    expect(await sizeAfter('sysopt connection tcpmss 0')).toBe(1460);
    expect(await sizeAfter('sysopt connection tcpmss minimum 2000')).toBe(2000);
    expect(await sizeAfter('no sysopt connection tcpmss minimum 2000', 'no sysopt connection tcpmss 0')).toBe(1380);
    expect(await type(fw, 'sysopt connection tcpmss 47')).toMatch(/Invalid input/);
  });

  it('answers no ARP for a translated address where noproxyarp is set', async () => {
    const { fw, outside } = await lab();
    await type(fw, 'object network WEB', 'host 10.0.0.10', 'nat (inside,outside) static 203.0.113.50', 'exit');
    expect(await type(outside.host, 'ping -c 1 203.0.113.50')).toContain('1 received');
    await type(fw, 'sysopt noproxyarp outside');
    await type(outside.host, 'sudo ip neigh flush all');
    expect(await type(outside.host, 'ping -c 1 203.0.113.50')).toContain('0 received');
  });

  it('releases a closed connection at once, or keeps it with timewait', async () => {
    const { fw, inside } = await lab();
    await type(inside.host, 'nc -z -w 1 203.0.113.10 22');
    expect(await type(fw, 'show conn')).not.toContain('TCP');
    await type(fw, 'sysopt connection timewait');
    await type(inside.host, 'nc -z -w 1 203.0.113.10 22');
    expect(await type(fw, 'show conn')).toMatch(/TCP outside 203\.0\.113\.10:22 inside 10\.0\.0\.10:\d+/);
  });
});

describe('service', () => {
  it('resets a denied outbound connection by default, and stays silent once told to', async () => {
    const { fw, inside } = await lab();
    await type(fw, 'access-list IN extended deny tcp any any eq 80', 'access-list IN extended permit ip any any', 'access-group IN in interface inside');
    await type(inside.host, 'nc -z -w 1 203.0.113.10 80');
    expect(inside.segments().map(({ flags }) => flags.rst)).toEqual([true]);
    inside.received.length = 0;
    await type(fw, 'no service resetoutbound interface inside');
    await type(inside.host, 'nc -z -w 1 203.0.113.10 80');
    expect(inside.segments()).toHaveLength(0);
  });

  it('is silent for a denied inbound connection until resetinbound', async () => {
    const { fw, outside } = await lab();
    await type(fw, 'no access-group OUT in interface outside');
    await type(outside.host, 'nc -z -w 1 10.0.0.10 22');
    expect(outside.segments()).toHaveLength(0);
    await type(fw, 'service resetinbound');
    await type(outside.host, 'nc -z -w 1 10.0.0.10 22');
    expect(outside.segments().at(-1)?.flags.rst).toBe(true);
  });

  it('resets what is refused at its own outside address with resetoutside', async () => {
    const { fw, outside } = await lab();
    await type(outside.host, 'nc -z -w 1 203.0.113.1 113');
    expect(outside.segments()).toHaveLength(0);
    await type(fw, 'service resetoutside');
    await type(outside.host, 'nc -z -w 1 203.0.113.1 113');
    expect(outside.segments().at(-1)?.flags.rst).toBe(true);
  });
});

it('writes, follows a renamed interface, and clears every setting', async () => {
  const { fw } = await lab();
  await type(fw, 'ip verify reverse-path interface outside', 'fragment size 500 outside', 'fragment reassembly full outside', 'sysopt connection tcpmss 1300', 'sysopt connection timewait',
    'sysopt noproxyarp outside', 'no service resetoutbound', 'service resetinbound interface outside', 'service resetoutside');
  await type(fw, 'interface GigabitEthernet0/1', 'nameif wan', 'exit');
  expect(await type(fw, 'show running-config ip verify reverse-path')).toBe('ip verify reverse-path interface wan');
  expect(await type(fw, 'show running-config fragment')).toBe('fragment size 500 wan\nfragment reassembly full wan');
  expect(await type(fw, 'show running-config sysopt')).toBe('sysopt connection timewait\nsysopt connection tcpmss 1300\nsysopt noproxyarp wan');
  expect(await type(fw, 'show running-config service')).toBe('service resetinbound interface wan\nno service resetoutbound\nservice resetoutside');
  await type(fw, 'clear configure ip verify reverse-path', 'clear configure fragment', 'clear configure sysopt', 'clear configure service');
  for (const section of ['ip', 'fragment', 'sysopt', 'service']) expect(await type(fw, `show running-config ${section}`)).toBe('');
  expect(await type(fw, 'show fragment nowhere')).toMatch(/Invalid input/);
});

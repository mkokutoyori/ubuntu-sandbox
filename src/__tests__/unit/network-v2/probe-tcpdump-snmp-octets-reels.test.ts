/**
 * Probe: an SNMP exchange is captured as RFC 3416 / X.690 bytes and read by tcpdump.
 *
 * Measured with a lab (a Cisco router with `snmp-server community`, a Linux host running snmpwalk, a Linux sniffer on a hub): the SNMP messages
 * travelled as structured objects whose declared size was 48 + 16 per variable binding, so `tcpdump -v udp port 161` printed `UDP, length 64`
 * for the request and the reply, and a capture file held no BER at all. SnmpWire.ts now encodes the message (version, community, PDU, variable
 * bindings with their typed values) and the senders declare its length; TcpdumpSnmp (a port of print-snmp.c, its OID names generated from mib.h)
 * reads it.
 *
 * Discriminated with `git stash push -- src/network`: the two SNMP cases fall before the change; the witness (the capture holds datagrams to
 * port 161) passes either way and proves the lab sound.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { Hub } from '@/network/devices/Hub';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { installVirtualClock } from '../../support/ntpTime';

async function capture(): Promise<string> {
  const clock = installVirtualClock();
  const hub = new Hub('HUB', 4);
  const manager = new LinuxPC('linux-pc', 'MGR');
  const router = new CiscoRouter('R1');
  const sniffer = new LinuxPC('linux-pc', 'SNIFFER');
  new Cable('a').connect(manager.getPort('eth0')!, hub.getPort('eth0')!);
  new Cable('b').connect(router.getPort('GigabitEthernet0/0')!, hub.getPort('eth1')!);
  new Cable('c').connect(sniffer.getPort('eth0')!, hub.getPort('eth2')!);
  manager.getPort('eth0')!.configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  await sniffer.executeCommand('sudo ifconfig eth0 10.0.0.9 netmask 255.255.255.0');
  for (const line of ['enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.0.2 255.255.255.0', 'no shutdown', 'exit', 'snmp-server community public RO', 'end']) {
    await router.executeCommand(line);
  }
  const pending = sniffer.executeCommand('sudo tcpdump -c 6 -nn -v "udp port 161"');
  await new Promise((resolve) => setTimeout(resolve, 50));
  const query = manager.executeCommand('snmpwalk -v2c -c public 10.0.0.2 1.3.6.1.2.1.1');
  await clock.advance(5_000);
  await query;
  return pending;
}

describe('tcpdump reads SNMP in real bytes', () => {
  let output = '';
  beforeEach(async () => { output = await capture(); });

  it('witness: the capture holds datagrams to port 161', () => {
    expect(output).toMatch(/\.161: /);
  });

  it('prints the GetNextRequest with its request id and the numeric OID (-nn)', () => {
    expect(output).toMatch(/\{ SNMPv2c \{ GetNextRequest\(\d+\) R=\d+  \.1\.3\.6\.1\.2\.1\.1 \} \} /);
  });

  it('prints the GetResponse of the agent', () => {
    expect(output).toMatch(/GetResponse\(\d+\) R=\d+  \.1\.3\.6\.1\.2\.1\.1\.1\.0="Cisco IOS Software, R1"/);
  });
});

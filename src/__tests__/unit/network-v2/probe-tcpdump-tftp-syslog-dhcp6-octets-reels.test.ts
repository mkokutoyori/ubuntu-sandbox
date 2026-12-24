/**
 * Probe: tcpdump reads the TFTP, syslog and DHCPv6 datagrams the simulator sends, not `UDP, length N`.
 *
 * Measured with three labs, each capturing on the receiving machine of a direct cable: a Cisco router copying its running configuration to a Linux
 * TFTP server (`tcpdump -v udp port 69`), the same router sending a configuration-change message to a syslog server (`logging host`,
 * `udp port 514`), and a Linux host asking a Cisco router for an address (`dhclient -6`, `udp port 547`). TFTP already travelled as bytes and the
 * syslog text as a string, so both printed `UDP, length N`; the DHCPv6 message was a structured object whose capture bytes did not exist, so the
 * capture could not even show its type. The printers (TcpdumpTftp, TcpdumpSyslog, TcpdumpDhcp6, ports of print-tftp.c, print-syslog.c and
 * print-dhcp6.c) and the DHCPv6 hook of CaptureFrame (the real Dhcpv6Codec encoder) read them now.
 *
 * Discriminated with `git stash push -- src/network`: the three cases that read a protocol fall before the change; the three witnesses (the
 * capture holds UDP datagrams to the port in each lab) pass either way and prove the labs sound.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { TftpServer } from '@/network/tftp/TftpSession';
import { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';
import { LinuxSftpFSAdapter } from '@/network/protocols/ssh/sftp/LinuxSftpFSAdapter';
import { installVirtualClock } from '../../support/ntpTime';

async function type(device: { executeCommand(line: string): Promise<string> }, lines: readonly string[]): Promise<void> {
  for (const line of lines) await device.executeCommand(line);
}

async function routerAndServer(): Promise<{ router: CiscoRouter; server: LinuxServer }> {
  const router = new CiscoRouter('R1', 0, 0);
  const server = new LinuxServer('linux-server', 'SRV');
  server.configureInterface('eth0', new IPAddress('10.0.0.10'), new SubnetMask('255.255.255.0'));
  new Cable('c').connect(router.getPort('GigabitEthernet0/0')!, server.getPort('eth0')!);
  await type(router, ['enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'end', 'ping 10.0.0.10']);
  return { router, server };
}

async function tftpCapture(): Promise<string> {
  const clock = installVirtualClock();
  const { router, server } = await routerAndServer();
  const vfs = new VirtualFileSystem();
  vfs.mkdirp('/srv/tftp', 0o755, 1000, 1000);
  new TftpServer(server, { fs: new LinuxSftpFSAdapter(vfs, 1000, 1000), rootPath: '/srv/tftp' }).start();
  const pending = server.executeCommand('sudo tcpdump -c 3 -nn -v "udp port 69"');
  await new Promise((resolve) => setTimeout(resolve, 50));
  const copy = router.executeCommand('copy running-config tftp://10.0.0.10/R1.cfg');
  await clock.advance(10_000);
  await copy;
  return pending;
}

async function syslogCapture(): Promise<string> {
  const clock = installVirtualClock();
  const { router, server } = await routerAndServer();
  const pending = server.executeCommand('sudo tcpdump -c 2 -nn -v "udp port 514"');
  await new Promise((resolve) => setTimeout(resolve, 50));
  await type(router, ['configure terminal', 'logging host 10.0.0.10', 'logging trap informational', 'end', 'configure terminal', 'end']);
  await clock.advance(10_000);
  return pending;
}

async function dhcp6Capture(): Promise<string> {
  const clock = installVirtualClock();
  const router = new CiscoRouter('R1');
  const host = new LinuxPC('H');
  host.powerOn();
  await type(router, [
    'enable', 'configure terminal', 'ipv6 unicast-routing', 'ipv6 dhcp pool LAB', 'address prefix 2001:db8:aa::/64', 'exit',
    'interface GigabitEthernet0/0', 'ipv6 address 2001:db8:aa::1/64', 'ipv6 dhcp server LAB', 'no shutdown', 'end',
  ]);
  new Cable('c').connect(router.getPort('GigabitEthernet0/0')!, host.getPort('eth0')!);
  const pending = host.executeCommand('sudo tcpdump -c 4 -nn -v "udp port 547"');
  await new Promise((resolve) => setTimeout(resolve, 50));
  const lease = host.executeCommand('sudo dhclient -6 eth0');
  await clock.advance(10_000);
  await lease;
  return pending;
}

describe('tcpdump reads TFTP in real bytes', () => {
  let output = '';
  beforeEach(async () => { output = await tftpCapture(); });

  it('witness: the capture holds UDP datagrams to port 69', () => {
    expect(output).toMatch(/\.69: /);
  });

  it('prints the write request with its file name and mode', () => {
    expect(output).toMatch(/TFTP, length \d+, WRQ "R1\.cfg" octet/);
  });
});

describe('tcpdump reads syslog in real bytes', () => {
  let output = '';
  beforeEach(async () => { output = await syslogCapture(); });

  it('witness: the capture holds UDP datagrams to port 514', () => {
    expect(output).toMatch(/\.514: /);
  });

  it('prints the facility, the severity and the message', () => {
    expect(output).toMatch(/SYSLOG, length: \d+\n\tFacility \w+ \(\d+\), Severity \w+ \(\d\)\n\tMsg: /);
    expect(output).toContain('%SYS-5-CONFIG_I');
  });
});

describe('tcpdump reads DHCPv6 in real bytes', () => {
  let output = '';
  beforeEach(async () => { output = await dhcp6Capture(); });

  it('witness: the capture holds UDP datagrams to port 547', () => {
    expect(output).toMatch(/\.547: /);
  });

  it('prints the Solicit with its transaction identifier and options', () => {
    expect(output).toMatch(/dhcp6 solicit \(xid=[0-9a-f]+ /);
    expect(output).toContain('(client-ID ');
    expect(output).toMatch(/\(IA_NA IAID:\d+ T1:\d+ T2:\d+\)/);
  });
});

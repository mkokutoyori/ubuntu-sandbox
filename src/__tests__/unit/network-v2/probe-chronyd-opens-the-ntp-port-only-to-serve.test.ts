/*
 * chronyd holds the NTP port only when it has somebody to serve, and asks its own sources from an ephemeral port.
 * Ported from chrony 4.2 (the version of jammy): ntp_io.c (NIO_Initialise, separate client sockets, permanent server sockets), ntp_core.c
 * (NCR_AddAccessRestriction, "Keep server sockets open only when an address allowed"; one client socket per request, closed at the answer; a peer uses the
 * server socket), addrfilt.c (ADF_IsAnyAllowed), conf.c (acquisitionport, port).
 * Measured before: `ss -ulnp` showed 0.0.0.0:123 with the chrony.conf of jammy, which allows nobody, and the requests left from port 123.
 * Discriminated on the parent commit: 5 of the 7 cases fall. Pass either way: the WITNESS (the client synchronises) and the served client.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

let server: LinuxServer;
let client: LinuxServer;
let scheduler: VirtualTimeScheduler;
const on = async (host: LinuxServer, command: string): Promise<string> => String(await host.executeCommand(command)).replace(/\n$/, '');
const configure = (host: LinuxServer, lines: string): Promise<string> => on(host, `printf '${lines}\\n' > /etc/chrony/chrony.conf; systemctl restart chrony`);
const ports = (host: LinuxServer): Promise<string> => on(host, "ss -ulnp | grep chronyd | awk '{print $4}'");

beforeEach(async () => {
  __setDefaultScheduler(scheduler = new VirtualTimeScheduler());
  server = new LinuxServer('linux-server', 'SRV');
  client = new LinuxServer('linux-server', 'CLI');
  new Cable('c').connect(server.getPort('eth0')!, client.getPort('eth0')!);
  await on(server, 'ifconfig eth0 10.0.0.1');
  await on(client, 'ifconfig eth0 10.0.0.2');
});

describe('with a server that allows its network', () => {
  beforeEach(async () => { await configure(server, 'local stratum 3\\nallow 10.0.0.0/24'); });

  it('WITNESS: the client synchronises', async () => {
    await configure(client, 'server 10.0.0.1 iburst');
    scheduler.advance(20_000);
    expect(await on(client, 'chronyc -n sources')).toContain('^* 10.0.0.1');
  });

  it('the client asks from an ephemeral port and holds none between two requests', async () => {
    await on(client, 'tcpdump -i eth0 -n -w /tmp/ntp.pcap udp port 123 &');
    await configure(client, 'server 10.0.0.1 iburst');
    scheduler.advance(20_000);
    const sent = (await on(client, 'tcpdump -n -r /tmp/ntp.pcap 2>/dev/null')).split('\n').flatMap((line) => /IP 10\.0\.0\.2\.(\d+) > 10\.0\.0\.1\.123/.exec(line)?.[1] ?? []);
    expect(sent.length).toBeGreaterThan(3);
    expect(sent).not.toContain('123');
    expect(new Set(sent).size).toBe(sent.length);
    expect(await on(client, 'ss -uan | grep -c ":123"')).toBe('0');
  });

  it('acquisitionport fixes the port of the client', async () => {
    await on(client, 'tcpdump -i eth0 -n -w /tmp/ntp.pcap udp port 123 &');
    await configure(client, 'server 10.0.0.1 iburst\\nacquisitionport 1123');
    scheduler.advance(10_000);
    expect(await on(client, "tcpdump -n -r /tmp/ntp.pcap 2>/dev/null | grep -c '10.0.0.2.1123 > 10.0.0.1.123'")).not.toBe('0');
  });
});

describe('the server port', () => {
  it('is closed with the chrony.conf of the package', async () => {
    expect(await ports(server)).toBe('127.0.0.1:323');
    expect(await on(client, 'nmap -sU -p 123 10.0.0.1 | grep 123/udp')).toMatch(/^123\/udp closed +ntp$/);
  });

  it('opens with the first allow and closes with the last deny, from chronyc as from the file', async () => {
    await on(server, 'chronyc allow 10.0.0.0/24');
    expect(await ports(server)).toContain('0.0.0.0:123');
    await on(server, 'chronyc deny 10.0.0.0/25');
    expect(await ports(server)).toContain('0.0.0.0:123');
    await on(server, 'chronyc deny 10.0.0.128/25');
    expect(await ports(server)).toBe('127.0.0.1:323');
    await configure(server, 'allow');
    expect(await ports(server)).toContain('0.0.0.0:123');
    await on(server, 'systemctl stop chrony');
    expect(await ports(server)).toBe('');
  });

  it('is the one `port` names, and none with port 0', async () => {
    await configure(server, 'allow\\nport 1230');
    expect(await ports(server)).toContain('0.0.0.0:1230');
    await configure(server, 'allow\\nport 0');
    expect(await ports(server)).toBe('127.0.0.1:323');
  });

  it('is open for a peer', async () => {
    await configure(server, 'peer 10.0.0.2');
    expect(await ports(server)).toContain('0.0.0.0:123');
  });
});

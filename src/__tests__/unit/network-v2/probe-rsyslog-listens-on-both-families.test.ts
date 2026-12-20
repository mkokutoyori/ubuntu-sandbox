/*
 * rsyslog's network inputs listen on every address family and keep the sockets they opened.
 * Source: rsyslog v8.2610.0 (the version the simulator announces). runtime/net.c create_single_udp_socket() and
 * runtime/nsd_ptcp.c LstnInit() open one socket per getaddrinfo() result of the passive wildcard and set IPV6_V6ONLY on
 * the IPv6 one, so 0.0.0.0:514 and [::]:514 coexist for imudp and for imtcp; nsd_ptcp.c:863 listens with
 * `iSynBacklog == 0 ? iSessMax / 10 + 5 : iSynBacklog`, and imtcp.c sets iTCPSessMax to 200, so the backlog ss prints is 25.
 * Measured before the fix (git stash on src/network): 4 of the 6 cases fall - the IPv6 UDP socket was bound on 0.0.0.0
 * (the rsyslog port spoke 'IPv6' where the stack's IpFamily is 'ipv6') and refused EADDRINUSE; the service-port projection
 * unbound the daemon's own 0.0.0.0:514 TCP entry after the restart and wrote a second UDP entry of its own; the TCP
 * backlog was the 4096 of somaxconn. Pass either way: the WITNESS (a datagram from the network is filed, which proves the
 * lab) and the stop (every 514 entry goes away with the daemon).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

const INPUTS = [
  's/^#module(load="imudp")/module(load="imudp")/', 's/^#input(type="imudp" port="514")/input(type="imudp" port="514")/',
  's/^#module(load="imtcp")/module(load="imtcp")/', 's/^#input(type="imtcp" port="514")/input(type="imtcp" port="514")/',
];

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.clear();
});

async function lab(): Promise<{ sender: LinuxServer; collector: LinuxServer }> {
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  const sender = new LinuxServer('linux-server', 'sender', 0, 0);
  const collector = new LinuxServer('linux-server', 'collector', 0, 0);
  [sender, collector].forEach((d, i) => { new Cable(`c${i}`).connect(d.getPorts()[0], sw.getPorts()[i]); });
  sender.getPorts()[0].configureIP(new IPAddress('192.168.100.10'), new SubnetMask('255.255.255.0'));
  collector.getPorts()[0].configureIP(new IPAddress('192.168.100.50'), new SubnetMask('255.255.255.0'));
  [sender, collector, sw].forEach((d) => d.powerOn());
  for (const expression of INPUTS) await collector.executeCommand(`sed -i '${expression}' /etc/rsyslog.conf`);
  await collector.executeCommand('systemctl restart rsyslog');
  return { sender, collector };
}

const sockets = (collector: LinuxServer, protocol: 'u' | 't'): Promise<string> =>
  collector.executeCommand(`ss -${protocol}lnH | awk '$4 ~ /:514$/ {print $3, $4}'`);

describe('rsyslog listens on both families', () => {
  it('imudp holds 0.0.0.0:514 and [::]:514', async () => {
    const { collector } = await lab();
    expect(await sockets(collector, 'u')).toBe('0 0.0.0.0:514\n0 [::]:514');
  }, 30_000);

  it('imtcp holds 0.0.0.0:514 and [::]:514 with the backlog of 200 sessions', async () => {
    const { collector } = await lab();
    expect(await sockets(collector, 't')).toBe('25 0.0.0.0:514\n25 [::]:514');
  }, 30_000);

  it('every 514 socket belongs to the running rsyslogd', async () => {
    const { collector } = await lab();
    const pid = await collector.executeCommand('pidof rsyslogd');
    const owners = (await collector.executeCommand('ss -tulnpH | grep ":514 "')).split('\n');
    expect(owners).toHaveLength(4);
    for (const line of owners) expect(line).toContain(`users:(("rsyslogd",pid=${pid},`);
  }, 30_000);

  it('a second restart leaves the same four sockets', async () => {
    const { collector } = await lab();
    await collector.executeCommand('systemctl restart rsyslog');
    expect(await sockets(collector, 'u')).toBe('0 0.0.0.0:514\n0 [::]:514');
    expect(await sockets(collector, 't')).toBe('25 0.0.0.0:514\n25 [::]:514');
  }, 30_000);

  it('stopping rsyslog removes every 514 socket', async () => {
    const { collector } = await lab();
    await collector.executeCommand('systemctl stop rsyslog');
    expect(await collector.executeCommand('ss -tulnH | grep -c ":514 "')).toBe('0');
  }, 30_000);

  it('WITNESS -- a datagram from the network is filed', async () => {
    const { sender, collector } = await lab();
    await sender.executeCommand('logger -n 192.168.100.50 -P 514 "from the wire"');
    expect(await collector.executeCommand('grep -c "from the wire" /var/log/syslog')).toBe('1');
  }, 30_000);
});

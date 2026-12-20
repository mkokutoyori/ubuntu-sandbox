/*
 * rsyslog's forwarding connection lives like the C socket it is: owned by rsyslogd, left in CLOSE-WAIT when the collector
 * goes away, and closed by omfwd itself at the next message.
 * Source: rsyslog v8.2610.0 (the version the simulator announces). omfwd.c TCPSendBufUncompressed() calls
 * netstrm.CheckConnection() before each send when extendedConnectionCheck is on (the default, omfwd.c:2188), and
 * runtime/nsd_ptcp.c CheckConnection() does recv(MSG_DONTWAIT | MSG_PEEK): omfwd never reads its socket, so the FIN of a
 * stopped collector stays unread (ss Recv-Q 1, the kernel's rcv_nxt - copied_seq) until the peek sees it and sockClose()
 * closes the socket.
 * Measured before the fix (git stash on src/network): 3 of the 5 cases fall - the client socket had no process column
 * (connectStream never named its owner), and it vanished the moment the FIN arrived (the stack's default close on end),
 * so the client never showed CLOSE-WAIT and the collector's socket went straight to TIME-WAIT instead of FIN-WAIT-2.
 * Pass either way: the WITNESS (a message logged on the sender is filed by the collector over TCP, which proves the lab),
 * and "the next message closes it" (on the base the socket was already gone; with the fix it proves omfwd closes the
 * socket it now keeps half-open rather than leaking it).
 * The sixth case was added afterwards: omfwd.c emitConnectionErrorMsg() prints "] %s Server is %s:%s. " where %s is
 * "remote server closed connection. ", so the real line carries two spaces before "Server"; the simulator printed one.
 * It falls with git stash on Omfwd.ts alone.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

const COLLECTOR_INPUTS = [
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
  for (const expression of COLLECTOR_INPUTS) await collector.executeCommand(`sed -i '${expression}' /etc/rsyslog.conf`);
  await collector.executeCommand('systemctl restart rsyslog');
  await sender.executeCommand("echo '*.* @@192.168.100.50:514' > /etc/rsyslog.d/90-forward.conf");
  await sender.executeCommand('systemctl restart rsyslog');
  await sender.executeCommand('logger -t probe "first message"');
  return { sender, collector };
}

const forwarding = (host: LinuxServer): Promise<string> => host.executeCommand("ss -tanpH | grep ':514 ' | grep -v LISTEN");

describe('rsyslog forwarding socket lifecycle', () => {
  it('WITNESS: a message logged on the sender is filed by the collector over TCP', async () => {
    const { collector } = await lab();
    expect(await collector.executeCommand("grep -c 'sender probe: first message' /var/log/syslog")).toBe('1');
  }, 30_000);

  it('the established connection belongs to the sending rsyslogd', async () => {
    const { sender } = await lab();
    const pid = await sender.executeCommand('pidof rsyslogd');
    expect(await forwarding(sender)).toMatch(new RegExp(`^ESTAB +0 +0 +192\\.168\\.100\\.10:\\d+ +192\\.168\\.100\\.50:514 +users:\\(\\("rsyslogd",pid=${pid},fd=\\d+\\)\\)`));
  }, 30_000);

  it('when the collector stops, the sender keeps the socket in CLOSE-WAIT with the unread FIN in Recv-Q', async () => {
    const { sender, collector } = await lab();
    const pid = await sender.executeCommand('pidof rsyslogd');
    await collector.executeCommand('systemctl stop rsyslog');
    expect(await forwarding(sender)).toMatch(new RegExp(`^CLOSE-WAIT +1 +0 +192\\.168\\.100\\.10:\\d+ +192\\.168\\.100\\.50:514 +users:\\(\\("rsyslogd",pid=${pid},fd=\\d+\\)\\)`));
  }, 30_000);

  it('the stopped collector is left in FIN-WAIT-2, waiting for the sender to close', async () => {
    const { collector } = await lab();
    await collector.executeCommand('systemctl stop rsyslog');
    expect(await forwarding(collector)).toMatch(/^FIN-WAIT-2 +0 +0 +192\.168\.100\.50:514 +192\.168\.100\.10:\d+/);
  }, 30_000);

  it('the next message makes omfwd see the closed peer and close its socket', async () => {
    const { sender, collector } = await lab();
    await collector.executeCommand('systemctl stop rsyslog');
    await sender.executeCommand('logger -t probe "lost or queued"');
    expect(await forwarding(sender)).toBe('');
    expect(await sender.executeCommand("grep -c 'ptcp network driver: CheckConnection detected that peer closed connection.' /var/log/syslog")).toBe('1');
  }, 30_000);

  it('omfwd then reports the closed peer with the two spaces of its format string', async () => {
    const { sender, collector } = await lab();
    await collector.executeCommand('systemctl stop rsyslog');
    await sender.executeCommand('logger -t probe "lost or queued"');
    expect(await sender.executeCommand("grep 'remote server closed connection' /var/log/syslog")).toMatch(
      /rsyslogd: omfwd: \[wrkr 0\/\d+\] remote server closed connection\.  Server is 192\.168\.100\.50:514\. This can be caused by the remote server or an interim system like a load balancer or firewall\. Rsyslog will re-open the connection if configured to do so\./);
  }, 30_000);
});

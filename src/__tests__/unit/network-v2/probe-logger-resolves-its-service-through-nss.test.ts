/*
 * logger -n names its remote service as util-linux does and resolves it through the machine's /etc/services.
 * Source: util-linux misc-utils/logger.c, inet_socket() (identical in 2.37.2, the jammy package, and 2.39.3, the version the
 * simulator prints): UDP is tried first with the service "syslog", then TCP with "syslog-conn"; getaddrinfo() failing on the
 * service is fatal ("failed to resolve name %s port %s: %s"), a failed connect() moves to the next type and, when none is
 * left, "failed to connect to %s port %s" names the last service tried. jammy's netbase 6.3 /etc/services (the simulator's
 * file is byte-identical) has no "syslog-conn" and carries "syslog" as an alias of "shell 514/tcp".
 * Measured before the fix (git stash on src/network): 3 of the 6 cases fall - -T without -P connected to TCP 514 (the
 * service was hard-coded to 514), -T -P shell was refused although shell is 514/tcp in /etc/services, and the receiving
 * collector got the line sent with -T alone. Pass either way: the WITNESS (-P 514 over UDP reaches the collector, which
 * proves the lab), -T -P syslog (the hard-coded 514 and the NSS alias agree), and -P shell over UDP (shell has no udp
 * entry, refused both before and after).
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

describe('logger resolves its remote service through NSS', () => {
  it('-T without -P asks for syslog-conn, which jammy does not define', async () => {
    const { sender } = await lab();
    expect(await sender.executeCommand('logger -T -n 192.168.100.50 "no service"; echo "status=$?"'))
      .toBe('logger: failed to resolve name 192.168.100.50 port syslog-conn: Servname not supported for ai_socktype\nstatus=1');
  }, 30_000);

  it('the line sent with -T alone never reaches the collector', async () => {
    const { sender, collector } = await lab();
    await sender.executeCommand('logger -T -n 192.168.100.50 "tcp without port"');
    expect(await collector.executeCommand('grep -c "tcp without port" /var/log/syslog')).toBe('0');
  }, 30_000);

  it('-T -P shell reaches TCP 514 by the name /etc/services gives it', async () => {
    const { sender, collector } = await lab();
    expect(await sender.executeCommand('logger -T -n 192.168.100.50 -P shell "by name"')).toBe('');
    expect(await collector.executeCommand('grep -c "by name" /var/log/syslog')).toBe('1');
  }, 30_000);

  it('-T -P syslog reaches TCP 514 through the alias of shell', async () => {
    const { sender, collector } = await lab();
    expect(await sender.executeCommand('logger -T -n 192.168.100.50 -P syslog "by alias"')).toBe('');
    expect(await collector.executeCommand('grep -c "by alias" /var/log/syslog')).toBe('1');
  }, 30_000);

  it('-P shell over UDP is refused: shell has no udp entry', async () => {
    const { sender } = await lab();
    expect(await sender.executeCommand('logger -d -n 192.168.100.50 -P shell "udp shell"'))
      .toBe('logger: failed to resolve name 192.168.100.50 port shell: Servname not supported for ai_socktype');
  }, 30_000);

  it('WITNESS -- -P 514 over UDP reaches the collector', async () => {
    const { sender, collector } = await lab();
    expect(await sender.executeCommand('logger -n 192.168.100.50 -P 514 "witness"')).toBe('');
    expect(await collector.executeCommand('grep -c "witness" /var/log/syslog')).toBe('1');
  }, 30_000);
});

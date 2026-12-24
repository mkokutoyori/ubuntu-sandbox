/**
 * Probe — FortiOS `config log syslogd setting` / `set mode reliable`
 * (official_docs/forti-cli-ref-60.txt: "Enable reliable syslogging by
 * RFC6587"). The firewall opens the TCP connection when the collector is
 * configured (not at the first record), the connection is a locally
 * originated session listed by `diagnose sys session list`, and the records
 * reach a collector that loads imtcp. Discriminated with
 * `git stash push -q -- src/network`: 1 of 4 cases falls on the base (the
 * eager connection that local-out sessions list). Pass either way: the udp
 * witness (the list is not simply showing every collector), the delivery case
 * (the lazy connection already carried the records) and the refused-TCP case
 * (non-regression: no listener, no session).
 */
import { describe, it, expect } from 'vitest';
import { createDevice } from '@/network/devices/DeviceFactory';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { type Cli, taper } from './fortigateBatteryHarness';

async function lab(withTcpListener: boolean) {
  const fw = createDevice('firewall-fortinet', 0, 0) as unknown as Cli;
  const siem = new LinuxServer('linux-server', 'SIEM', 200, 0);
  siem.powerOn();
  new Cable('c').connect(fw.getPort('wan1') as never, siem.getPort('eth0') as never);
  await taper(fw, ['config system interface', 'edit wan1', 'set mode static', 'set ip 203.0.113.1 255.255.255.0', 'next', 'end']);
  await taper(siem as unknown as Cli, ['ip link set eth0 up', 'ip addr add 203.0.113.50/24 dev eth0', 'ip route add default via 203.0.113.1']);
  if (withTcpListener) {
    await taper(siem as unknown as Cli, [
      'sed -i \'s/^#module(load="imtcp")/module(load="imtcp")/;s/^#input(type="imtcp" port="514")/input(type="imtcp" port="514")/\' /etc/rsyslog.conf',
      'systemctl restart rsyslog',
    ]);
  }
  return { fw, siem };
}

const collector = (mode: string) => ['config log syslogd setting', 'set status enable', 'set server "203.0.113.50"', `set mode ${mode}`, 'set port 514', 'end'];

describe('FortiOS reliable syslog', () => {
  it('witness: mode udp opens no TCP session', async () => {
    const { fw } = await lab(true);
    await taper(fw, collector('udp'));
    expect(await fw.executeCommand('diagnose sys session list')).not.toMatch(/proto=6/);
  });

  it('opens the connection as soon as the collector is configured', async () => {
    const { fw } = await lab(true);
    await taper(fw, collector('reliable'));
    const sessions = await fw.executeCommand('diagnose sys session list');
    expect(sessions).toMatch(/proto=6 proto_state=01/);
    expect(sessions).toMatch(/->203\.0\.113\.50:514/);
  });

  it('delivers the records over that connection', async () => {
    const { fw, siem } = await lab(true);
    await taper(fw, collector('reliable'));
    await fw.executeCommand('diagnose log test');
    expect(await siem.executeCommand('tail -n 1 /var/log/syslog')).toMatch(/devname="/);
  });

  it('lists no session when the collector refuses TCP', async () => {
    const { fw } = await lab(false);
    await taper(fw, collector('reliable'));
    expect(await fw.executeCommand('diagnose sys session list')).toMatch(/total session 0/);
  });
});

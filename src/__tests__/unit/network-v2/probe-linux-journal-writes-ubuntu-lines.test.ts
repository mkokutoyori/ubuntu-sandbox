/*
 * Probe: what an Ubuntu 22.04 server writes to its journal and to /var/log/syslog, measured on SRV-WEB of the Brulerie lab of the syslog book.
 *
 * Before the fix, /var/log/syslog carried lines no Ubuntu writes, or real lines under the wrong writer:
 *   - `systemd: Started nginx.service.` — systemd 252 style id instead of the 249 job text, and no `[1]`: the forward to rsyslog was re-derived from SYSLOG_PID,
 *     where journald's server_forward_syslog (systemd-stable v249.11, src/journal/journald-syslog.c) prints `identifier[ucred.pid]: `;
 *   - `kernel: sshd[22] received signal SIGHUP from unknown`, `kernel[105]: sshd[22] terminated by signal SIGTERM`, `kernel: eth0: IPv4 address ... assigned`,
 *     `kernel: eth0: IPv6 address ? assigned`, `nginx[104]: Listening on TCP 0.0.0.0:80`, `sshd: Closed TCP listening socket`: no writer exists for any of them;
 *   - `kernel: eth0: Link is Up - 1000 Mbps Full Duplex` and `systemd: eth0: Gained carrier`: the e1000 driver of Linux v5.15 (drivers/net/ethernet/intel/e1000/
 *     e1000_main.c, pr_fmt "e1000: ") prints `%s NIC Link is Up %d Mbps %s, Flow Control: %s`, addrconf.c prints `ADDRCONF(NETDEV_CHANGE): %s: link becomes ready`
 *     under pr_fmt "IPv6: " the first time the carrier comes after the link went up, and networkd (src/network/networkd-link.c, v249) logs `Gained carrier`,
 *     `Lost carrier`, `Link UP`, `Link DOWN` as itself, systemd-networkd[pid];
 *   - `systemd: Received SIGHUP; restarting.` on reload AND restart: OpenSSH 8.9p1 sshd.c writes it itself, on SIGHUP only, and writes
 *     `Received signal %d; terminating.` on SIGTERM/SIGQUIT;
 *   - `systemd-journald: Journal started` in /var/log/syslog: server_driver_message is stored, never forwarded;
 *   - `systemd: Hostname set to <...> (static)`: hostnamed.c logs it as systemd-hostnamed;
 *   - `_SOURCE_REALTIME_TIMESTAMP=1797516700835759.8`: the timeval journald reads is integral.
 * Job lines are systemd 249 job.c (`Starting %s...`, `Started %s.`, `Stopping %s...`, `Stopped %s.`, `Reloading %s...`, `Reloaded %s.`) with the unit
 * Description, and unit.c `Deactivated successfully.`. The `Flow Control: RX` value is what QEMU and VirtualBox e1000 NICs negotiate in captured dmesg output.
 *
 * Discriminated with git stash on src/network: 14 of 16 cases fall before the fix. Pass either way: the WITNESS that a logger line reaches /var/log/syslog,
 * and the WITNESS that kernel boot lines reach /var/log/kern.log (before, through the re-derived journald forward; now through imklog reading /proc/kmsg).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  Logger.reset();
  EquipmentRegistry.getInstance().clear();
});

const NGINX = 'A high performance web server and a reverse proxy server';

function pair(): { web: LinuxServer; peer: LinuxServer; cable: Cable } {
  const web = new LinuxServer('linux-server', 'SRV-WEB');
  const peer = new LinuxServer('linux-server', 'SRV-LOGS');
  web.powerOn();
  peer.powerOn();
  const cable = new Cable('web-logs');
  cable.connect(web.getPort('eth0')!, peer.getPort('eth0')!);
  return { web, peer, cable };
}

const syslog = (server: LinuxServer): Promise<string> => server.executeCommand('cat /var/log/syslog');

describe('the journal and /var/log/syslog of an Ubuntu 22.04 server', () => {
  it('WITNESS: a logger line reaches /var/log/syslog', async () => {
    const { web } = pair();
    await web.executeCommand('logger -t essai bonjour');
    expect(await syslog(web)).toMatch(/ essai: bonjour$/m);
  });

  it('WITNESS: the kernel boot lines reach /var/log/kern.log', async () => {
    const { web } = pair();
    expect(await web.executeCommand('cat /var/log/kern.log')).toMatch(/kernel: \[ *\d+\.\d{6}\] Linux version 5\.15\.0-130-generic/);
  });

  it('a unit line is forwarded as systemd[1], never as a bare systemd', async () => {
    const { web } = pair();
    await web.executeCommand('systemctl start nginx');
    const text = await syslog(web);
    expect(text).toMatch(/ systemd\[1\]: Started A high performance web server and a reverse proxy server\.$/m);
    expect(text).not.toMatch(/ systemd: /);
  });

  it('a restart writes the systemd 249 job lines with the unit description', async () => {
    const { web } = pair();
    await web.executeCommand('systemctl start nginx');
    await web.executeCommand('systemctl restart nginx');
    const unit = await web.executeCommand('journalctl --no-pager -q -u nginx');
    expect(unit.split('\n').map((l) => l.replace(/^.*systemd\[1\]: /, ''))).toEqual([
      `Starting ${NGINX}...`,
      `Started ${NGINX}.`,
      `Stopping ${NGINX}...`,
      'nginx.service: Deactivated successfully.',
      `Stopped ${NGINX}.`,
      `Starting ${NGINX}...`,
      `Started ${NGINX}.`,
    ]);
  });

  it('opening a listening socket writes no line', async () => {
    const { web } = pair();
    await web.executeCommand('systemctl start nginx');
    expect(await syslog(web)).not.toContain('Listening on TCP');
  });

  it('sshd itself writes Received SIGHUP on reload, and only on reload', async () => {
    const { web } = pair();
    await web.executeCommand('systemctl reload ssh');
    await web.executeCommand('systemctl restart ssh');
    const auth = await web.executeCommand('cat /var/log/auth.log');
    expect(auth.match(/sshd\[\d+\]: Received SIGHUP; restarting\./g)).toHaveLength(1);
    expect(await syslog(web)).not.toContain('systemd[1]: Received SIGHUP');
  });

  it('sshd writes Received signal 15; terminating. when systemd stops it', async () => {
    const { web } = pair();
    await web.executeCommand('systemctl stop ssh');
    expect(await web.executeCommand('cat /var/log/auth.log')).toMatch(/sshd\[\d+\]: Received signal 15; terminating\./);
    expect(await syslog(web)).not.toContain('Closed TCP listening socket');
  });

  it('the kernel writes nothing when a process is killed by a signal', async () => {
    const { web } = pair();
    await web.executeCommand('sleep 300 &');
    await web.executeCommand('kill -9 $!');
    await web.executeCommand('systemctl restart cron');
    const text = await web.executeCommand('journalctl --no-pager');
    expect(text).not.toContain('received signal');
    expect(text).not.toContain('terminated by signal');
  });

  it('configuring an address writes no kernel line', async () => {
    const { web } = pair();
    await web.executeCommand('ip addr add 192.168.50.20/24 dev eth0');
    const kern = await web.executeCommand('cat /var/log/kern.log');
    expect(kern).not.toContain('IPv4 address');
    expect(kern).not.toContain('IPv6 address');
  });

  it('plugging the cable writes the e1000, addrconf and networkd lines', async () => {
    const { web } = pair();
    const text = await syslog(web);
    expect(text).toMatch(/kernel: \[ *\d+\.\d{6}\] e1000: eth0 NIC Link is Up 1000 Mbps Full Duplex, Flow Control: RX\n.*kernel: \[ *\d+\.\d{6}\] IPv6: ADDRCONF\(NETDEV_CHANGE\): eth0: link becomes ready\n.*systemd-networkd\[\d+\]: eth0: Gained carrier/);
  });

  it('unplugging the cable writes the e1000 and networkd lines', async () => {
    const { web, cable } = pair();
    cable.disconnect();
    const text = await syslog(web);
    expect(text).toMatch(/kernel: \[ *\d+\.\d{6}\] e1000: eth0 NIC Link is Down\n.*systemd-networkd\[\d+\]: eth0: Lost carrier/);
  });

  it('a replug does not announce the link ready a second time', async () => {
    const { web, peer, cable } = pair();
    cable.disconnect();
    new Cable('again').connect(web.getPort('eth0')!, peer.getPort('eth0')!);
    const text = await syslog(web);
    expect(text.match(/NIC Link is Up/g)).toHaveLength(2);
    expect(text.match(/link becomes ready/g)).toHaveLength(1);
  });

  it('ip link set down is networkd Link DOWN and Lost carrier, without a driver line', async () => {
    const { web } = pair();
    await web.executeCommand('ip link set eth0 down');
    const text = await syslog(web);
    expect(text).toMatch(/systemd-networkd\[\d+\]: eth0: Link DOWN\n.*systemd-networkd\[\d+\]: eth0: Lost carrier/);
    expect(text).not.toContain('NIC Link is Down');
  });

  it('the journald driver message is not forwarded to rsyslog', async () => {
    const { web } = pair();
    expect(await web.executeCommand('journalctl --no-pager')).toContain('Journal started');
    expect(await syslog(web)).not.toContain('Journal started');
  });

  it('hostnamed writes its own Hostname set to line', async () => {
    const { web } = pair();
    await web.executeCommand('hostnamectl set-hostname srv-web');
    expect(await syslog(web)).toMatch(/ systemd-hostnamed\[\d+\]: Hostname set to <srv-web> \(static\)$/m);
  });

  it('a journal timestamp is an integral number of microseconds', async () => {
    const { web, cable } = pair();
    cable.disconnect();
    const verbose = await web.executeCommand('journalctl -o verbose --no-pager');
    const stamps = verbose.split('\n').filter((l) => l.includes('_SOURCE_REALTIME_TIMESTAMP='));
    expect(stamps.length).toBeGreaterThan(0);
    for (const stamp of stamps) expect(stamp).toMatch(/_SOURCE_REALTIME_TIMESTAMP=\d+$/);
  });
});

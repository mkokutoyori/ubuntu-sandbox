/*
 * Probe: the units of the packages are the files the jammy packages ship, and Type=notify waits for READY=1.
 *
 * Measured first: fail2ban, isc-dhcp-server and rpcbind were declared `forking`, snmpd and snmptrapd `simple`, with a unit text rendered from a table; nfs-server was named after its alias; a user unit
 * of Type=notify was active as soon as its program was forked, and systemd-notify did not exist.
 *
 * Authority: the unit files of lldpd 1.0.13-1, snmpd and snmptrapd 5.9.1+dfsg-1ubuntu2, ifupdown 0.8.36+nmu1ubuntu3, network-manager 1.36.4-2ubuntu1, mysql-server-8.0 8.0.28-0ubuntu4, fail2ban
 * 0.11.2-6, radvd 2.18-3build2, vsftpd 3.0.5-0ubuntu1, samba 4.15.5~dfsg-0ubuntu5, isc-dhcp-server 4.4.1-2.3ubuntu2, rpcbind 1.2.6-2build1, nfs-utils 2.6.1-1ubuntu1 (archive.ubuntu.com);
 * systemd v249 src/core/service.c (service_notify_message, service_notify_message_authorized, service_sigchld_event) and src/notify/notify.c.
 *
 * Discrimination (the probe run on the parent commit): 10 of the 12 cases fall. Passing either way: the WITNESS, and `systemctl start` returning for a
 * program that says READY=1 (it returned at once before).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = async (line: string): Promise<string> => (await server.executeCommand(line)).replace(/\n$/, '');
const property = (unit: string, name: string): Promise<string> => run(`systemctl show -p ${name} --value ${unit}`);

beforeEach(() => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
});

async function install(name: string, service: readonly string[], script: readonly string[]): Promise<void> {
  await run(`printf '%s\\n' '#!/bin/bash' ${script.map((line) => `'${line}'`).join(' ')} > /usr/local/bin/${name}; chmod +x /usr/local/bin/${name}`);
  await run(`printf '%s\\n' '[Service]' 'ExecStart=/usr/local/bin/${name}' ${service.map((line) => `'${line}'`).join(' ')} > /etc/systemd/system/${name}.service; systemctl daemon-reload`);
}

describe('the units of the packages', () => {
  it('WITNESS: cron is simple and ssh is notify', async () => {
    expect([await property('cron', 'Type'), await property('ssh', 'Type')]).toEqual(['simple', 'notify']);
  });

  it('carry the Type= of their package', async () => {
    const types = { lldpd: 'notify', snmpd: 'notify', snmptrapd: 'notify', NetworkManager: 'dbus', 'isc-dhcp-server': 'simple', rpcbind: 'notify', smbd: 'notify', 'nfs-server': 'oneshot', networking: 'oneshot' };
    for (const [unit, type] of Object.entries(types)) expect([unit, await property(unit, 'Type')]).toEqual([unit, type]);
  });

  it('fail2ban is active at once: no Starting line', async () => {
    await run('apt-get install -y fail2ban');
    expect(await property('fail2ban', 'Type')).toBe('simple');
    const lines = await run('journalctl -u fail2ban -o cat --no-pager');
    expect(lines).toContain('Started Fail2Ban Service.');
    expect(lines).not.toContain('Starting Fail2Ban Service');
  });

  it('nfs-kernel-server is a name of nfs-server, which brings its daemons', async () => {
    expect(await run('systemctl start nfs-kernel-server; systemctl is-active nfs-server nfs-mountd nfsdcld nfs-idmapd')).toBe('active\nactive\nactive\nactive');
    expect(await run('systemctl status nfs-kernel-server | head -n 1')).toBe('● nfs-server.service - NFS server and services');
  });

  it('rpcbind starts after its socket', async () => {
    await run('systemctl start rpcbind');
    expect(await run('systemctl is-active rpcbind.socket rpcbind.service rpcbind.target')).toBe('active\nactive\nactive');
  });

  it('snmpd is skipped without its configuration, and listens on the loopback with the one of the package', async () => {
    await run('systemctl start snmpd');
    expect(await run('ss -Hlun | grep ":161 " | tr -s " " | cut -d " " -f 4')).toBe('127.0.0.1:161\n[::1]:161');
    await run('systemctl stop snmpd; rm /etc/snmp/snmpd.conf; systemctl start snmpd');
    expect(await property('snmpd', 'ConditionResult')).toBe('no');
    expect(await run('systemctl is-active snmpd')).toBe('inactive');
  });
});

describe('Type=notify', () => {
  it('is activating until the program says READY=1', async () => {
    await install('ready', ['Type=notify'], ['sleep 2', 'systemd-notify --ready --status="Serving 3 clients"', 'sleep 1000']);
    await run('systemctl start --no-block ready');
    expect(await run('systemctl is-active ready')).toBe('activating');
    await run('sleep 3');
    expect(await run('systemctl is-active ready')).toBe('active');
    expect(await run('systemctl status ready')).toContain('\n     Status: "Serving 3 clients"\n');
    expect(await property('ready', 'StatusText')).toBe('Serving 3 clients');
  });

  it('systemctl start returns when the program is ready', async () => {
    await install('ready', ['Type=notify'], ['sleep 2', 'systemd-notify --ready', 'sleep 1000']);
    expect(await run('systemctl start ready; echo $?; systemctl is-active ready')).toBe('0\nactive');
  });

  it('a program that ends without a word breaks the protocol', async () => {
    await install('mute', ['Type=notify'], ['exit 0']);
    expect(await run('systemctl start mute 2>&1')).toContain('Job for mute.service failed because the service did not take the steps required by its unit configuration.');
    expect(await property('mute', 'Result')).toBe('protocol');
  });

  it('a program that never says it is stopped by the start timeout', async () => {
    await install('slow', ['Type=notify', 'TimeoutStartSec=2'], ['sleep 1000']);
    expect(await run('systemctl start slow 2>&1')).toContain('Job for slow.service failed because a timeout was exceeded.');
    expect(await run('journalctl -u slow -o cat --no-pager')).toContain('slow.service: start operation timed out. Terminating.');
  });

  it('a child is not heard unless NotifyAccess= says so', async () => {
    const script = ['bash -c "systemd-notify --ready; :"', 'sleep 1000'];
    await install('heard', ['Type=notify', 'NotifyAccess=all'], script);
    await install('unheard', ['Type=notify', 'TimeoutStartSec=2'], script);
    expect(await run('systemctl start heard; systemctl is-active heard')).toBe('active');
    await run('systemctl start unheard');
    expect(await run('journalctl -u unheard -o cat --no-pager')).toMatch(/Got notification message from PID \d+, but reception only permitted for main PID \d+/);
    expect(await run('systemctl is-active unheard')).toBe('failed');
  });

  it('systemd-notify outside a service has nobody to tell', async () => {
    expect(await run('systemd-notify --ready 2>&1; echo $?')).toBe('No status data could be sent: $NOTIFY_SOCKET was not set\n1');
    expect(await run('systemd-notify --booted; echo $?')).toBe('0');
  });
});

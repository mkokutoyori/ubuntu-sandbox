/*
 * ufw 0.36.1 (ufw_0.36.1-4ubuntu0.1, Ubuntu 22.04) builds its firewall the way
 * lib/ufw/ufw-init-functions does: ufw_start creates the eighteen primary chains and
 * hooks each built-in chain to before-logging, before, after, after-logging, reject and
 * track in that order, restores /etc/ufw/before.rules and after.rules (shipped verbatim
 * from usr/share/ufw/iptables, so the ICMP echo-request and DHCP client rules come from
 * the file), then the user chains, the logging rules of backend_iptables
 * _get_logging_rules and the built-in policies from /etc/default/ufw. ufw_stop's
 * delete_chains flushes every chain, deletes only the secondary ones and sets the
 * built-in policies to ACCEPT, so the hooks stay. A blocked packet is logged by the
 * kernel with the "[UFW BLOCK] " prefix and routed to /var/log/ufw.log by
 * /etc/rsyslog.d/20-ufw.conf. `ufw --version` and `ufw logging` follow the script and
 * frontend.set_loglevel; /etc/default/ufw is the packaged file edited in place.
 *
 * Measured with `git stash push -u -- src/network`: 9 of 10 cases fall before the fix
 * (the /etc/default/ufw case on the packaged empty IPT_MODULES, which the old generated
 * file filled with three modules).
 * Witness passing either way: "a blocked port stays blocked", which proves the lab
 * filters at all, so that the ICMP and logging cases are not satisfied by a firewall
 * that lets everything through.
 */
import { describe, it, expect } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';

function lab(): { client: LinuxPC; server: LinuxServer } {
  const client = new LinuxPC('CLI');
  const server = new LinuxServer('linux-server', 'SRV');
  const sw = new CiscoSwitch('switch-cisco', 'SW', 4);
  client.powerOn();
  server.powerOn();
  new Cable('a').connect(client.getPort('eth0')!, sw.getPort('FastEthernet0/1')!);
  new Cable('b').connect(server.getPort('eth0')!, sw.getPort('FastEthernet0/2')!);
  const mask = new SubnetMask('255.255.255.0');
  client.getPort('eth0')!.configureIP(new IPAddress('10.0.0.1'), mask);
  server.getPort('eth0')!.configureIP(new IPAddress('10.0.0.2'), mask);
  return { client, server };
}

const HOOKS = ['before-logging', 'before', 'after', 'after-logging', 'reject', 'track'];

describe('ufw builds the chains ufw-init builds', () => {
  it('ufw --version prints the script banner', async () => {
    const { server } = lab();
    expect(await server.executeCommand('ufw --version')).toBe('ufw 0.36.1\nCopyright 2008-2021 Canonical Ltd.');
  });

  it('enable hooks INPUT to the six primary chains, in ufw-init order, under a DROP policy', async () => {
    const { server } = lab();
    await server.executeCommand('ufw enable');
    expect(await server.executeCommand('iptables -S INPUT'))
      .toBe(['-P INPUT DROP', ...HOOKS.map((stage) => `-A INPUT -j ufw-${stage}-input`)].join('\n'));
  });

  it('the echo-request rule comes from before.rules', async () => {
    const { server } = lab();
    await server.executeCommand('ufw enable');
    expect(await server.executeCommand('iptables -S ufw-before-input'))
      .toContain('-A ufw-before-input -p icmp -m icmp --icmp-type 8 -j ACCEPT');
  });

  it('a ping crosses the default deny, as before.rules allows it', async () => {
    const { client, server } = lab();
    await server.executeCommand('ufw enable');
    expect(await client.executeCommand('ping -c 1 -W 1 10.0.0.2')).toMatch(/1 packets transmitted, 1 received/);
  });

  it('a blocked port stays blocked', async () => {
    const { client, server } = lab();
    await server.executeCommand('ufw enable');
    expect(await client.executeCommand('nc -z -w 1 10.0.0.2 23; echo $?')).toMatch(/1$/);
  });

  it('the blocked packet reaches /var/log/ufw.log through rsyslog with the kernel line', async () => {
    const { client, server } = lab();
    await server.executeCommand('ufw enable');
    await client.executeCommand('nc -z -w 1 10.0.0.2 23');
    const log = await server.executeCommand('cat /var/log/ufw.log');
    expect(log).toMatch(/ SRV kernel: \[ *\d+\.\d{6}\] \[UFW BLOCK\] IN=eth0 OUT= MAC=\S+ SRC=10\.0\.0\.1 DST=10\.0\.0\.2 .* PROTO=TCP SPT=\d+ DPT=23 /);
  });

  it('logging medium adds the rate-limited LOG rule of _get_logging_rules', async () => {
    const { server } = lab();
    await server.executeCommand('ufw enable');
    expect(await server.executeCommand('ufw logging medium')).toBe('Logging enabled');
    expect(await server.executeCommand('iptables -S ufw-after-logging-input'))
      .toBe('-N ufw-after-logging-input\n-A ufw-after-logging-input -m limit --limit 3/min --limit-burst 10 -j LOG --log-prefix "[UFW BLOCK] "');
  });

  it('an unknown log level is refused by the parser, before set_loglevel', async () => {
    const { server } = lab();
    expect(await server.executeCommand('ufw logging loud')).toMatch(/^ERROR: Invalid syntax\n\nUsage: ufw COMMAND\n/);
  });

  it('the default policy is written into the packaged /etc/default/ufw', async () => {
    const { server } = lab();
    await server.executeCommand('ufw default allow incoming');
    const defaults = await server.executeCommand('cat /etc/default/ufw');
    expect(defaults).toContain('DEFAULT_INPUT_POLICY="ACCEPT"');
    expect(defaults).toMatch(/\nIPT_MODULES=""$/);
  });

  it('disable keeps the hooks and the primary chains, deletes the secondary ones, and accepts', async () => {
    const { server } = lab();
    await server.executeCommand('ufw enable');
    await server.executeCommand('ufw disable');
    expect(await server.executeCommand('iptables -S INPUT'))
      .toBe(['-P INPUT ACCEPT', ...HOOKS.map((stage) => `-A INPUT -j ufw-${stage}-input`)].join('\n'));
    expect(await server.executeCommand('iptables -S ufw-before-input')).toBe('-N ufw-before-input');
    expect(await server.executeCommand('iptables -S ufw-user-input 2>&1')).toMatch(/No chain\/target\/match by that name/);
  });
});

/**
 * Windows Defender Firewall: pfirewall.log, IPv6 filtering, ICMP type criterion, stateful replies, built-in rule set.
 *
 * Sources: log fields and entry layout from plaso's winfirewall parser and its sample log, the Vista capture of
 * thinking-about-network-security.blogspot.com (2009-07) and the TA-winfw README capture (2016); built-in rule names,
 * groups and state from a Get-NetFirewallRule capture (gist andreagx/b215e45f), their criteria from the
 * SharedAccess registry dump published by it-word.net.
 *
 * Discrimination (git stash of the sources): the file does not load before the change (it reads the module of the log, which did
 * not exist), so the 14 cases fall.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress, IPAddress, SubnetMask } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { Cable } from '@/network/hardware/Cable';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { renderFirewallLogEntry } from '@/network/devices/windows/firewallLog';
import { noFlags } from '@/network/tcp/types';

const LOG = 'C:\\Windows\\System32\\LogFiles\\Firewall\\pfirewall.log';

async function lab() {
  const server = new WindowsServer('SRV');
  const client = new LinuxPC('linux-pc', 'CLI', 0, 0);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  new Cable('c').connect(server.getPorts()[0], client.getPorts()[0]);
  const shell = PowerShellSubShell.create(server).subShell;
  const ps = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n').trim();
  await ps('New-NetIPAddress -InterfaceAlias "Ethernet 0" -IPAddress 2001:db8::1 -PrefixLength 64');
  await client.executeCommand('sudo ip -6 addr add 2001:db8::2/64 dev eth0');
  return { server, client, ps };
}

beforeEach(() => { EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); });

describe('windows firewall log, IPv6 and ICMP types', () => {
  it('WITNESS: without any rule the server answers over both families', async () => {
    const { client } = await lab();
    expect(await client.executeCommand('ping -c 1 10.0.0.1')).toContain(', 0% packet loss');
    expect(await client.executeCommand('ping -6 -c 1 2001:db8::1')).toContain(', 0% packet loss');
  });

  it('a dropped SYN leaves one line per packet in the default log file', async () => {
    const { client, ps } = await lab();
    await ps('Set-NetFirewallProfile -All -DefaultInboundAction Block -LogBlocked True');
    await client.executeCommand('nmap -Pn -p 445 10.0.0.1');
    const log = await ps(`Get-Content ${LOG}`);
    expect(log).toMatch(/^#Version: 1\.5$/m);
    expect(log).toMatch(/^#Fields: date time action protocol src-ip dst-ip src-port dst-port size tcpflags tcpsyn tcpack tcpwin icmptype icmpcode info path$/m);
    expect(log).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d DROP TCP 10\.0\.0\.2 10\.0\.0\.1 \d+ 445 \d+ S \d+ 0 \d+ - - - RECEIVE$/m);
  });

  it('nothing is written while logging is off', async () => {
    const { client, ps } = await lab();
    await ps('Set-NetFirewallProfile -All -DefaultInboundAction Block');
    await client.executeCommand('nmap -Pn -p 445 10.0.0.1');
    expect(await ps(`Test-Path ${LOG}`)).toBe('False');
  });

  it('LogAllowed writes one line per connection, not one per packet', async () => {
    const { client, ps } = await lab();
    await ps('Set-NetFirewallProfile -All -LogAllowed True');
    await client.executeCommand('nc -zv 10.0.0.1 445');
    const lines = (await ps(`Get-Content ${LOG}`)).split('\n').filter((line) => line.includes(' 445 '));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/ ALLOW TCP 10\.0\.0\.2 10\.0\.0\.1 \d+ 445 0 - 0 0 0 - - - RECEIVE$/);
  });

  it('a dropped echo request carries its ICMP type and code', async () => {
    const { client, ps } = await lab();
    await ps('Set-NetFirewallProfile -All -DefaultInboundAction Block -LogBlocked True');
    await client.executeCommand('ping -c 1 -W 1 10.0.0.1');
    expect(await ps(`Get-Content ${LOG}`)).toMatch(/ DROP ICMP 10\.0\.0\.2 10\.0\.0\.1 - - 84 - - - - 8 0 - RECEIVE$/m);
  });

  it('a full log is renamed to pfirewall.log.old', async () => {
    const { client, ps } = await lab();
    await ps('Set-NetFirewallProfile -All -DefaultInboundAction Block -LogBlocked True -LogMaxSizeKilobytes 1');
    await client.executeCommand('ping -c 12 -i 0.2 -W 1 10.0.0.1');
    expect(await ps(`Test-Path ${LOG}.old`)).toBe('True');
    expect(Number(await ps(`(Get-Item ${LOG}).Length`))).toBeLessThanOrEqual(1024);
  });

  it('the inbound default applies to IPv6, neighbour discovery excepted', async () => {
    const { client, ps } = await lab();
    await ps('Set-NetFirewallProfile -All -DefaultInboundAction Block');
    expect(await client.executeCommand('ping -6 -c 1 -W 1 2001:db8::1')).toContain(', 100% packet loss');
    await ps('Enable-NetFirewallRule -Name FPS-ICMP6-ERQ-In');
    expect(await client.executeCommand('ping -6 -c 1 2001:db8::1')).toContain(', 0% packet loss');
  });

  it('a rule can name an IPv6 prefix', async () => {
    const { client, ps } = await lab();
    await ps('New-NetFirewallRule -DisplayName NoV6 -Direction Inbound -Action Block -Protocol ICMPv6 -IcmpType 128 -RemoteAddress 2001:db8::/64');
    expect(await ps('(Get-NetFirewallRule -DisplayName NoV6 | Get-NetFirewallAddressFilter).RemoteAddress')).toBe('2001:db8::/64');
    expect(await client.executeCommand('ping -6 -c 1 -W 1 2001:db8::1')).toContain(', 100% packet loss');
    expect(await client.executeCommand('ping -c 1 10.0.0.1')).toContain(', 0% packet loss');
  });

  it('IcmpType decides: blocking timestamp requests leaves ping alone', async () => {
    const { client, ps } = await lab();
    await ps('New-NetFirewallRule -DisplayName T -Direction Inbound -Action Block -Protocol ICMPv4 -IcmpType 13');
    expect(await client.executeCommand('ping -c 1 10.0.0.1')).toContain(', 0% packet loss');
    await ps('Get-NetFirewallRule -DisplayName T | Get-NetFirewallPortFilter | Set-NetFirewallPortFilter -IcmpType 8');
    expect(await ps('(Get-NetFirewallRule -DisplayName T | Get-NetFirewallPortFilter).IcmpType')).toBe('8');
    expect(await client.executeCommand('ping -c 1 -W 1 10.0.0.1')).toContain(', 100% packet loss');
  });

  it('netsh reads the same criterion', async () => {
    const { client, server } = await lab();
    expect(await server.executeCommand('netsh advfirewall firewall add rule name=P protocol=icmpv4:8,any dir=in action=block')).toContain('Ok.');
    expect(await client.executeCommand('ping -c 1 -W 1 10.0.0.1')).toContain(', 100% packet loss');
  });

  it('an outbound block does not cut the replies of an accepted inbound connection', async () => {
    const { client, ps } = await lab();
    await ps('New-NetFirewallRule -DisplayName NoOut -Direction Outbound -Action Block -RemoteAddress 10.0.0.2');
    expect(await client.executeCommand('nc -zv 10.0.0.1 445')).toMatch(/succeeded|open/);
    expect(await client.executeCommand('ping -c 1 10.0.0.1')).toContain(', 0% packet loss');
    expect(await ps('ping -n 1 10.0.0.2')).toContain('(100% loss)');
  });

  it('a rule can name two profiles', async () => {
    const { ps } = await lab();
    await ps('New-NetFirewallRule -DisplayName Two -Direction Inbound -Action Allow -Profile Domain,Private');
    expect(await ps('(Get-NetFirewallRule -DisplayName Two).Profile')).toBe('Domain, Private');
  });

  it('sharing a folder enables the File and Printer Sharing group', async () => {
    const { ps } = await lab();
    expect(await ps('(Get-NetFirewallRule -Name FPS-SMB-In-TCP).Enabled')).toBe('False');
    await ps('New-Item -ItemType Directory C:\\Commun | Out-Null');
    await ps('New-SmbShare -Name Commun -Path C:\\Commun');
    expect(await ps('(Get-NetFirewallRule -Name FPS-SMB-In-TCP).Enabled')).toBe('True');
  });

  it('entry layout matches the captured lines', () => {
    const at = new Date(2009, 6, 21, 21, 48, 12);
    const common = { at, source: '10.0.0.3', destination: '10.0.0.2', sourcePort: 36950, destinationPort: 445 };
    expect(renderFirewallLogEntry({
      ...common, action: 'DROP', direction: 'Inbound', protocolNumber: 6, bytes: 44,
      segment: { flags: { ...noFlags(), syn: true }, sequence: 4211909807, acknowledgement: 0, window: 2048 },
    })).toBe('2009-07-21 21:48:12 DROP TCP 10.0.0.3 10.0.0.2 36950 445 44 S 4211909807 0 2048 - - - RECEIVE');
    expect(renderFirewallLogEntry({ ...common, action: 'DROP', direction: 'Outbound', protocolNumber: 17, bytes: 60 }))
      .toBe('2009-07-21 21:48:12 DROP UDP 10.0.0.3 10.0.0.2 36950 445 0 - - - - - - - SEND');
    expect(renderFirewallLogEntry({
      ...common, action: 'ALLOW', direction: 'Outbound', protocolNumber: 6, bytes: 44,
      segment: { flags: { ...noFlags(), syn: true }, sequence: 1, acknowledgement: 0, window: 1 },
    })).toBe('2009-07-21 21:48:12 ALLOW TCP 10.0.0.3 10.0.0.2 36950 445 0 - 0 0 0 - - - SEND');
  });
});

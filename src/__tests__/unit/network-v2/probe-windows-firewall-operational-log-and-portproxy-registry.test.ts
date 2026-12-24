/**
 * The firewall writes what changes in it to its own log, and netsh interface portproxy stores its rules in the registry.
 *
 * Sources: Microsoft Learn "Firewall Rule Processing" (dd364427: texts and order of the fields of events 2003 to 2006),
 * a full capture of event 2004 on Microsoft Q&A (channel, provider GUID, keywords, EventData), artefacts.help "Windows
 * Firewall" (setting names, rule parameters) and "PortProxy" (Services\PortProxy\v4tov4\tcp, name address/port, data
 * address/port), wazuh.com (SID in Modifying User), Set-NetFirewallProfile reference (-Name has the alias Profile).
 *
 * Discrimination (git stash of the sources): 6 of the 7 cases fall before the change. Passes either way: the WITNESS
 * (netsh shows the rule it added and the relay works).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress, IPAddress, SubnetMask } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { Cable } from '@/network/hardware/Cable';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

const LOG = 'Microsoft-Windows-Windows Firewall With Advanced Security/Firewall';
const PROXY_KEY = 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\PortProxy\\v4tov4\\tcp';
const ADD_PROXY = 'netsh interface portproxy add v4tov4 listenport=8445 listenaddress=0.0.0.0 connectport=445 connectaddress=127.0.0.1';

function lab() {
  const server = new WindowsServer('SRV');
  const client = new LinuxPC('linux-pc', 'CLI', 0, 0);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  new Cable('c').connect(server.getPorts()[0], client.getPorts()[0]);
  const shell = PowerShellSubShell.create(server).subShell;
  const ps = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n').trim();
  const last = (): Promise<string> => ps(`Get-WinEvent -LogName "${LOG}" -MaxEvents 1 | Format-List Id,Message`);
  return { server, client, ps, last };
}

beforeEach(() => { EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); });

describe('the firewall operational log', () => {
  it('2004: a rule added by the cmdlet, with its parameters, the user and the WMI host', async () => {
    const { ps, last } = lab();
    await ps('New-NetFirewallRule -Name MajPilotes -DisplayName "Driver update" -Direction Inbound -Protocol TCP -LocalPort 8445 -Action Allow');
    const event = await last();
    expect(event).toMatch(/^Id\s+: 2004$/m);
    expect(event).toContain('A rule has been added to the Windows Defender Firewall exception list.');
    expect(event).toMatch(/Rule ID:\s+MajPilotes[\s\S]*Rule Name:\s+Driver update[\s\S]*Active:\s+Yes[\s\S]*Direction:\s+Inbound[\s\S]*Profiles:\s+Private,Domain, Public[\s\S]*Action:\s+Allow[\s\S]*Protocol:\s+TCP/);
    expect(event).toMatch(/Modifying User:\s+S-1-5-21-[\d-]+-500/);
    expect(event).toMatch(/Modifying Application:\s+C:\\Windows\\System32\\wbem\\WmiPrvSE\.exe/);
  });

  it('2005 on a change and 2006 on a removal', async () => {
    const { ps, last } = lab();
    await ps('Disable-NetFirewallRule -Name RemoteDesktop-UserMode-In-TCP');
    expect(await last()).not.toMatch(/2004/);
    await ps('Enable-NetFirewallRule -Name RemoteDesktop-UserMode-In-TCP');
    expect(await last()).toMatch(/^Id\s+: 2005$[\s\S]*A rule has been modified in the Windows Defender Firewall exception list\.[\s\S]*Active:\s+Yes/m);
    await ps('Remove-NetFirewallRule -Name RemoteDesktop-UserMode-In-TCP');
    expect(await last()).toMatch(/^Id\s+: 2006$[\s\S]*Deleted Rule:[\s\S]*Rule ID:\s+RemoteDesktop-UserMode-In-TCP/m);
  });

  it('netsh signs with its own image', async () => {
    const { ps, last } = lab();
    await ps('netsh advfirewall firewall add rule name="Zorglub" dir=in action=allow protocol=TCP localport=9999');
    expect(await last()).toMatch(/^Id\s+: 2004$[\s\S]*Rule Name:\s+Zorglub[\s\S]*Modifying Application:\s+C:\\Windows\\System32\\netsh\.exe/m);
  });

  it('2003: the default action and the state of a profile, through -Profile as through -Name', async () => {
    const { ps, last } = lab();
    await ps('Set-NetFirewallProfile -Profile Public -DefaultInboundAction Block');
    expect(await ps('(Get-NetFirewallProfile -Profile Public).DefaultInboundAction')).toBe('Block');
    expect(await last()).toMatch(/^Id\s+: 2003$[\s\S]*A Windows Defender Firewall setting in the Public profile has changed\.[\s\S]*Type:\s+Default Inbound Action[\s\S]*Value:\s+Block/m);
    await ps('Set-NetFirewallProfile -Name Public -Enabled False');
    expect(await last()).toMatch(/Type:\s+Enable Windows Defender Firewall[\s\S]*Value:\s+No/);
  });
});

describe('the port proxy lives in the registry', () => {
  it('netsh writes the value the forensic tools read, and removes it', async () => {
    const { ps } = lab();
    await ps(ADD_PROXY);
    expect(await ps(`(Get-ItemProperty ${PROXY_KEY})."0.0.0.0/8445"`)).toBe('127.0.0.1/445');
    expect(await ps(`reg query "HKLM\\SYSTEM\\CurrentControlSet\\Services\\PortProxy\\v4tov4\\tcp"`)).toMatch(/0\.0\.0\.0\/8445\s+REG_SZ\s+127\.0\.0\.1\/445/);
    await ps('netsh interface portproxy delete v4tov4 listenport=8445 listenaddress=0.0.0.0');
    expect(await ps(`(Get-ItemProperty ${PROXY_KEY})."0.0.0.0/8445"`)).toBe('');
  });

  it('a value removed from the registry is a rule netsh no longer shows and a port that closes', async () => {
    const { client, ps } = lab();
    await ps(ADD_PROXY);
    expect(await client.executeCommand('nmap -Pn -p 8445 10.0.0.1')).toMatch(/8445\/tcp open/);
    await ps(`Remove-ItemProperty ${PROXY_KEY} -Name "0.0.0.0/8445"`);
    expect(await ps('netsh interface portproxy show all')).not.toContain('8445');
    expect(await client.executeCommand('nmap -Pn -p 8445 10.0.0.1')).toMatch(/8445\/tcp filtered/);
  });

  it('WITNESS: netsh shows the rule it added and the proxy relays to the target', async () => {
    const { client, ps } = lab();
    await ps(ADD_PROXY);
    expect(await ps('netsh interface portproxy show all')).toMatch(/0\.0\.0\.0\s+8445\s+127\.0\.0\.1\s+445/);
    expect(await client.executeCommand('nc -zv 10.0.0.1 8445')).toMatch(/succeeded|open/);
  });
});

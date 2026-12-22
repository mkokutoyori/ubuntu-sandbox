/**
 * Measured while preparing the SSH chapter of the Windows Server book: `Get-NetFirewallRule -Name *ssh*`
 * answered "No MSFT_NetFirewallRule objects found with property 'Name' matching '*ssh*'". A CIM query whose
 * value carries a wildcard reports nothing when nothing matches; only an exact value reports an error.
 *
 * Authority: PowerShell v7.6.0, cimSupport/cmdletization/cim/clientSideQuery.cs,
 * PropertyValueRegularFilter.GetDefaultBehaviorWhenNoMatchesFound (SilentlyContinue for a wildcard,
 * ReportErrors otherwise).
 *
 * Discrimination (git stash of the source files): the six wildcard cases and the count fall. The exact-value
 * cases and the matching wildcard are witnesses, green either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

describe('CIM queries that match nothing', () => {
  let ps: (line: string) => Promise<string>;

  beforeEach(() => {
    const server = new WindowsServer('SRV', 0, 0);
    server.powerOn();
    server.setCurrentUser('Administrator');
    const { subShell } = PowerShellSubShell.create(server);
    ps = async (line) => (await subShell.processLine(line)).output.join('\n').trim();
  });

  it.each([
    'Get-NetFirewallRule -Name *zorglub*',
    'Get-NetFirewallRule -DisplayName zorg?',
    'Get-NetAdapter -Name zorg*',
    'Get-NetIPInterface -InterfaceAlias zorg*',
    'Get-NetConnectionProfile -Name zorg*',
    'Get-DnsClient -InterfaceAlias zorg*',
  ])('says nothing for a wildcard: %s', async (line) => {
    expect(await ps(line)).toBe('');
  });

  it('leaves an empty collection behind', async () => {
    expect(await ps('@(Get-NetFirewallRule -Name *zorglub*).Count')).toBe('0');
  });

  it('WITNESS: a wildcard that matches returns the rules', async () => {
    expect(await ps('(Get-NetFirewallRule -Name RemoteDesktop-*).Name')).toBe('RemoteDesktop-UserMode-In-TCP\nRemoteDesktop-UserMode-In-UDP');
  });

  it.each([
    ['Get-NetFirewallRule -Name zorglub', 'MSFT_NetFirewallRule', 'Name'],
    ['Get-NetAdapter -Name zorglub', 'MSFT_NetAdapter', 'Name'],
  ])('WITNESS: an exact value reports the error: %s', async (line, cimClass, property) => {
    expect(await ps(line)).toContain(
      `No ${cimClass} objects found with property '${property}' equal to 'zorglub'.  Verify the value of the property and retry.`);
  });
});

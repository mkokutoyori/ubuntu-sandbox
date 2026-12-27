/**
 * GetType() and Get-Member name the .NET type of what a cmdlet returns.
 * Measured on 60 cmdlets before the change: 23 of them answered
 * System.Management.Automation.PSCustomObject for a typed object.
 *
 * Authorities: the Outputs section of each page of learn.microsoft.com
 * (PowerShell 7.6, ServerManager, DnsClient, LocalAccounts) and, where a page
 * gives another namespace than the class, the .NET API page of the class
 * (ComputerInfo, FileHashInfo). Test-NetConnection stays untyped: its page says
 * NetConnectionResults, which is not a type name.
 *
 * Also: Out-String had its own table, Out-Host, Out-File and `>` wrote
 * Key=Value; all four now write the default view of the console.
 *
 * Discrimination (production files checked out before the change): 30 cases of
 * 33 fall. Passing either way: the two witnesses, and the selection that stays
 * a PSCustomObject (non-regression).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

function console_(): (line: string) => Promise<string> {
  const server = new WindowsServer('SRV');
  server.powerOn();
  server.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(server).subShell;
  return async (line) => (await shell.processLine(line)).output.join('\n').trim();
}

const TYPES: ReadonlyArray<readonly [string, string]> = [
  ['Get-Command Get-Item', 'System.Management.Automation.CmdletInfo'],
  ['Get-Command ping', 'System.Management.Automation.ApplicationInfo'],
  ['Get-Alias ls', 'System.Management.Automation.AliasInfo'],
  ['Get-Variable PID', 'System.Management.Automation.PSVariable'],
  ['Get-PSDrive C', 'System.Management.Automation.PSDriveInfo'],
  ['Get-PSProvider FileSystem', 'System.Management.Automation.ProviderInfo'],
  ['Get-Location', 'System.Management.Automation.PathInfo'],
  ['Resolve-Path C:\\Windows', 'System.Management.Automation.PathInfo'],
  ['Get-Host', 'System.Management.Automation.Internal.Host.InternalHost'],
  ['New-PSSessionOption', 'System.Management.Automation.Remoting.PSSessionOption'],
  ['Get-History', 'Microsoft.PowerShell.Commands.HistoryInfo'],
  ['Get-ComputerInfo', 'Microsoft.PowerShell.Commands.ComputerInfo'],
  ['Get-FileHash C:\\Windows\\win.ini', 'Microsoft.PowerShell.Commands.FileHashInfo'],
  ['Get-LocalGroupMember Administrators', 'Microsoft.PowerShell.Commands.LocalPrincipal'],
  ['1,2 | Measure-Object -Sum', 'Microsoft.PowerShell.Commands.GenericMeasureInfo'],
  ['"a b" | Measure-Object -Word', 'Microsoft.PowerShell.Commands.TextMeasureInfo'],
  ['Test-Connection 127.0.0.1 -Count 1', 'Microsoft.PowerShell.Commands.TestConnectionCommand+PingStatus'],
  ['Get-TimeZone', 'System.TimeZoneInfo'],
  ['Get-Culture', 'System.Globalization.CultureInfo'],
  ['Get-WinEvent -ListLog System', 'System.Diagnostics.Eventing.Reader.EventLogConfiguration'],
  ['Get-Item Env:PATH', 'System.Collections.DictionaryEntry'],
  ['Get-Item Alias:ls', 'System.Management.Automation.AliasInfo'],
  ['Get-WindowsFeature DNS', 'Microsoft.Windows.ServerManager.Commands.Feature'],
  ['Resolve-DnsName localhost', 'Microsoft.DnsClient.Commands.DnsRecord'],
  ['(Get-Acl C:\\Windows).Access', 'System.Security.AccessControl.FileSystemAccessRule'],
  ['(Get-Acl HKLM:\\SOFTWARE).Access', 'System.Security.AccessControl.RegistryAccessRule'],
  ['Get-MpPreference', 'Microsoft.Management.Infrastructure.CimInstance'],
];

describe('the .NET type of what a cmdlet returns', () => {
  it('witness: a service, a process, a file already name theirs', async () => {
    const ps = console_();
    expect(await ps('(Get-Service Dhcp).GetType().FullName')).toBe('System.ServiceProcess.ServiceController');
    expect(await ps('(Get-Item C:\\Windows\\win.ini).GetType().FullName')).toBe('System.IO.FileInfo');
  });

  it.each(TYPES)('%s returns %s', async (command, type) => {
    const ps = console_();
    await ps('$null');
    expect(await ps(`(@(${command})[0]).GetType().FullName`)).toBe(type);
    expect(await ps(`${command} | Get-Member | Out-String`)).toContain(`TypeName: ${type}`);
  });

  it('GetType().Name of a nested type is its own name', async () => {
    expect(await console_()('(Test-Connection 127.0.0.1 -Count 1).GetType().Name')).toBe('PingStatus');
  });

  it('a selection and a custom object stay PSCustomObject', async () => {
    const ps = console_();
    expect(await ps('(Get-FileHash C:\\Windows\\win.ini | Select-Object Hash).GetType().Name')).toBe('PSCustomObject');
    expect(await ps('([pscustomobject]@{ A = 1 }).GetType().Name')).toBe('PSCustomObject');
  });
});

describe('one display of an object, wherever it is written', () => {
  it('Out-String, Out-Host, Out-File and the redirection show what the console shows', async () => {
    const ps = console_();
    await ps('Set-Location C:\\Windows\\Temp');
    const shown = await ps('Get-Service Dhcp');
    expect(shown).toMatch(/Status\s+Name\s+DisplayName/);
    expect(await ps('Get-Service Dhcp | Out-String')).toBe(shown);
    expect(await ps('Get-Service Dhcp | Out-Host')).toBe(shown);
    await ps('Get-Service Dhcp | Out-File a.txt');
    expect(await ps('Get-Content a.txt')).toBe(shown);
    await ps('Get-Service Dhcp > b.txt');
    expect(await ps('Get-Content b.txt')).toBe(shown);
  });

  it('Out-String -Stream gives one string for each line', async () => {
    expect(await console_()("('a','b' | Out-String -Stream).Count")).toBe('2');
  });

  it('witness: strings are written as they are', async () => {
    expect(await console_()("'a','b' | Out-String")).toBe('a\nb');
  });
});

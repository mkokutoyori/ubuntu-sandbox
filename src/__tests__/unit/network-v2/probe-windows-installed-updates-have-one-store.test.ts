/*
 * The installed updates of a Windows machine live in one place, the Component Based Servicing packages of its registry, and
 * every view reads them: Get-HotFix, Get-CimInstance, wmic qfe, systeminfo. The revision `ver` prints is the UBR value.
 * Sources: PowerShell v7.6.0 Hotfix.cs, HotFixResources.resx, TypeTable_Types_Ps1Xml.cs, DotNetTypes_format_ps1xml.cs;
 * Microsoft KB5011497 (20348.587) and KB5075941 (22631.6649); "Security guidelines for system services in Windows Server"
 * for the four update services.
 * Before the change 8 of the 9 cases fail. Passes either way: the WITNESS case (`ver` announced the same builds).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

const PACKAGES = 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\Packages';

function machine() {
  const server = new WindowsServer('SRV');
  const shell = PowerShellSubShell.create(server).subShell;
  const ps = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n');
  return { server, ps };
}

beforeEach(() => { EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); });

describe('windows installed updates', () => {
  it('WITNESS: ver announces the build of each edition', async () => {
    expect(await machine().server.executeCommand('ver')).toContain('[Version 10.0.20348.587]');
    expect(await new WindowsPC('windows-pc', 'P').executeCommand('ver')).toContain('[Version 10.0.22631.6649]');
  });

  it('Get-HotFix prints the five columns of its table view', async () => {
    const lines = (await machine().ps('Get-HotFix')).split('\n').filter(Boolean);
    expect(lines).toEqual([
      'Source        Description      HotFixID      InstalledBy          InstalledOn',
      '------        -----------      --------      -----------          -----------',
      'SRV           Security Update  KB5011497     NT AUTHORITY\\SYSTEM  3/8/2022 12:00:00 AM',
    ]);
  });

  it('Get-HotFix -Id refuses an update that is not installed', async () => {
    const { ps } = machine();
    expect(await ps('(Get-HotFix -Id kb5011497).HotFixID')).toBe('KB5011497');
    expect(await ps('Get-HotFix -Id KB1')).toBe("Get-HotFix: Cannot find the requested hotfix on the 'localhost' computer. Verify the input and run the command again.");
  });

  it('InstalledOn is a date that sorts and compares', async () => {
    expect(await machine().ps('(Get-HotFix).InstalledOn.Year')).toBe('2022');
  });

  it('systeminfo lists the hotfixes before the network cards', async () => {
    expect(await machine().server.executeCommand('systeminfo'))
      .toContain('Hotfix(s):                 1 Hotfix(s) Installed.\n                           [01]: KB5011497\nNetwork Card(s):');
  });

  it('wmic qfe answers for a workstation', async () => {
    expect(await new WindowsPC('windows-pc', 'P').executeCommand('wmic qfe get HotFixID,InstalledOn')).toMatch(/KB5075941\s+2\/10\/2026/);
  });

  it('a package removed from the store leaves every view', async () => {
    const { server, ps } = machine();
    expect(await ps('Get-HotFix')).toContain('KB5011497');
    await ps(`Remove-Item '${PACKAGES}' -Recurse`);
    expect(await ps('Get-HotFix')).toBe('');
    expect(await server.executeCommand('systeminfo')).toContain('Hotfix(s):                 N/A');
    expect(await server.executeCommand('wmic qfe get HotFixID')).not.toContain('KB');
  });

  it('ver reads the UBR value of the registry', async () => {
    const { server, ps } = machine();
    await ps("Set-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion' -Name UBR -Value 4405");
    expect(await server.executeCommand('ver')).toContain('[Version 10.0.20348.4405]');
  });

  it('the update services exist and start on demand', async () => {
    const { ps } = machine();
    expect(await ps('(Get-Service wuauserv,BITS,UsoSvc,TrustedInstaller).StartType')).toBe('Manual\nManual\nManual\nManual');
    expect(await ps('(Get-Service wuauserv).Status')).toBe('Stopped');
  });
});

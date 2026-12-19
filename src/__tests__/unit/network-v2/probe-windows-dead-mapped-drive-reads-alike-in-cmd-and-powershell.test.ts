/**
 * Probe — a mapped drive whose reconnection fails: what each view says.
 *
 * TODO.md recorded, from chapter 8 of the Windows Server book, that after
 * the server closes the session of a drive mapped with a password that has
 * since changed, `cmd /c dir Z:\` answers `The user name or password is
 * incorrect.` while `Get-ChildItem Z:\` answers `Cannot find path 'Z:\'
 * because it does not exist.`, and took the second for a defect.
 *
 * It is not one. Read in PowerShell 7.6.0 (github.com/PowerShell/PowerShell,
 * tag v7.6.0): `ItemCmdletProvider.ItemExists(path, context)`
 * (engine/namespaces/ItemProviderBase.cs) wraps the provider call in
 * `catch (Exception) {}` and answers false; the LocationGlobber, finding no
 * item for a path without wildcard, throws `ItemNotFoundException` with the
 * id `PathNotFound` and `SessionStateStrings.PathNotFound`, "Cannot find path
 * '{0}' because it does not exist.". The redirector's 1326 never reaches the
 * cmdlet. The premise is closed; what PowerShell owes is that the access
 * really goes to the server, which the 4625 counted on SRV1 shows.
 *
 * Measured along the way, and fixed:
 *   - `Set-Location Z:` answered `Cannot find drive. A drive with the name
 *     'Z' does not exist.` while `Get-PSDrive Z` lists the drive.
 *     `SessionStateInternal.SetLocation` (engine/SessionStateLocationAPIs.cs)
 *     takes the drive from the drive table, completes `Z:` into `Z:\` plus
 *     the drive's current location, and throws `PathNotFound` when the
 *     globber finds nothing: the drive exists, its root does not answer.
 *   - `Get-SmbMapping` answered `OK` where `net use` answered `Disconnected`
 *     for the same mapping at the same instant: the cmdlet read the status
 *     stored at mapping time, `net use` the state of the session.
 *
 * Discrimination with `git stash`: 3 of the 8 cases fail before the change
 * (Set-Location's message, Set-Location leaving the drive table alone in
 * the same wording as Get-ChildItem, Get-SmbMapping's status). Pass either
 * way: the WITNESS (the mapping lists the share before the password
 * changes), Get-ChildItem's and Test-Path's answers with their logon
 * failure on the server (the contract read in the source above), cmd's
 * 1326, and Get-PSDrive listing the drive.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask, MACAddress } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.reset();
});

type Shell = (line: string) => Promise<string>;

function shellOf(device: WindowsPC): Shell {
  const sub = PowerShellSubShell.create(device).subShell;
  return async (line) => (await sub.processLine(line)).output.join('\n');
}

async function lab(): Promise<{ server: Shell; station: Shell; failedLogons: () => Promise<number> }> {
  const host = new WindowsServer('SRV1');
  const pc = new WindowsPC('windows-pc', 'POSTE');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  for (const device of [host, pc, sw]) device.powerOn();
  new Cable('c1').connect(host.getPorts()[0], sw.getPorts()[0]);
  new Cable('c2').connect(pc.getPorts()[0], sw.getPorts()[1]);
  const mask = new SubnetMask('255.255.255.0');
  host.getPorts()[0].configureIP(new IPAddress('10.0.0.10'), mask);
  pc.getPorts()[0].configureIP(new IPAddress('10.0.0.40'), mask);
  host.setCurrentUser('Administrator');
  const server = shellOf(host);
  const station = shellOf(pc);
  await server('New-LocalUser -Name marie -Password (ConvertTo-SecureString "Trois-cafes-sans-sucre!" -AsPlainText -Force)');
  await server('New-Item -ItemType Directory -Path C:\\Compta');
  await server('Set-Content C:\\Compta\\clients.csv "id;client"');
  await server('icacls C:\\Compta /grant "marie:(OI)(CI)M"');
  await server('New-SmbShare -Name Compta -Path C:\\Compta -ChangeAccess marie');
  await station('net use Z: \\\\10.0.0.10\\Compta /user:marie Trois-cafes-sans-sucre!');
  const failedLogons = async () => Number((await server(
    "(Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625} -ErrorAction SilentlyContinue | Measure-Object).Count",
  )).trim());
  return { server, station, failedLogons };
}

async function breakTheMapping(server: Shell): Promise<void> {
  await server('net user marie Nouveau-mot-de-passe-1');
  await server('Close-SmbSession -ClientComputerName 10.0.0.40 -Force');
}

describe('a mapped drive whose reconnection fails reads alike in cmd and PowerShell', () => {
  it('WITNESS: before the password changes, the mapping lists the share', async () => {
    const { station } = await lab();
    expect(await station('Get-ChildItem Z:\\ -Name')).toBe('clients.csv');
    expect(await station('Get-SmbMapping -LocalPath Z:')).toMatch(/^OK\s+Z:/m);
  }, 60_000);

  it('Get-ChildItem answers PathNotFound, and the attempt reaches the server', async () => {
    const { server, station, failedLogons } = await lab();
    await breakTheMapping(server);
    const before = await failedLogons();
    expect(await station('Get-ChildItem Z:\\')).toBe("Get-ChildItem: Cannot find path 'Z:\\' because it does not exist.");
    expect(await failedLogons()).toBeGreaterThan(before);
  }, 60_000);

  it('Test-Path answers False, and the attempt reaches the server', async () => {
    const { server, station, failedLogons } = await lab();
    await breakTheMapping(server);
    const before = await failedLogons();
    expect(await station('Test-Path Z:\\')).toBe('False');
    expect(await failedLogons()).toBeGreaterThan(before);
  }, 60_000);

  it('cmd answers the redirector error 1326', async () => {
    const { server, station } = await lab();
    await breakTheMapping(server);
    expect(await station('cmd /c dir Z:\\')).toBe('The user name or password is incorrect.');
  }, 60_000);

  it('Get-PSDrive still lists Z, rooted at the share', async () => {
    const { server, station } = await lab();
    await breakTheMapping(server);
    expect(await station('(Get-PSDrive Z).Root')).toBe('\\\\10.0.0.10\\Compta');
  }, 60_000);

  it('Set-Location Z: finds the drive and not its root', async () => {
    const { server, station } = await lab();
    await breakTheMapping(server);
    expect(await station('Set-Location Z:')).toBe("Set-Location: Cannot find path 'Z:\\' because it does not exist.");
  }, 60_000);

  it('Set-Location Z: fails with the error id of a missing path and stays where it was', async () => {
    const { server, station } = await lab();
    const before = await station('(Get-Location).Path');
    await breakTheMapping(server);
    await station('Set-Location Z: -ErrorAction SilentlyContinue');
    expect(await station('$Error[0].FullyQualifiedErrorId')).toBe('PathNotFound,Microsoft.PowerShell.Commands.SetLocationCommand');
    expect(await station('(Get-Location).Path')).toBe(before);
  }, 60_000);

  it('Get-SmbMapping and net use give the same status for the same mapping', async () => {
    const { server, station } = await lab();
    await breakTheMapping(server);
    await station('cmd /c dir Z:\\');
    expect(await station('net use')).toMatch(/^Disconnected\s+Z:/m);
    expect(await station('(Get-SmbMapping -LocalPath Z:).Status')).toBe('Disconnected');
  }, 60_000);
});

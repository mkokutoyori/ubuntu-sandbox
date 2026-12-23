/*
 * Microsoft Defender Antivirus end to end: real-time inspection, quarantine, scans, exclusions, tamper protection,
 * definitions through WSUS, protected service, event log, MpCmdRun, lab export.
 *
 * Measured before the change: the Defender module was only a list of names, every cmdlet answered "not recognized",
 * a file holding the EICAR test string was an ordinary file, and WinDefend did not exist.
 * Sources: learn.microsoft.com Defender module and "Event IDs and error codes", the EICAR rule (68 characters, then only
 * white space, 128 characters at most), captured 1116 events, Win32 error 225, .NET Win32Marshal.cs v10.0.0,
 * PowerShell v7.6.0 ServiceResources.resx and ProcessResources.resx, samba NT_STATUS_VIRUS_INFECTED.
 *
 * Before the change every case fails except the two named WITNESS, which prove the lab and pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EICAR_SIGNATURE } from '@/network/devices/firewall/inspection/ContentInspector';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { exportTopology, importTopology } from '@/store/topologySerializer';

const LOG = 'Microsoft-Windows-Windows Defender/Operational';
const MPCMDRUN = "& 'C:\\Program Files\\Windows Defender\\MpCmdRun.exe'";
const INFECTED = 'Operation did not complete successfully because the file contains a virus or potentially unwanted software.';
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

type Typed = (line: string) => Promise<string>;

beforeEach(() => { resetCounters(); resetDeviceCounters(); });

function console_(device: WindowsPC): Typed {
  device.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(device).subShell;
  return async (line) => (await shell.processLine(line)).output.join('\n');
}

async function server(): Promise<{ device: WindowsServer; ps: Typed }> {
  const device = new WindowsServer('SRV');
  const ps = console_(device);
  await ps('New-Item C:\\Partage -ItemType Directory');
  await ps(`$eicar = '${EICAR_SIGNATURE}'`);
  return { device, ps };
}

const eventIds = async (ps: Typed): Promise<number[]> =>
  (await ps(`Get-WinEvent -LogName '${LOG}' -ErrorAction SilentlyContinue | ForEach-Object { $_.Id }`)).split('\n').filter(Boolean).map(Number).reverse();

const writeWithoutProtection = async (ps: Typed, path: string): Promise<void> => {
  await ps('Set-MpPreference -DisableRealtimeMonitoring $true');
  await ps(`Set-Content ${path} $eicar`);
};

describe('real-time protection', () => {
  it('WITNESS: an ordinary file is written and read back', async () => {
    const { ps } = await server();
    await ps('Set-Content C:\\Partage\\note.txt bonjour');
    expect(await ps('Get-Content C:\\Partage\\note.txt')).toBe('bonjour');
  });

  it('quarantines the EICAR file as soon as it is written', async () => {
    const { ps } = await server();
    await ps('Set-Content C:\\Partage\\eicar.com $eicar');
    expect(await ps('Test-Path C:\\Partage\\eicar.com')).toBe('False');
    expect(await ps('(Get-MpThreat).ThreatName')).toBe('Virus:DOS/EICAR_Test_File');
    expect(await ps('(Get-MpThreatDetection).ThreatStatusID')).toBe('3');
    expect(await eventIds(ps)).toEqual([1116, 1117]);
  });

  it('follows the EICAR rule: text before or after the string, or beyond 128 characters, is not the test file', async () => {
    const { ps } = await server();
    await ps('Set-Content C:\\Partage\\before.txt "x$eicar"');
    await ps('Set-Content C:\\Partage\\after.txt ($eicar + "x")');
    await ps('Set-Content C:\\Partage\\long.txt ($eicar + (" " * 80))');
    expect(await ps('(Get-ChildItem C:\\Partage).Count')).toBe('3');
    await ps('Set-Content C:\\Partage\\spaces.txt ($eicar + "   ")');
    expect(await ps('(Get-MpThreatDetection).Resources')).toBe('file:_C:\\Partage\\spaces.txt');
  });

  it('refuses to open an infected file that was already there, in PowerShell, in cmd and in a copy', async () => {
    const { ps } = await server();
    for (const name of ['a', 'b', 'c']) await writeWithoutProtection(ps, `C:\\Partage\\${name}.com`);
    expect(await ps('Get-Content C:\\Partage\\a.com')).toBe(EICAR_SIGNATURE);
    await ps('Set-MpPreference -DisableRealtimeMonitoring $false');
    expect(await ps('Get-Content C:\\Partage\\a.com')).toBe(`Get-Content: ${INFECTED} : 'C:\\Partage\\a.com'.`);
    expect(await ps('cmd /c type C:\\Partage\\b.com')).toBe(INFECTED);
    expect(await ps('Copy-Item C:\\Partage\\c.com C:\\Partage\\d.com')).toContain(INFECTED);
    expect(await ps('(Get-ChildItem C:\\Partage | Measure-Object).Count')).toBe('0');
  });

  it('names the account and the program in the 1116 event', async () => {
    const { ps } = await server();
    await ps('Set-Content C:\\Partage\\eicar.com $eicar');
    const text = await ps(`(Get-WinEvent -FilterHashtable @{LogName='${LOG}'; Id=1116}).Message`);
    expect(text).toContain('Microsoft Defender Antivirus has detected malware or other potentially unwanted software.');
    expect(text).toContain('User: SRV\\Administrator');
    expect(text).toContain('Path: file:_C:\\Partage\\eicar.com');
    expect(text).toContain('Detection Source: Real-Time Protection');
  });
});

describe('settings decide', () => {
  it('switching real-time protection off and on writes 5007, 5001 then 5007, 5000', async () => {
    const { ps } = await server();
    await ps('Set-MpPreference -DisableRealtimeMonitoring $true');
    expect(await ps('(Get-MpComputerStatus).RealTimeProtectionEnabled')).toBe('False');
    await ps('Set-MpPreference -DisableRealtimeMonitoring $false');
    expect(await eventIds(ps)).toEqual([5007, 5001, 5007, 5000]);
  });

  it('an excluded folder, extension or program is not watched, and MpCmdRun says so', async () => {
    const { ps } = await server();
    await ps('Add-MpPreference -ExclusionPath C:\\Partage');
    await ps('Set-Content C:\\Partage\\eicar.com $eicar');
    expect(await ps('Test-Path C:\\Partage\\eicar.com')).toBe('True');
    expect(await ps(`${MPCMDRUN} -CheckExclusion -Path C:\\Partage\\eicar.com`))
      .toBe('C:\\Partage\\eicar.com [\\Device\\HarddiskVolume1\\Partage\\eicar.com] is excluded. Exit code is 0.');
    await ps('Remove-MpPreference -ExclusionPath C:\\Partage');
    expect(await ps(`${MPCMDRUN} -CheckExclusion -Path C:\\Partage\\eicar.com`)).toContain('is not excluded. Exit code is 1.');
    await ps('Add-MpPreference -ExclusionExtension .tst');
    await ps('Set-Content C:\\Partage\\x.tst $eicar');
    expect(await ps('Test-Path C:\\Partage\\x.tst')).toBe('True');
    await ps('Add-MpPreference -ExclusionProcess pwsh.exe');
    await ps('Set-Content C:\\Partage\\y.com $eicar');
    expect(await ps('Test-Path C:\\Partage\\y.com')).toBe('True');
  });

  it('is stored in the registry, and a policy there wins', async () => {
    const { ps } = await server();
    await ps('Set-MpPreference -ScanScheduleDay Wednesday');
    expect(await ps("Get-ItemPropertyValue 'HKLM:\\SOFTWARE\\Microsoft\\Windows Defender\\Scan' ScheduleDay")).toBe('4');
    await ps("New-Item 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows Defender\\Scan' -Force");
    await ps("New-ItemProperty 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows Defender\\Scan' ScheduleDay -Value 1 -PropertyType DWord");
    expect(await ps('(Get-MpPreference).ScanScheduleDay')).toBe('1');
  });

  it('the default action for a severe threat is applied', async () => {
    const { ps } = await server();
    await ps('Set-MpPreference -SevereThreatDefaultAction Remove');
    await ps('Set-Content C:\\Partage\\eicar.com $eicar');
    expect(await ps('(Get-MpThreatDetection).ThreatStatusID')).toBe('4');
    expect(await ps(`${MPCMDRUN} -Restore -ListAll`)).toBe('');
  });

  it('a value outside the enumeration is refused', async () => {
    const { ps } = await server();
    expect(await ps('Set-MpPreference -ScanScheduleDay Someday')).toContain('Everyday, Sunday');
  });

  it('a standard user reads the settings but not the exclusions, and changes nothing', async () => {
    const { device, ps } = await server();
    await ps('net user marie Arpege-2026! /add');
    device.setCurrentUser('marie');
    expect(await ps('(Get-MpPreference).ExclusionPath')).toBe('N/A: Must be admin to view exclusions');
    expect(await ps('Set-MpPreference -DisableRealtimeMonitoring $true')).toBe("Set-MpPreference: You don't have enough permissions to perform the requested operation.");
    expect(await ps('(Get-MpComputerStatus).RealTimeProtectionEnabled')).toBe('True');
  });

  it('tamper protection keeps a Windows 11 workstation protected and records 5013', async () => {
    const pc = new WindowsPC('windows-pc', 'PC');
    const ps = console_(pc);
    expect(await ps('(Get-MpComputerStatus).IsTamperProtected')).toBe('True');
    expect(await ps('Set-MpPreference -DisableRealtimeMonitoring $true')).toBe('');
    expect(await ps('(Get-MpComputerStatus).RealTimeProtectionEnabled')).toBe('True');
    expect(await eventIds(ps)).toEqual([5013]);
  });

  it('the service cannot be stopped, disabled or killed by an administrator', async () => {
    const { ps } = await server();
    await ps('Stop-Service WinDefend');
    expect(await ps('Set-Service WinDefend -StartupType Disabled')).toContain('cannot be configured due to the following error: Access is denied.');
    expect(await ps('sc.exe stop WinDefend')).toBe('[SC] ControlService FAILED 5:\n\nAccess is denied.');
    expect(await ps('Stop-Process -Name MsMpEng -Force')).toMatch(/^Stop-Process: Cannot stop process "MsMpEng \(\d+\)" because of the following error: Access is denied\.$/);
    expect(await ps('(Get-Service WinDefend).Status')).toBe('Running');
  });
});

describe('scans', () => {
  it('a custom scan finds what was written while protection was off, only where it looks', async () => {
    const { ps } = await server();
    await writeWithoutProtection(ps, 'C:\\Partage\\eicar.com');
    await ps('New-Item C:\\Autre -ItemType Directory');
    await ps('Start-MpScan -ScanType CustomScan -ScanPath C:\\Autre');
    expect(await ps('Test-Path C:\\Partage\\eicar.com')).toBe('True');
    await ps('Start-MpScan -ScanType CustomScan -ScanPath C:\\Partage');
    expect(await ps('Test-Path C:\\Partage\\eicar.com')).toBe('False');
    expect(await ps('(Get-MpThreatDetection).DetectionSourceTypeID')).toBe('1');
  });

  it('a quick scan does not read a shared folder, a full scan does, and both are dated', async () => {
    const { ps } = await server();
    await writeWithoutProtection(ps, 'C:\\Partage\\eicar.com');
    expect(await ps('(Get-MpComputerStatus).QuickScanAge')).toBe('4294967295');
    await ps('Start-MpScan -ScanType QuickScan');
    expect(await ps('Test-Path C:\\Partage\\eicar.com')).toBe('True');
    expect(await ps('(Get-MpComputerStatus).QuickScanAge')).toBe('0');
    await ps('Start-MpScan -ScanType FullScan');
    expect(await ps('Test-Path C:\\Partage\\eicar.com')).toBe('False');
    expect((await eventIds(ps)).filter((id) => id === 1000 || id === 1001)).toEqual([1000, 1001, 1000, 1001]);
  });

  it('the scheduled scan runs at its hour, with the type that was chosen', async () => {
    const { device, ps } = await server();
    await writeWithoutProtection(ps, 'C:\\Partage\\eicar.com');
    await ps('Set-MpPreference -ScanParameters FullScan -ScanScheduleTime 12:30:00');
    device.advanceTime(DAY_MS);
    expect(await ps('(Get-MpThreatDetection).DetectionSourceTypeID')).toBe('2');
    expect(await ps('(Get-MpComputerStatus).FullScanEndTime.ToString("HH:mm")')).toBe('12:30');
  });
});

describe('quarantine', () => {
  it('lists and restores by threat name, elsewhere or in place, and the listing needs the full path', async () => {
    const { ps } = await server();
    await ps('Set-Content C:\\Partage\\eicar.com $eicar');
    expect(await ps('mpcmdrun -Restore -ListAll')).toContain('is not recognized');
    expect(await ps(`${MPCMDRUN} -Restore -ListAll`)).toMatch(/^The following items are quarantined:\n\nThreatName = Virus:DOS\/EICAR_Test_File\n {6}file:C:\\Partage\\eicar\.com quarantined at .* \(UTC\)$/);
    await ps('Add-MpPreference -ExclusionPath C:\\Partage');
    await ps(`${MPCMDRUN} -Restore -Name virus:dos/eicar_test_file`);
    expect(await ps('Test-Path C:\\Partage\\eicar.com')).toBe('False');
    await ps(`${MPCMDRUN} -Restore -Name Virus:DOS/EICAR_Test_File`);
    expect(await ps('Get-Content C:\\Partage\\eicar.com')).toBe(EICAR_SIGNATURE);
    expect(await ps(`${MPCMDRUN} -Restore -ListAll`)).toBe('');
  });

  it('is emptied after the retention period', async () => {
    const { device, ps } = await server();
    await ps('Set-MpPreference -QuarantinePurgeItemsAfterDelay 5');
    await ps('Set-Content C:\\Partage\\eicar.com $eicar');
    device.advanceTime(4 * DAY_MS);
    expect(await ps(`${MPCMDRUN} -Restore -ListAll`)).toContain('eicar.com');
    device.advanceTime(2 * DAY_MS);
    expect(await ps(`${MPCMDRUN} -Restore -ListAll`)).toBe('');
  });
});

function network() {
  const share = new WindowsServer('SRV');
  const linux = new LinuxPC('linux-pc', 'LNX');
  const other = new WindowsServer('CLIENT');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  [share, linux, other].forEach((device, index) => {
    new Cable(`c${index}`).connect(device.getPorts()[0], sw.getPorts()[index]);
    device.getPorts()[0].configureIP(new IPAddress(`192.168.91.${10 + index}`), new SubnetMask('255.255.255.0'));
  });
  return { share, linux, other };
}

describe('over the network', () => {
  it('a file sent by SMB is quarantined on the server, and an infected one is refused to the client', async () => {
    const { share, linux } = network();
    const ps = console_(share);
    await ps('net user Administrator Sup3rSecret!');
    await ps('New-Item C:\\Donnees -ItemType Directory');
    await ps('New-SmbShare -Name Donnees -Path C:\\Donnees -FullAccess Everyone');
    await linux.executeCommand(`echo '${EICAR_SIGNATURE}' > /tmp/eicar.com`);
    const smb = (command: string) => linux.executeCommand(`smbclient //192.168.91.10/Donnees -U 'Administrator%Sup3rSecret!' -c '${command}'`);
    await smb('put /tmp/eicar.com eicar.com');
    expect(await ps('Test-Path C:\\Donnees\\eicar.com')).toBe('False');
    expect(await ps('(Get-MpThreatDetection).ProcessName')).toBe('System');

    await ps(`$eicar = '${EICAR_SIGNATURE}'`);
    await writeWithoutProtection(ps, 'C:\\Donnees\\old.com');
    await ps('Set-MpPreference -DisableRealtimeMonitoring $false');
    expect(await smb('get old.com /tmp/old.com')).toContain('NT_STATUS_VIRUS_INFECTED');
  });

  it('definitions come from WSUS once the product is selected, synchronised and approved', async () => {
    const { share, other } = network();
    const wsus = console_(share);
    const client = console_(other);
    const version = () => client('(Get-MpComputerStatus).AntivirusSignatureVersion');
    const factory = await version();
    expect(await client('Update-MpSignature')).toBe('Update-MpSignature: Virus and spyware definitions update was completed with errors.');
    await wsus('Install-WindowsFeature UpdateServices');
    await client('Set-WUSettings -WUServer 192.168.91.10');
    const definitions = "Get-WsusUpdate | Where-Object Classification -eq 'Definition Updates'";
    const synchronise = '(Get-WsusServer).GetSubscription().StartSynchronization()';
    await wsus(synchronise);
    expect(await wsus(`(${definitions} | Measure-Object).Count`)).toBe('0');
    await wsus("Get-WsusProduct | Where-Object { $_.Product.Title -eq 'Microsoft Defender Antivirus' } | Set-WsusProduct");
    await wsus(synchronise);
    await client('Update-MpSignature -UpdateSource InternalDefinitionUpdateServer');
    expect(await version()).toBe(factory);
    await wsus(`${definitions} | Approve-WsusUpdate -Action Install -TargetGroupName 'All Computers'`);
    expect(await client('Update-MpSignature -UpdateSource InternalDefinitionUpdateServer')).toBe('');
    expect(await version()).not.toBe(factory);
    expect(await client('(Get-MpComputerStatus).AntivirusSignatureAge')).toBe('0');
    expect(await wsus(`(${definitions}).'Installed/Not Applicable Percentage'`)).toBe('100');
    expect(await eventIds(client)).toEqual([2001, 2000]);
  });
});

describe('a saved lab', () => {
  it('keeps the settings, the quarantine and an infected file Defender has not seen', async () => {
    const { device, ps } = await server();
    await ps('Set-Content C:\\Partage\\one.com $eicar');
    await ps('Add-MpPreference -ExclusionPath C:\\Partage');
    await ps('Set-Content C:\\Partage\\two.com $eicar');
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[device.getId(), device]]), [])));
    const { deviceInstances } = await importTopology(saved);
    const reopened = console_([...deviceInstances.values()][0] as WindowsPC);
    expect(await reopened('(Get-MpPreference).ExclusionPath')).toBe('C:\\Partage');
    expect(await reopened('Get-Content C:\\Partage\\two.com')).toBe(EICAR_SIGNATURE);
    expect(await reopened(`${MPCMDRUN} -Restore -ListAll`)).toContain('one.com');
  });
});

describe('Select-Object', () => {
  it('expands a wildcard in -Property and drops -ExcludeProperty', async () => {
    const { ps } = await server();
    const chosen = await ps('Get-Service Dnscache | Select-Object D*Name, Status -ExcludeProperty Status | Format-List');
    expect(chosen.trim()).toBe('DisplayName : DNS Client');
  });

  it('WITNESS: a plain property list is kept as typed', async () => {
    const { ps } = await server();
    expect((await ps('Get-Service Dnscache | Select-Object Name | Format-List')).trim()).toBe('Name : Dnscache');
  });
});

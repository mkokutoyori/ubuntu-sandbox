/**
 * Probe: a fresh server has installed features to list, and a registry value keeps the kind and the shape it was given.
 *
 * References (rule 8): Microsoft Learn, "Roles, Role Services, and Features included in Windows Server - Server Core", column "Installed by
 * default?" (windowsserverdocs, administration/server-core/server-core-roles-and-services.md). Two of its rows are not followed: FS-SMB1, which
 * Microsoft's SMBv1 page says is no longer installed by default, and PowerShellRoot/PowerShell, because PowerShell 7 is the only edition here.
 * "Set-ItemProperty" (PowerShell 7.6): `-Type` is a dynamic parameter of the registry provider only. RegistryKey.SetValue infers MultiString from a
 * string array.
 *
 * Measured before the change: `Get-WindowsFeature | Where-Object InstallState -eq Installed` printed nothing on a fresh server, because no feature
 * was installed by default (the filter itself was right); `Set-ItemProperty -Value a,b -Type MultiString` stored the single string `a b`,
 * Get-ItemPropertyValue gave a MultiString back as `a\0b`, and `-Type` on a file was accepted without a word.
 *
 * Discrimination: against the base, 6 of 8 cases fall. The WITNESS cases pass either way: a role installed by hand is listed, and a DWord is a DWord.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology } from '@/store/topologySerializer';

type Shell = (line: string) => Promise<string>;

const KEY = 'HKLM:\\SOFTWARE\\Microsoft';
const INSTALLED = 'Get-WindowsFeature | Where-Object InstallState -eq Installed | Select-Object -ExpandProperty Name';

let server: WindowsServer;
let ps: Shell;

const shellOf = (device: WindowsServer): Shell => {
  const sub = PowerShellSubShell.create(device).subShell;
  return async (line) => (await sub.processLine(line)).output.join('\n');
};

beforeEach(() => {
  EquipmentRegistry.getInstance().clear();
  server = new WindowsServer('SRV');
  server.setCurrentUser('Administrator');
  ps = shellOf(server);
});

describe('the features of a fresh server', () => {
  it('lists the ones installed by default and none of the roles', async () => {
    const names = (await ps(INSTALLED)).split('\n');
    expect(names).toEqual(expect.arrayContaining(['FileAndStorage-Services', 'Storage-Services', 'NET-Framework-45-Core', 'Windows-Defender', 'WoW64-Support']));
    for (const role of ['AD-Domain-Services', 'Web-Server', 'BitLocker', 'FS-SMB1']) expect(names).not.toContain(role);
  });

  it('WITNESS: a role installed by hand joins the list', async () => {
    await ps('Install-WindowsFeature Web-Server | Out-Null');
    expect((await ps(INSTALLED)).split('\n')).toContain('Web-Server');
  });

  it('removing Windows-Defender removes its service, installing it brings the service back', async () => {
    expect(await ps('(Get-Service WinDefend).Status')).toBe('Running');
    await ps('Uninstall-WindowsFeature Windows-Defender | Out-Null');
    expect(await ps('Get-Service WinDefend')).toContain('Cannot find any service');
    await ps('Install-WindowsFeature Windows-Defender | Out-Null');
    expect(await ps('(Get-Service WinDefend).Status')).toBe('Running');
  });

  it('a default feature that was removed stays removed after the lab is saved and opened', async () => {
    await ps('Uninstall-WindowsFeature WoW64-Support | Out-Null');
    const saved = exportTopology('lab', new Map([[server.getId(), server]]), []);
    const back = [...(await importTopology(JSON.parse(JSON.stringify(saved)))).deviceInstances.values()][0] as WindowsServer;
    back.setCurrentUser('Administrator');
    const names = (await shellOf(back)(INSTALLED)).split('\n');
    expect(names).toContain('Windows-Defender');
    expect(names).not.toContain('WoW64-Support');
  });
});

describe('Set-ItemProperty -Type', () => {
  it('WITNESS: DWord stores a DWord', async () => {
    await ps(`Set-ItemProperty ${KEY} -Name Count -Value 5 -Type DWord`);
    expect(await ps(`(Get-Item ${KEY}).GetValueKind('Count')`)).toBe('DWord');
  });

  it('MultiString keeps each string, and the array comes back', async () => {
    await ps(`Set-ItemProperty ${KEY} -Name Names -Value 'one two','three' -Type MultiString`);
    expect(await ps(`(Get-ItemPropertyValue ${KEY} -Name Names).Count`)).toBe('2');
    expect(await ps(`(Get-ItemPropertyValue ${KEY} -Name Names)[0]`)).toBe('one two');
    expect(await server.executeCmdCommand('reg query HKLM\\SOFTWARE\\Microsoft /v Names')).toContain('REG_MULTI_SZ    one two\\0three');
  });

  it('infers MultiString from an array, and Binary takes bytes', async () => {
    await ps(`New-ItemProperty ${KEY} -Name Guessed -Value 'a','b' | Out-Null`);
    expect(await ps(`(Get-Item ${KEY}).GetValueKind('Guessed')`)).toBe('MultiString');
    await ps(`Set-ItemProperty ${KEY} -Name Raw -Value 1,255 -Type Binary`);
    expect(await ps(`(Get-ItemPropertyValue ${KEY} -Name Raw)[1]`)).toBe('255');
    expect((await server.executeCmdCommand('reg query HKLM\\SOFTWARE\\Microsoft /v Raw')).toLowerCase()).toContain('reg_binary    01ff');
  });

  it('is a parameter of the registry only', async () => {
    await ps('Set-Content C:\\note.txt a');
    expect(await ps('Set-ItemProperty C:\\note.txt -Name IsReadOnly -Value $true -Type DWord')).toContain("A parameter cannot be found that matches parameter name 'Type'.");
  });
});

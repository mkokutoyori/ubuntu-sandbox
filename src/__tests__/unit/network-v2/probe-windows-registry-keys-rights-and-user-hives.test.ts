/**
 * Probe — the PowerShell registry provider: key objects, value kinds, rights on a key, one HKCU per account.
 *
 * Measured before the change: Get-ChildItem and Get-Item on a key returned a home-made listing string, New-Item said nothing,
 * Set-ItemProperty ignored -Type and changed the kind of an existing value, Get-Acl and Set-Acl did not know the registry,
 * and every account shared one HKCU.
 *
 * Authority: PowerShell v7.6.0, src/System.Management.Automation/namespaces/RegistryProvider.cs (SetPropertyOnRegistry keeps
 * the kind of an existing value) and FormatAndOutput/DefaultFormatters/Registry_format_ps1xml.cs (Hive group, Name and Property).
 *
 * Discrimination: all 6 cases fail before the change.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

const KEY = 'HKLM:\\SOFTWARE\\Arpege';

function shellOf(server: WindowsServer, account: string) {
  server.setCurrentUser(account);
  const shell = PowerShellSubShell.create(server as never).subShell;
  return async (line: string): Promise<string> => {
    server.setCurrentUser(account);
    return (await shell.processLine(line)).output.join('\n');
  };
}

async function lab() {
  const server = new WindowsServer('SRV');
  const admin = shellOf(server, 'Administrator');
  await admin('net user julien Velos-2024 /add');
  await admin(`New-Item ${KEY} | Out-Null`);
  await admin(`Set-ItemProperty ${KEY} -Name Heure -Value 2 -Type DWord`);
  return { server, admin, julien: shellOf(server, 'julien') };
}

describe('registry keys seen from PowerShell', () => {
  beforeEach(() => restoreProductionDefaults());

  it('lists keys grouped by hive, with their values', async () => {
    const { admin } = await lab();
    const listed = await admin(`Get-Item ${KEY}`);
    expect(listed).toContain('    Hive: HKEY_LOCAL_MACHINE\\SOFTWARE');
    expect(listed).toMatch(/^Arpege {25}Heure : 2$/m);
    expect(await admin(`(Get-Item ${KEY}).GetValueKind("Heure")`)).toContain('DWord');
  });

  it('keeps the kind of a value, falls back to text when it cannot, and refuses a typed one that does not convert', async () => {
    const { admin } = await lab();
    await admin(`Set-ItemProperty ${KEY} -Name Heure -Value "3"`);
    expect(await admin(`reg query HKLM\\SOFTWARE\\Arpege /v Heure`)).toMatch(/REG_DWORD\s+0x3/);
    expect(await admin(`Set-ItemProperty ${KEY} -Name Heure -Value trois -Type DWord`)).toContain('Cannot convert value "trois" to type "System.UInt32".');
    await admin(`Set-ItemProperty ${KEY} -Name Heure -Value trois`);
    expect(await admin(`reg query HKLM\\SOFTWARE\\Arpege /v Heure`)).toMatch(/REG_SZ\s+trois/);
  });

  it('refuses the machine hive to a user until the key is opened to him', async () => {
    const { admin, julien } = await lab();
    expect(await julien(`Set-ItemProperty ${KEY} -Name Heure -Value 5`)).toContain('Requested registry access is not allowed.');
    expect(await julien('reg add HKLM\\SOFTWARE\\Arpege /v Heure /t REG_DWORD /d 5 /f')).toContain('Access is denied.');
    await admin(`$acl = Get-Acl ${KEY}`);
    await admin('$acl.AddAccessRule((New-Object System.Security.AccessControl.RegistryAccessRule("BUILTIN\\Users","SetValue","Allow")))');
    await admin(`Set-Acl ${KEY} $acl`);
    expect(await julien(`Set-ItemProperty ${KEY} -Name Heure -Value 5`)).not.toContain('not allowed');
    expect(await admin(`(Get-ItemProperty ${KEY}).Heure`)).toContain('5');
    expect(await julien(`New-Item ${KEY}\\Sous`)).toContain('Requested registry access is not allowed.');
  });

  it('shows the inherited rights of a key', async () => {
    const { admin } = await lab();
    const rights = await admin(`(Get-Acl ${KEY}).Access | Format-Table IdentityReference,RegistryRights,IsInherited`);
    expect(rights).toMatch(/^BUILTIN\\Administrators\s+FullControl\s+True/m);
    expect(rights).toMatch(/^BUILTIN\\Users\s+ReadKey\s+True/m);
  });

  it('gives each account its own HKCU', async () => {
    const { admin, julien } = await lab();
    await julien('Set-ItemProperty HKCU:\\SOFTWARE -Name Essai -Value julien');
    expect(await julien('(Get-ItemProperty HKCU:\\SOFTWARE).Essai')).toContain('julien');
    expect(await admin('(Get-ItemProperty HKCU:\\SOFTWARE).Essai')).not.toContain('julien');
  });

  it('keeps the rights and the user hives through a saved topology', async () => {
    const { server, admin, julien } = await lab();
    await julien('Set-ItemProperty HKCU:\\SOFTWARE -Name Essai -Value julien');
    await admin(`$acl = Get-Acl ${KEY}`);
    await admin('$acl.AddAccessRule((New-Object System.Security.AccessControl.RegistryAccessRule("BUILTIN\\Users","FullControl","Allow")))');
    await admin(`Set-Acl ${KEY} $acl`);
    server.setCurrentUser('Administrator');
    const saved = JSON.parse(JSON.stringify(exportTopology('p', new Map([[server.getId(), server]]), [])));
    const restored = [...(await importTopology(saved)).deviceInstances.values()].find((device) => device.getHostname() === 'SRV') as WindowsServer;
    const again = shellOf(restored, 'julien');
    expect(await again('(Get-ItemProperty HKCU:\\SOFTWARE).Essai')).toContain('julien');
    expect(await again(`Set-ItemProperty ${KEY} -Name Heure -Value 9`)).not.toContain('not allowed');
  });
});

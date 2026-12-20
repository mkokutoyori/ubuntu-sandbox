/**
 * The hardening of chapters 7 to 9 of the Windows Server book did not survive a save. Measured by replaying the book
 * through `ch09-journal` on its departure lab, exporting, reopening like the Import button and typing the same
 * read-backs on both sides: `icacls C:\Compta` came back with the inherited Users / Authenticated Users entries
 * instead of its protected list, `Get-SmbShare -Name Compta` lost `EncryptData`, `Get-SmbServerConfiguration`
 * lost `RequireSecuritySignature`, and `secedit /export /areas USER_RIGHTS` lost `SeDenyNetworkLogonRight`. An
 * empty directory the operator created was not written either: only files were.
 *
 * Found along the way: the import writes back a file the factory machine already has (an SSH host key) by
 * overwriting it, and an overwrite built a fresh entry, so the key that `sshd` restricts to SYSTEM and
 * Administrators came back readable by Users. The same overwrite through `Set-Content` dropped an explicit ACE.
 * CreateFileW (learn.microsoft.com, fileapi) truncates an existing file under CREATE_ALWAYS and "ignores the
 * lpSecurityDescriptor member when opening an existing file": the file keeps its descriptor.
 *
 * Discriminated with `git stash` of src/store and src/network: 7 of 9 cases fall. The two that pass either way are
 * witnesses: a file's content comes back (the file delta already existed), and a machine nobody hardened writes no
 * security section at all.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology } from '@/store/topologySerializer';

beforeEach(() => { EquipmentRegistry.getInstance().clear(); });

const shellOf = (device: WindowsServer) => {
  const sub = PowerShellSubShell.create(device).subShell;
  return async (line: string): Promise<string> => (await sub.processLine(line)).output.join('\n');
};

function buildServer() {
  const server = new WindowsServer('SRV1');
  server.setCurrentUser('Administrator');
  return { server, ps: shellOf(server) };
}

async function reopen(server: WindowsServer) {
  const json = exportTopology('lab', new Map([[server.getId(), server]]), []);
  const back = await importTopology(JSON.parse(JSON.stringify(json)));
  const reopened = [...back.deviceInstances.values()].find((d) => d.getName() === 'SRV1') as WindowsServer;
  reopened.setCurrentUser('Administrator');
  return { entry: json.devices[0], ps: shellOf(reopened) };
}

describe('what a hardening chapter writes comes back after a save', () => {
  it('a protected ACL on a directory comes back protected, without the inherited entries', async () => {
    const { server, ps } = buildServer();
    await ps('New-Item -ItemType Directory C:\\Compta');
    await ps('New-LocalGroup -Name Comptables');
    await ps('icacls C:\\Compta /inheritance:r /grant "Administrators:(OI)(CI)F" "Comptables:(OI)(CI)M"');
    const before = await ps('icacls C:\\Compta');
    expect(before).toContain('Comptables');
    expect(before).not.toContain('BUILTIN\\Users');
    const after = await (await reopen(server)).ps('icacls C:\\Compta');
    expect(after).toBe(before);
  });

  it('an empty directory the operator created is still there', async () => {
    const { server, ps } = buildServer();
    await ps('New-Item -ItemType Directory C:\\Archives');
    const after = await (await reopen(server)).ps('Test-Path C:\\Archives');
    expect(after.trim()).toBe('True');
  });

  it('a share keeps EncryptData', async () => {
    const { server, ps } = buildServer();
    await ps('New-Item -ItemType Directory C:\\Compta');
    await ps('New-SmbShare -Name Compta -Path C:\\Compta -FullAccess Administrators');
    await ps('Set-SmbShare -Name Compta -EncryptData $true -Force');
    const after = await (await reopen(server)).ps('Get-SmbShare -Name Compta | Select-Object -ExpandProperty EncryptData');
    expect(after.trim()).toBe('True');
  });

  it('the SMB server keeps RequireSecuritySignature', async () => {
    const { server, ps } = buildServer();
    await ps('Set-SmbServerConfiguration -RequireSecuritySignature $true -Force');
    const after = await (await reopen(server)).ps('Get-SmbServerConfiguration | Select-Object -ExpandProperty RequireSecuritySignature');
    expect(after.trim()).toBe('True');
  });

  it('a user right assigned with secedit is still assigned', async () => {
    const { server, ps } = buildServer();
    const export_ = 'secedit /export /cfg C:\\Windows\\Temp\\rights.inf /areas USER_RIGHTS; Get-Content C:\\Windows\\Temp\\rights.inf';
    await ps('Set-Content C:\\Windows\\Temp\\deny.inf "[Unicode]`r`nUnicode=yes`r`n[Privilege Rights]`r`nSeDenyNetworkLogonRight = *S-1-5-32-546`r`n[Version]`r`nsignature=\\"`$CHICAGO`$\\"`r`nRevision=1"');
    await ps('secedit /configure /db C:\\Windows\\Temp\\deny.sdb /cfg C:\\Windows\\Temp\\deny.inf /areas USER_RIGHTS');
    const before = await ps(export_);
    expect(before).toContain('SeDenyNetworkLogonRight');
    const after = await (await reopen(server)).ps(export_);
    expect(after).toContain('SeDenyNetworkLogonRight');
    expect(after).toBe(before);
  });

  it('the SSH host key of a renamed server, written back by the import, stays restricted to SYSTEM and Administrators', async () => {
    const server = new WindowsServer('WIN-SRV');
    server.setName('SRV1');
    server.setHostname('SRV1');
    server.setCurrentUser('Administrator');
    const ps = shellOf(server);
    const before = await ps('icacls C:\\ProgramData\\ssh\\ssh_host_ed25519_key');
    expect(before).not.toContain('BUILTIN\\Users');
    const reopened = await reopen(server);
    expect((reopened.entry.files ?? []).map((file) => file.path)).toContain('C:\\ProgramData\\ssh\\ssh_host_ed25519_key');
    expect(await reopened.ps('icacls C:\\ProgramData\\ssh\\ssh_host_ed25519_key')).toBe(before);
  });

  it('witness: a file written by the operator comes back with its content', async () => {
    const { server, ps } = buildServer();
    await ps('Set-Content C:\\note.txt "bonjour"');
    expect((await (await reopen(server)).ps('Get-Content C:\\note.txt')).trim()).toBe('bonjour');
  });

  it('witness: a machine nobody hardened writes no file security and no security policy', async () => {
    const { server } = buildServer();
    const { entry } = await reopen(server);
    expect(entry.windowsFileSecurity).toBeUndefined();
    expect(entry.windowsSecurity).toBeUndefined();
  });
});

describe('overwriting a file keeps its security descriptor', () => {
  it('Set-Content on a file with an explicit ACE keeps the ACE', async () => {
    const { ps } = buildServer();
    await ps('New-LocalGroup -Name Comptables');
    await ps('Set-Content C:\\clients.csv "a"');
    await ps('icacls C:\\clients.csv /grant "Comptables:(R)"');
    await ps('Set-Content C:\\clients.csv "b"');
    expect(await ps('icacls C:\\clients.csv')).toContain('Comptables:(R)');
  });
});

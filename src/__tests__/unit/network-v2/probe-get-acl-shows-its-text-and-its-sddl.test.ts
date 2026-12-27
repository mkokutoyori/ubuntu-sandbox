/*
 * Get-Acl answers a DirectorySecurity, FileSecurity or RegistrySecurity whose
 * AccessToString, AuditToString and Sddl are computed from the rules it holds
 * (Security.types.ps1xml and AclCommands.cs of PowerShell v7.6.0); its table
 * is Path/Owner/Access grouped by folder (FileSystem_format_ps1xml.cs) and its
 * list is Path/Owner/Group/Access/Audit/Sddl (DotNetTypes_format_ps1xml.cs).
 *
 * DISCRIMINATION: run on the code of f7d7118d9, 5 of 6 cases fall: the object
 * had no type, no Sddl, no AccessToString and Path was the bare folder. The
 * one that passes on both sides is the witness, "Set-Acl still applies what
 * the object holds".
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetCounters } from '@/network/core/types';

beforeEach(() => { resetCounters(); });

async function session(): Promise<(line: string) => Promise<string>> {
  const server = new WindowsServer('SRV');
  server.setCurrentUser('Administrator');
  const { subShell } = PowerShellSubShell.create(server);
  const type = async (line: string) => (await subShell.processLine(line)).output.join('\n');
  await type('New-Item -ItemType Directory C:\\Compta | Out-Null');
  await type('icacls C:\\Compta /inheritance:r /grant "Administrators:(OI)(CI)F" "Users:(OI)(CI)RX"');
  await type('Set-Content C:\\Compta\\a.txt un');
  return type;
}

describe('Get-Acl', () => {
  it('names its type and its path', async () => {
    const type = await session();
    expect((await type('(Get-Acl C:\\Compta).GetType().Name')).trim()).toBe('DirectorySecurity');
    expect((await type('(Get-Acl C:\\Compta\\a.txt).GetType().Name')).trim()).toBe('FileSecurity');
    expect((await type('(Get-Acl HKLM:\\SOFTWARE).GetType().Name')).trim()).toBe('RegistrySecurity');
    expect((await type('(Get-Acl C:\\Compta).Path')).trim()).toBe('Microsoft.PowerShell.Core\\FileSystem::C:\\Compta');
  });

  it('writes the descriptor in SDDL', async () => {
    const type = await session();
    expect((await type('(Get-Acl C:\\Compta).Sddl')).trim()).toMatch(/^O:\S+G:BAD:PAI\(A;OICI;FA;;;BA\)\(A;OICI;0x1200a9;;;BU\)$/);
    expect((await type('(Get-Acl C:\\Compta\\a.txt).Sddl')).trim()).toMatch(/D:AI\(A;ID;FA;;;BA\)\(A;ID;0x1200a9;;;BU\)$/);
    expect((await type('(Get-Acl HKLM:\\SOFTWARE).Sddl')).trim()).toMatch(/^O:\S+G:\S+D:.*;KA;;;BA\)/);
  });

  it('follows the rules added to the object before Set-Acl', async () => {
    const type = await session();
    await type('$acl = Get-Acl C:\\Compta');
    await type('$acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule("Everyone","Read","Allow")))');
    expect(await type('$acl.Sddl')).toContain('(A;;FR;;;WD)');
    expect(await type('$acl.AccessToString')).toMatch(/Everyone Allow {2}Read/);
    expect(await type('(Get-Acl C:\\Compta).Sddl')).not.toContain('WD');
  });

  it('Set-Acl still applies what the object holds', async () => {
    const type = await session();
    await type('$acl = Get-Acl C:\\Compta');
    await type('$acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule("Everyone","Read","Allow")))');
    await type('Set-Acl C:\\Compta $acl');
    expect(await type('icacls C:\\Compta')).toMatch(/Everyone:\(R\)/);
  });

  it('prints the table grouped by folder', async () => {
    const lines = (await (await session())('Get-Acl C:\\Compta\\a.txt')).split('\n');
    const at = lines.findIndex((line) => line.includes('Directory: C:\\Compta'));
    expect(lines[at]).toBe('    Directory: C:\\Compta');
    expect(lines[at + 2]).toMatch(/^Path +Owner +Access$/);
    expect(lines[at + 4]).toMatch(/^a\.txt \S.* BUILTIN\\Administrators Allow {2}FullControl…$/);
  });

  it('prints the list with one rule a line', async () => {
    const text = await (await session())('Get-Acl C:\\Compta | Format-List');
    expect(text).toMatch(/^Path {3}: Microsoft\.PowerShell\.Core\\FileSystem::C:\\Compta$/m);
    expect(text).toMatch(/^Access : BUILTIN\\Administrators Allow {2}FullControl\n {9}BUILTIN\\Users Allow {2}ReadAndExecute, Synchronize$/m);
    expect(text).toMatch(/^Audit {2}: *$/m);
    expect(text).toMatch(/^Sddl {3}: O:/m);
  });
});

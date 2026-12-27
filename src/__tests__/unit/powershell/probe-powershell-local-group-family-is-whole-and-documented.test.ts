/**
 * The local group cmdlets are a whole family, and Get-Help describes it.
 *
 * Measured before the change, on a Windows server:
 *   Get-Command -Noun LocalGroup*      seven names, Set-LocalGroup missing
 *   Set-LocalGroup -Name G -Description d   the term is not recognized
 *   Get-Help Get-LocalGroupMember      no SYNOPSIS, a syntax with no parameter
 *   Get-LocalGroupMember G -Member x   the -Member filter had no effect
 *
 * Authority: Microsoft.PowerShell.LocalAccounts reference
 * (MicrosoftDocs/PowerShell-Docs, reference/5.1), and event 4735
 * "A security-enabled local group was changed."
 *
 * Discrimination (production files put back to the parent commit): 6 of the 7 cases fall, the witness passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

async function run(shell: PowerShellSubShell, line: string): Promise<string> {
  return (await shell.processLine(line)).output.join('\n');
}

describe('local group cmdlets', () => {
  let shell: PowerShellSubShell;

  beforeEach(async () => {
    EquipmentRegistry.resetInstance();
    shell = PowerShellSubShell.create(new WindowsServer('SRV')).subShell;
    await run(shell, 'New-LocalGroup -Name Compta -Description "Avant"');
    await run(shell, 'Add-LocalGroupMember -Group Compta -Member Guest, Administrator');
  });

  it('lists Set-LocalGroup with the rest of the family', async () => {
    expect(await run(shell, '(Get-Command -Noun LocalGroup*).Name')).toContain('Set-LocalGroup');
  });

  it('changes the description and nothing else', async () => {
    await run(shell, 'Set-LocalGroup -Name Compta -Description "Apres"');
    expect(await run(shell, '(Get-LocalGroup Compta).Description')).toBe('Apres');
    expect(await run(shell, '(Get-LocalGroupMember Compta).Count')).toBe('2');
  });

  it('audits the change as event 4735', async () => {
    await run(shell, 'auditpol /set /subcategory:"Security Group Management" /success:enable');
    await run(shell, 'Set-LocalGroup Compta -Description "Apres"');
    expect(await run(shell, '(Get-WinEvent -FilterHashtable @{LogName="Security"; Id=4735} -MaxEvents 1).Message'))
      .toMatch(/A security-enabled local group was changed\.[\s\S]*Group Name:\s+Compta/);
  });

  it('keeps only the members the filter names', async () => {
    expect(await run(shell, '(Get-LocalGroupMember Compta -Member Gue*).Name')).toBe('SRV\\Guest');
  });

  it('describes a cmdlet of the family with its real syntax', async () => {
    const help = await run(shell, 'Get-Help Get-LocalGroupMember');
    expect(help).toContain('Gets members from a local group.');
    expect(help).toContain('Get-LocalGroupMember [-Group] <LocalGroup> [[-Member] <String>] [<CommonParameters>]');
  });

  it('refuses a group that does not exist', async () => {
    expect(await run(shell, 'Set-LocalGroup -Name Fantome -Description x')).toMatch(/Fantome.*was not found/);
  });

  it('witness: the group and its members exist', async () => {
    expect(await run(shell, '(Get-LocalGroup Compta).Description')).toBe('Avant');
    expect(await run(shell, '(Get-LocalGroupMember Compta).Name')).toContain('SRV\\Guest');
  });
});

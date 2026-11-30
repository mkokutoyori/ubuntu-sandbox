/**
 * Probe — Get/Set-SmbServerConfiguration (MicrosoftDocs/windows-powershell-docs,
 * docset winserver2022-ps, module SmbShare, pages dated 02/22/2024: the example
 * output gives every property and its default, the Set page every parameter and
 * its type). The settings are stored per machine and rendered; none of them is
 * acted on by the SMB wire yet (signing, encryption, SMB1 toggles) - TODO.md
 * records it, named exception of rule 6. Discriminated with
 * `git stash push -q -- src/network src/powershell`: 4 of 4 cases fall on the
 * base (the cmdlets did not exist).
 */
import { describe, it, expect } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

function shellOf(server: WindowsServer) {
  const shell = PowerShellSubShell.create(server).subShell;
  return async (line: string) => (await shell.processLine(line)).output.join('\n');
}

describe('SMB server configuration', () => {
  it('returns the documented defaults', async () => {
    const server = new WindowsServer('SRV1');
    server.setCurrentUser('Administrator');
    const ps = shellOf(server);
    expect(await ps('(Get-SmbServerConfiguration).RequireSecuritySignature')).toBe('False');
    expect(await ps('(Get-SmbServerConfiguration).EnableSMB2Protocol')).toBe('True');
    expect(await ps('(Get-SmbServerConfiguration).MaxSessionPerConnection')).toBe('16384');
    expect(await ps('(Get-SmbServerConfiguration).EncryptionCiphers')).toBe('AES_128_GCM, AES_128_CCM, AES_256_GCM, AES_256_CCM');
  });

  it('Set persists a boolean and a number', async () => {
    const server = new WindowsServer('SRV1');
    server.setCurrentUser('Administrator');
    const ps = shellOf(server);
    await ps('Set-SmbServerConfiguration -RequireSecuritySignature $true -AutoDisconnectTimeout 30 -Force');
    expect(await ps('(Get-SmbServerConfiguration).RequireSecuritySignature')).toBe('True');
    expect(await ps('(Get-SmbServerConfiguration).AutoDisconnectTimeout')).toBe('30');
  });

  it('each machine keeps its own configuration', async () => {
    const first = new WindowsServer('SRV1');
    const second = new WindowsServer('SRV2');
    first.setCurrentUser('Administrator');
    second.setCurrentUser('Administrator');
    await shellOf(first)('Set-SmbServerConfiguration -EnableSMB1Protocol $true -Force');
    expect(await shellOf(second)('(Get-SmbServerConfiguration).EnableSMB1Protocol')).toBe('False');
  });

  it('refuses an unknown parameter', async () => {
    const server = new WindowsServer('SRV1');
    server.setCurrentUser('Administrator');
    expect(await shellOf(server)('Set-SmbServerConfiguration -Zorglub $true -Force')).toMatch(/matches parameter name 'zorglub'/i);
  });
});

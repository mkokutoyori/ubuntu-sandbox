/**
 * Probe: NTFS inheritance starts at the volume root, and icacls / Get-Acl show and change the same ACL the access check reads.
 *
 * Measured on the simulator before the fix: `C:\` carried no ACL at all, so a folder created under it had none either and every SMB or
 * local access to it was open; `icacls` then printed a made-up three-line "default" ACL that nothing enforced, on its own line under the
 * path, without `(I)`; `Get-Acl` returned `Access : {}`; `/inheritance:d` dropped the inherited entries instead of copying them;
 * `/grant:r` added instead of replacing; an unknown account was accepted; and two evaluators answered the access question
 * (`WindowsFileSystem.checkAccess` for SMB, `WindowsFsAccess.permits` for a local session) with different inheritance rules.
 *
 * Sources: `official_docs/` windows-commands `icacls` (inheritance rights `(I)(OI)(CI)(IO)(NP)`, canonical order explicit deny, explicit
 * allow, inherited deny, inherited allow, `/grant:r` replaces, `/inheritance:d` copies and `r` removes, `/remove:g|d`), the default root
 * DACL of a Windows Server 2022 volume and the split CreatePrivateObjectSecurity makes of an inherit-only generic ACE (the
 * `(I)(M)` + `(I)(OI)(CI)(IO)(M)` pair, rendered `-536805376` by .NET), Win32 error 1332 for an unmapped account.
 *
 * Discriminated with `git stash push -- src/network src/powershell`: 9 of 11 cases fail before the fix. Passing either way: the
 * witness that an administrator reads the folder over SMB (the lab is sound) and the `/inheritance:r` witness that a protected
 * folder granting one group refuses another.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

async function lab() {
  const server = new WindowsServer('SRV1');
  const client = new LinuxPC('linux-pc', 'CLIENT');
  new Cable('c1').connect(server.getPorts()[0], client.getPorts()[0]);
  const mask = new SubnetMask('255.255.255.0');
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.10'), mask);
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.30'), mask);
  server.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(server).subShell;
  const ps = async (line: string) => (await shell.processLine(line)).output.join('\n');
  await ps('net user Administrator Le-coffre-est-ferme-2024');
  await ps('New-LocalUser -Name marie -Password (ConvertTo-SecureString "Trois-cafes-sans-sucre!" -AsPlainText -Force)');
  await ps('New-LocalUser -Name julien -Password (ConvertTo-SecureString "Des-velos-pour-tous-2024" -AsPlainText -Force)');
  await ps('New-LocalGroup -Name Comptables');
  await ps('Add-LocalGroupMember -Group Comptables -Member marie');
  await ps('New-Item -ItemType Directory -Path C:\\Compta');
  await ps('Set-Content C:\\Compta\\clients.csv "id;client"');
  await ps('New-SmbShare -Name Compta -Path C:\\Compta -FullAccess Everyone');
  const get = (account: string) => client.executeCommand(`smbclient //10.0.0.10/Compta -U '${account}' -c 'get clients.csv /tmp/c.csv'`);
  return { ps, get };
}

const PROTECT = 'icacls C:\\Compta /inheritance:r /grant "Administrators:(OI)(CI)F" "SYSTEM:(OI)(CI)F" "Comptables:(OI)(CI)M"';

describe('NTFS inheritance from the volume root', () => {
  it('icacls C:\\ prints the root DACL in icacls layout', async () => {
    const { ps } = await lab();
    expect(await ps('icacls C:\\')).toBe([
      'C:\\ BUILTIN\\Administrators:(OI)(CI)(F)',
      '    NT AUTHORITY\\SYSTEM:(OI)(CI)(F)',
      '    BUILTIN\\Users:(OI)(CI)(RX)',
      '    NT AUTHORITY\\Authenticated Users:(OI)(CI)(IO)(M)',
      '    NT AUTHORITY\\Authenticated Users:(AD)',
      '',
      'Successfully processed 1 files; Failed processing 0 files',
    ].join('\n'));
  });

  it('a new folder inherits it, with the inherit-only generic entry split in two', async () => {
    const { ps } = await lab();
    const lines = (await ps('icacls C:\\Compta')).split('\n');
    expect(lines.slice(0, 5)).toEqual([
      'C:\\Compta BUILTIN\\Administrators:(I)(OI)(CI)(F)',
      '          NT AUTHORITY\\SYSTEM:(I)(OI)(CI)(F)',
      '          BUILTIN\\Users:(I)(OI)(CI)(RX)',
      '          NT AUTHORITY\\Authenticated Users:(I)(M)',
      '          NT AUTHORITY\\Authenticated Users:(I)(OI)(CI)(IO)(M)',
    ]);
  });

  it('Get-Acl lists the inherited rules, the generic one rendered as .NET renders it', async () => {
    const { ps } = await lab();
    const out = await ps('(Get-Acl C:\\Compta).Access | Format-Table IdentityReference,FileSystemRights,IsInherited');
    expect(out).toMatch(/^BUILTIN\\Users\s+ReadAndExecute, Synchronize\s+True\s*$/m);
    expect(out).toMatch(/^NT AUTHORITY\\Authenticated Users\s+-536805376\s+True\s*$/m);
  });

  it('WITNESS: an administrator reads the folder over SMB', async () => {
    const { get } = await lab();
    expect(await get('Administrator%Le-coffre-est-ferme-2024')).not.toMatch(/NT_STATUS/);
  });

  it('WITNESS: a protected folder granting one group refuses an account outside it', async () => {
    const { ps, get } = await lab();
    await ps(PROTECT);
    expect(await get('julien%Des-velos-pour-tous-2024')).toContain('NT_STATUS_ACCESS_DENIED');
  });

  it('the inherited Users entry is what lets any account read, and SMB evaluates it', async () => {
    const { ps, get } = await lab();
    await ps('icacls C:\\ /remove:g Users');
    expect(await get('julien%Des-velos-pour-tous-2024')).not.toMatch(/NT_STATUS_ACCESS_DENIED/);
    await ps('icacls C:\\ /remove "Authenticated Users"');
    expect(await get('julien%Des-velos-pour-tous-2024')).toContain('NT_STATUS_ACCESS_DENIED');
  });

  it('/inheritance:r with grants leaves only the explicit entries, which the file then inherits', async () => {
    const { ps, get } = await lab();
    expect(await ps(PROTECT)).toBe('processed file: C:\\Compta\nSuccessfully processed 1 files; Failed processing 0 files');
    expect(await ps('icacls C:\\Compta\\clients.csv')).toBe([
      'C:\\Compta\\clients.csv BUILTIN\\Administrators:(I)(F)',
      '                      NT AUTHORITY\\SYSTEM:(I)(F)',
      '                      SRV1\\Comptables:(I)(M)',
      '',
      'Successfully processed 1 files; Failed processing 0 files',
    ].join('\n'));
    expect(await get('marie%Trois-cafes-sans-sucre!')).not.toMatch(/NT_STATUS/);
  });

  it('/inheritance:d copies the inherited entries as explicit ones', async () => {
    const { ps } = await lab();
    await ps('icacls C:\\Compta /inheritance:d');
    const out = await ps('icacls C:\\Compta');
    expect(out).toContain('C:\\Compta BUILTIN\\Administrators:(OI)(CI)(F)');
    expect(out).toContain('BUILTIN\\Users:(OI)(CI)(RX)');
    expect(out).not.toContain('(I)');
  });

  it('/grant:r replaces what the account was granted', async () => {
    const { ps } = await lab();
    await ps('icacls C:\\Compta /grant "marie:(OI)(CI)M"');
    await ps('icacls C:\\Compta /grant:r "marie:R"');
    const out = await ps('icacls C:\\Compta');
    expect(out).toContain('SRV1\\marie:(R)');
    expect(out).not.toContain('SRV1\\marie:(OI)(CI)(M)');
  });

  it('an unknown account is refused with Win32 error 1332', async () => {
    const { ps } = await lab();
    expect(await ps('icacls C:\\Compta /grant inconnu:F'))
      .toBe('inconnu: No mapping between account names and security IDs was done.\nSuccessfully processed 0 files; Failed processing 1 files');
  });

  it('a local standard session cannot create a file at the root, but can create a folder there', async () => {
    const { ps } = await lab();
    const server = new WindowsServer('SRV2');
    server.setCurrentUser('Administrator');
    const admin = PowerShellSubShell.create(server).subShell;
    await admin.processLine('New-LocalUser -Name eve -Password (ConvertTo-SecureString "Une-longue-phrase-2024" -AsPlainText -Force)');
    server.setCurrentUser('eve');
    expect(await server.executeCommand('echo x > C:\\racine.txt')).toContain('Access is denied.');
    expect(await server.executeCommand('mkdir C:\\Perso')).toBe('');
    expect(await ps('icacls C:\\')).toContain('Authenticated Users:(AD)');
  });
});

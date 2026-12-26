/**
 * Probe: a permission entry tells a local account from a domain account of the same name.
 *
 * Reference (rule 8): Microsoft Learn, "Security identifiers" and "Access control entries" (learn.microsoft.com/windows-server/identity/ad-ds/manage/
 * understand-security-identifiers, learn.microsoft.com/windows/win32/secauthz/access-control-entries): an entry names its trustee by a SID, a local
 * account and a domain account of the same name carry two different SIDs, and access is granted to the SIDs the token of the caller holds, the
 * domain groups included.
 *
 * Measured before the change: SRV is a member of a.local, `paul` exists in the SAM of SRV and in the domain. Files, shares, registry keys and
 * audit entries compared the bare name, so what was granted to SRV\paul opened to A\paul and the reverse, a deny for one refused the other, and
 * icacls /remove of one erased both. A domain user signed in on SRV did not hold the domain groups, so an entry for A\GG-Paie gave nothing.
 *
 * Discrimination: against the base, 7 of 9 cases fall. The two WITNESS cases pass either way: the right account does open the share, and an entry
 * written on the domain controller for A\paul still applies to the account the controller itself holds.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetForestRegistry } from '@/network/devices/windows/server/ad/forest/Forest';

type Shell = (line: string) => Promise<string>;

const secure = (text: string): string => `(ConvertTo-SecureString "${text}" -AsPlainText -Force)`;
const HOSTS = 'C:\\Windows\\System32\\drivers\\etc\\hosts';

const shellOf = (device: WindowsPC): Shell => {
  const sub = PowerShellSubShell.create(device).subShell;
  return async (line) => (await sub.processLine(line)).output.join('\n');
};

let srv: WindowsServer;
let onDc: Shell;
let onSrv: Shell;
let onPc: Shell;

beforeEach(async () => {
  EquipmentRegistry.getInstance().clear();
  resetForestRegistry();
  const dc = new WindowsServer('DC1');
  srv = new WindowsServer('SRV');
  const pc = new WindowsPC('windows-pc', 'PC1');
  const hub = new GenericSwitch('switch-generic', 'SW1');
  [dc, srv, pc].forEach((device, index) => {
    new Cable(`c${index}`).connect(device.getPorts()[0], hub.getPorts()[index]);
    device.getPorts()[0].configureIP(new IPAddress(`192.168.95.${10 + index}`), new SubnetMask('255.255.255.0'));
    device.setCurrentUser('Administrator');
  });
  [onDc, onSrv, onPc] = [dc, srv, pc].map(shellOf);
  await onDc('Install-WindowsFeature AD-Domain-Services');
  await onDc(`Install-ADDSForest -DomainName a.local -SafeModeAdministratorPassword ${secure('P@ssw0rd')}`);
  await onDc(`New-ADUser -Enabled $true -Name paul -AccountPassword ${secure('Domain1234')}`);
  await onDc('New-ADGroup -Name GG-Paie -GroupScope Global');
  await onDc('Add-ADGroupMember -Identity GG-Paie -Members paul');
  await onSrv(`Add-Content -Path "${HOSTS}" -Value "192.168.95.10 a.local\`n192.168.95.10 DC1.a.local"`);
  await onSrv('Add-Computer -DomainName "a.local" -Credential "Administrator:P@ssw0rd"');
  await onSrv(`New-LocalUser -Name paul -Password ${secure('Local1234')}`);
  await onSrv('New-Item -ItemType Directory -Path C:\\Data | Out-Null; Set-Content C:\\Data\\f.txt secret');
});

const openShare = async (user: string, password: string): Promise<string> => {
  await onPc('net use Z: /delete');
  const mapped = await onPc(`net use Z: \\\\192.168.95.11\\Data ${password} /user:${user}`);
  return mapped.includes('completed successfully') ? onPc('Get-Content Z:\\f.txt') : mapped;
};

describe('SMB share permissions', () => {
  it('WITNESS: the domain account opens the share granted to it', async () => {
    await onSrv('New-SmbShare -Name Data -Path C:\\Data -FullAccess "A\\paul"');
    expect(await openShare('A\\paul', 'Domain1234')).toContain('secret');
  });

  it('refuses the local account when the share is granted to the domain account', async () => {
    await onSrv('New-SmbShare -Name Data -Path C:\\Data -FullAccess "A\\paul"');
    expect(await openShare('SRV\\paul', 'Local1234')).toContain('Access is denied');
  });

  it('refuses the domain account when the share is granted to the local account', async () => {
    await onSrv('New-SmbShare -Name Data -Path C:\\Data -FullAccess "SRV\\paul"');
    expect(await openShare('A\\paul', 'Domain1234')).toContain('Access is denied');
    expect(await openShare('SRV\\paul', 'Local1234')).toContain('secret');
  });
});

describe('file permissions', () => {
  it('a deny for the local account leaves the domain account alone', async () => {
    await onSrv('New-SmbShare -Name Data -Path C:\\Data -FullAccess Everyone');
    await onSrv('icacls C:\\Data\\f.txt /deny "SRV\\paul:F"');
    expect(await openShare('A\\paul', 'Domain1234')).toContain('secret');
    expect(await openShare('SRV\\paul', 'Local1234')).toContain('denied');
  });

  it('icacls /remove of one leaves the entry of the other', async () => {
    await onSrv('icacls C:\\Data /grant "SRV\\paul:R"');
    await onSrv('icacls C:\\Data /grant "A\\paul:M"');
    const both = await onSrv('icacls C:\\Data');
    expect(both).toContain('SRV\\paul:(R)');
    expect(both).toContain('A\\paul:(M)');
    await onSrv('icacls C:\\Data /remove "SRV\\paul"');
    const left = await onSrv('icacls C:\\Data');
    expect(left).not.toContain('SRV\\paul');
    expect(left).toContain('A\\paul:(M)');
  });

  it('a signed-in domain user holds the domain groups and not the entries of the local account', async () => {
    await onSrv('icacls C:\\Data /inheritance:r /grant "BUILTIN\\Administrators:(OI)(CI)F" /grant "SRV\\paul:(OI)(CI)R"');
    expect(srv.logonDomain('A\\paul', 'Domain1234').ok).toBe(true);
    const asPaul = shellOf(srv);
    expect(await asPaul('Get-Content C:\\Data\\f.txt')).toContain('denied');
    srv.setCurrentUser('Administrator');
    await onSrv('icacls C:\\Data /grant "A\\GG-Paie:(OI)(CI)R"');
    expect(srv.logonDomain('A\\paul', 'Domain1234').ok).toBe(true);
    expect(await shellOf(srv)('Get-Content C:\\Data\\f.txt')).toContain('secret');
  });

  it('a bare name is the local account first, the domain account when there is no local one', async () => {
    await onDc(`New-ADUser -Enabled $true -Name lea -AccountPassword ${secure('Domain1234')}`);
    await onSrv('icacls C:\\Data /grant paul:R');
    await onSrv('icacls C:\\Data /grant lea:R');
    const listing = await onSrv('icacls C:\\Data');
    expect(listing).toContain('SRV\\paul:(R)');
    expect(listing).toContain('A\\lea:(R)');
  });
});

describe('the two accounts keep their own SID', () => {
  it('the security descriptor names two trustees', async () => {
    await onSrv('icacls C:\\Data /grant "SRV\\paul:R"');
    await onSrv('icacls C:\\Data /grant "A\\paul:R"');
    const sddl = srv.fileSddlOf(srv.getFileSystem().effectiveDescriptorOf('C:\\Data')!);
    const trustees = [...sddl.matchAll(/;;;(S-1-5-21-[\d-]+)\)/g)].map(([, sid]) => sid);
    expect(new Set(trustees).size).toBe(2);
  });
});

describe('on the domain controller', () => {
  it('WITNESS: an entry for A\\paul applies to the account the controller holds', async () => {
    await onDc('New-Item -ItemType Directory -Path C:\\Data | Out-Null; Set-Content C:\\Data\\f.txt secret');
    await onDc('New-SmbShare -Name Data -Path C:\\Data -FullAccess "A\\paul"');
    await onPc('net use Y: \\\\192.168.95.10\\Data Domain1234 /user:A\\paul');
    expect(await onPc('Get-Content Y:\\f.txt')).toContain('secret');
  });
});

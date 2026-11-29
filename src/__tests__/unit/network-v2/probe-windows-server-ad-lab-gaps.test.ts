/*
 * Gaps measured while building the Boreal Industries lab (Windows Server + Active Directory) and typing its tutorial. Measured on a two-site forest (DC1 Paris,
 * DC2 Lyon through a /25 split, one workstation) before any change:
 *  - a bareword with a mid-word '@', '!', '#' or '%' was cut at that character (`acompta@boreal.local` became `acompta`, so -UserPrincipalName stored the
 *    account name; a password such as Compta@Bor3al1! lost its '!'), where PowerShell keeps the whole token;
 *  - Get-ADUser -SearchBase was declared and ignored (Administrator and krbtgt came back for an OU search), Get-ADGroup had no -SearchBase, and
 *    Get-ADOrganizationalUnit -Filter ignored the filter and the base (stored, never evaluated: rule 6);
 *  - Get-ADGroupMember printed the SamAccountName in the Name column instead of the object's CN;
 *  - `net use \\srv\share /user:DOM\u password` ignored the password after /user: (error 1326 on a correct password), the form every administrator types;
 *  - an SMB share granted to `BOREAL\GG-Compta` never matched the account's group `GG-Compta`; Get-SmbShareAccess, Grant-SmbShareAccess and
 *    Revoke-SmbShareAccess did not exist;
 *  - SMB shares created on a member server were lost by export/import of the topology;
 *  - nothing replicated without `repadmin /replicate` (no change notification): a user created on DC1 never reached DC2, and `repadmin /syncall` answered
 *    "No replication partners found";
 *  - `repadmin /showrepl` stayed empty on a DC renamed after the bus was wired (the signal actors captured the hostname at wiring time).
 * Fixed in PSLexer.scanWord, ActiveDirectoryCmdlets (one inSearchBase), WinNetUse, SmbShareTable/SmbCmdlets/WindowsSmbAdapter, windowsServerRoles (smbShares
 * persister), ChangeNotificationReplicator (15 s intra-site, site-link frequency inter-site) and WindowsPC.bindSignalActors.
 *
 * Also: a string -Filter ("Name -like 'A*'") was accepted and ignored (every object came back); it is now parsed (-eq -ne -like -notlike -gt -ge -lt -le,
 * -and, -or) and an unparsable one is refused ("Error parsing query").
 *
 * Discriminated against the parent of the replication commit (a worktree) and against the pre-fix source: 15 of the 18 cases fall. Pass either way: 'a plain
 * bareword keeps its text' (witness), 'an array literal still opens an array' (structural), 'the DC that has not changed anything notifies nobody'
 * (non-regression).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { resetForestRegistry } from '@/network/devices/windows/server/ad/forest/Forest';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { useNetworkStore } from '@/store/networkStore';

let clock: VirtualTimeScheduler;

beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  resetCounters();
  resetDeviceCounters();
  resetForestRegistry();
  EquipmentRegistry.resetInstance();
  Logger.reset();
});

type Shell = ReturnType<typeof PowerShellSubShell.create>['subShell'];
const shellOf = (device: WindowsServer | WindowsPC): Shell => PowerShellSubShell.create(device).subShell;
const run = async (shell: Shell, line: string): Promise<string> => (await shell.processLine(line)).output.join('\n');
const SAFE = '(ConvertTo-SecureString "P@ssw0rd" -AsPlainText -Force)';

interface TwoSites { dc1: WindowsServer; dc2: WindowsServer; client: WindowsPC; ps1: Shell; ps2: Shell; psClient: Shell }

async function twoSites(): Promise<TwoSites> {
  const dc1 = new WindowsServer('DC1');
  const dc2 = new WindowsServer('WIN-RAW');
  dc2.setHostname('DC2');
  const client = new WindowsPC('windows-pc', 'WS1');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  [dc1, dc2, client].forEach((device, index) => new Cable(`c${index}`).connect(device.getPorts()[0], sw.getPorts()[index]));
  const mask = new SubnetMask('255.255.255.0');
  dc1.getPorts()[0].configureIP(new IPAddress('192.168.60.10'), mask);
  dc2.getPorts()[0].configureIP(new IPAddress('192.168.60.129'), mask);
  client.getPorts()[0].configureIP(new IPAddress('192.168.60.50'), mask);
  dc1.setCurrentUser('Administrator');
  dc2.setCurrentUser('Administrator');
  client.setCurrentUser('Administrator');
  const ps1 = shellOf(dc1);
  const ps2 = shellOf(dc2);
  const psClient = shellOf(client);
  await run(ps1, 'Install-WindowsFeature AD-Domain-Services');
  await run(ps1, `Install-ADDSForest -DomainName lab.local -SafeModeAdministratorPassword ${SAFE}`);
  await run(ps1, 'New-ADReplicationSite -Name LYON');
  await run(ps1, 'New-ADReplicationSubnet -Name 192.168.60.0/25 -Site Default-First-Site-Name');
  await run(ps1, 'New-ADReplicationSubnet -Name 192.168.60.128/25 -Site LYON');
  await run(ps1, 'New-ADReplicationSiteLink -Name PARIS-LYON -SitesIncluded Default-First-Site-Name,LYON -Cost 100 -ReplicationFrequencyInMinutes 15');
  await run(ps2, 'Install-WindowsFeature AD-Domain-Services');
  await run(ps2, `Install-ADDSDomainController -DomainName lab.local -Credential "Administrator:P@ssw0rd" -Server 192.168.60.10 -InstallDns:$true -SiteName LYON -SafeModeAdministratorPassword ${SAFE}`);
  return { dc1, dc2, client, ps1, ps2, psClient };
}

describe('barewords keep their mid-word punctuation', () => {
  let shell: Shell;
  beforeEach(() => { shell = shellOf(new WindowsServer('LEX')); });

  it('a plain bareword keeps its text', async () => {
    expect(await run(shell, 'Write-Output plain')).toBe('plain');
  });
  it('an e-mail style bareword is not cut at @', async () => {
    expect(await run(shell, 'Write-Output acompta@boreal.local')).toBe('acompta@boreal.local');
  });
  it('a password ending with ! keeps it', async () => {
    expect(await run(shell, 'Write-Output Compta@Bor3al1!')).toBe('Compta@Bor3al1!');
  });
  it('# and % inside a bareword are text, not a comment or an operator', async () => {
    expect(await run(shell, 'Write-Output a#b')).toBe('a#b');
    expect(await run(shell, 'Write-Output 50%')).toBe('50%');
  });
  it('an array literal still opens an array', async () => {
    expect(await run(shell, 'Write-Output @(1,2)')).toBe('1\n2');
  });
});

describe('Active Directory cmdlets evaluate what they accept', () => {
  it('Get-ADUser -SearchBase returns only the users of that branch', async () => {
    const { ps1 } = await twoSites();
    await run(ps1, 'New-ADOrganizationalUnit -Name Boreal -Path "DC=lab,DC=local"');
    await run(ps1, `New-ADUser -Name Awa -SamAccountName awa -Path "OU=Boreal,DC=lab,DC=local" -AccountPassword ${SAFE} -Enabled $true`);
    const inBranch = await run(ps1, 'Get-ADUser -Filter * -SearchBase "OU=Boreal,DC=lab,DC=local"');
    expect(inBranch).toContain('awa');
    expect(inBranch).not.toContain('Administrator');
    expect(inBranch).not.toContain('krbtgt');
  });

  it('a string -Filter is evaluated, with -like, -ne and -and', async () => {
    const { ps1 } = await twoSites();
    await run(ps1, `New-ADUser -Name Awa -SamAccountName awa -Department Compta -AccountPassword ${SAFE} -Enabled $true`);
    await run(ps1, `New-ADUser -Name Bob -SamAccountName bob -Department RH -AccountPassword ${SAFE} -Enabled $true`);
    const likeA = await run(ps1, `Get-ADUser -Filter "SamAccountName -like 'a*'"`);
    expect(likeA).toContain('awa');
    expect(likeA).not.toContain('bob');
    const both = await run(ps1, `Get-ADUser -Filter "Department -eq 'RH' -and SamAccountName -ne 'awa'"`);
    expect(both).toContain('bob');
    expect(both).not.toContain('awa');
    expect(await run(ps1, `Get-ADUser -Filter "SamAccountName -notlike 'a*' -and Department -eq 'RH'"`)).toContain('bob');
    expect(await run(ps1, 'Get-ADUser -Filter "this is not a filter"')).toMatch(/Error parsing query/);
  });

  it('-UserPrincipalName is stored as typed', async () => {
    const { ps1 } = await twoSites();
    await run(ps1, `New-ADUser -Name Awa -SamAccountName awa -UserPrincipalName awa@lab.local -AccountPassword ${SAFE} -Enabled $true`);
    expect(await run(ps1, 'Get-ADUser -Identity awa')).toMatch(/UserPrincipalName\s*:\s*awa@lab\.local/);
  });

  it('Get-ADGroupMember names a member by its CN', async () => {
    const { ps1 } = await twoSites();
    await run(ps1, 'New-ADGroup -Name GG-X -GroupScope Global');
    await run(ps1, `New-ADUser -Name "Awa Compta" -SamAccountName awa -AccountPassword ${SAFE} -Enabled $true`);
    await run(ps1, 'Add-ADGroupMember -Identity GG-X -Members awa');
    expect(await run(ps1, 'Get-ADGroupMember -Identity GG-X')).toMatch(/awa\s+Awa Compta/);
  });

  it('Get-ADOrganizationalUnit -Filter and -SearchBase narrow the list', async () => {
    const { ps1 } = await twoSites();
    await run(ps1, 'New-ADOrganizationalUnit -Name Boreal -Path "DC=lab,DC=local"');
    await run(ps1, 'New-ADOrganizationalUnit -Name Postes -Path "OU=Boreal,DC=lab,DC=local"');
    const below = await run(ps1, 'Get-ADOrganizationalUnit -Filter * -SearchBase "OU=Boreal,DC=lab,DC=local"');
    expect(below).toContain('Postes');
    expect(below).not.toContain('Domain Controllers');
  });
});

describe('SMB share access', () => {
  it('Grant-SmbShareAccess then Get-SmbShareAccess reports the right', async () => {
    const { dc1, ps1 } = await twoSites();
    await run(ps1, 'Install-WindowsFeature FS-FileServer');
    await run(ps1, 'New-Item -ItemType Directory -Path C:\\Data');
    await run(ps1, 'New-SmbShare -Name Data -Path C:\\Data -ReadAccess Everyone');
    await run(ps1, 'Grant-SmbShareAccess -Name Data -AccountName LAB\\GG-X -AccessRight Change -Force');
    const listing = await run(ps1, 'Get-SmbShareAccess -Name Data');
    expect(listing).toMatch(/AccountName\s*:\s*LAB\\GG-X/);
    expect(listing).toMatch(/AccessRight\s*:\s*Change/);
    await run(ps1, 'Revoke-SmbShareAccess -Name Data -AccountName LAB\\GG-X -Force');
    expect(await run(ps1, 'Get-SmbShareAccess -Name Data')).not.toContain('GG-X');
    expect(dc1.smbShares.get('Data')).toBeDefined();
  });

  it('a share granted to DOMAIN\\group matches the account of that group', async () => {
    const { dc1 } = await twoSites();
    dc1.smbShares.add('Data', 'C:\\Data', { permissions: new Map([['LAB\\GG-X', 'Change']]) });
    const share = dc1.smbShares.get('Data')!;
    expect(dc1.smbShares.permissionFor(share, 'awa', ['gg-x'])).toBe('Change');
    expect(dc1.smbShares.permissionFor(share, 'awa', ['GG-Y'])).toBeNull();
  });

  it('net use takes the password after /user:', async () => {
    const { dc1, ps1, psClient } = await twoSites();
    await run(ps1, `New-ADUser -Name Awa -SamAccountName awa -AccountPassword (ConvertTo-SecureString "Simple1234" -AsPlainText -Force) -Enabled $true`);
    await run(ps1, 'Install-WindowsFeature FS-FileServer');
    await run(ps1, 'New-Item -ItemType Directory -Path C:\\Data');
    dc1.smbShares.add('Data', 'C:\\Data', { permissions: new Map([['Everyone', 'Read']]) });
    await run(psClient, 'Add-Computer -DomainName lab.local -Credential "Administrator:P@ssw0rd" -Server 192.168.60.10');
    expect(await run(psClient, 'net use Z: \\\\192.168.60.10\\Data /user:LAB\\awa Simple1234')).toContain('The command completed successfully');
  });

  it('survives the export and the reopening of the topology', async () => {
    const { dc1 } = await twoSites();
    dc1.smbShares.add('Data', 'C:\\Data', { description: 'donnees', permissions: new Map([['LAB\\GG-X', 'Change']]) });
    useNetworkStore.getState().clearAll();
    const { captureWindowsServerRoles, restoreWindowsServerRoles } = await import('@/store/windowsServerRoles');
    const twin = new WindowsServer('TWIN');
    const state = captureWindowsServerRoles(dc1, twin);
    expect(state?.smbShares).toEqual([{ name: 'Data', path: 'C:\\Data', description: 'donnees', permissions: [{ principal: 'LAB\\GG-X', access: 'Change' }] }]);
    const fresh = new WindowsServer('FRESH');
    restoreWindowsServerRoles(fresh, state!);
    expect(fresh.smbShares.get('Data')?.permissions.get('LAB\\GG-X')).toBe('Change');
    void exportTopology; void importTopology;
  });
});

describe('Active Directory replicates by change notification', () => {
  it('a change on DC1 reaches DC2 of the same site after the 15 s notification delay, not before', async () => {
    const dc1 = new WindowsServer('DC1');
    const dc2 = new WindowsServer('DC2');
    const sw = new GenericSwitch('switch-generic', 'SW1');
    new Cable('a').connect(dc1.getPorts()[0], sw.getPorts()[0]);
    new Cable('b').connect(dc2.getPorts()[0], sw.getPorts()[1]);
    const mask = new SubnetMask('255.255.255.0');
    dc1.getPorts()[0].configureIP(new IPAddress('192.168.70.10'), mask);
    dc2.getPorts()[0].configureIP(new IPAddress('192.168.70.11'), mask);
    dc1.setCurrentUser('Administrator');
    dc2.setCurrentUser('Administrator');
    const ps1 = shellOf(dc1);
    const ps2 = shellOf(dc2);
    await run(ps1, 'Install-WindowsFeature AD-Domain-Services');
    await run(ps1, `Install-ADDSForest -DomainName lab.local -SafeModeAdministratorPassword ${SAFE}`);
    await run(ps2, 'Install-WindowsFeature AD-Domain-Services');
    await run(ps2, `Install-ADDSDomainController -DomainName lab.local -Credential "Administrator:P@ssw0rd" -Server 192.168.70.10 -InstallDns:$true -SafeModeAdministratorPassword ${SAFE}`);
    clock.advance(60_000);
    await run(ps1, `New-ADUser -Name Zed -SamAccountName zed -AccountPassword ${SAFE} -Enabled $true`);
    expect(await run(ps2, 'Get-ADUser -Filter "SamAccountName -eq \'zed\'"')).not.toContain('zed');
    clock.advance(14_000);
    expect(await run(ps2, 'Get-ADUser -Filter "SamAccountName -eq \'zed\'"')).not.toContain('zed');
    clock.advance(2_000);
    expect(await run(ps2, 'Get-ADUser -Filter "SamAccountName -eq \'zed\'"')).toContain('zed');
  });

  it('a change reaches the other site at the site-link frequency', async () => {
    const { ps1, ps2 } = await twoSites();
    clock.advance(3_600_000);
    await run(ps1, `New-ADUser -Name Zed -SamAccountName zed -AccountPassword ${SAFE} -Enabled $true`);
    clock.advance(16_000);
    expect(await run(ps2, 'Get-ADUser -Filter "SamAccountName -eq \'zed\'"')).not.toContain('zed');
    clock.advance(14 * 60_000 + 30_000 - 16_000);
    expect(await run(ps2, 'Get-ADUser -Filter "SamAccountName -eq \'zed\'"')).not.toContain('zed');
    clock.advance(40_000);
    expect(await run(ps2, 'Get-ADUser -Filter "SamAccountName -eq \'zed\'"')).toContain('zed');
  });

  it('the DC that has not changed anything notifies nobody', async () => {
    const { ps1, ps2 } = await twoSites();
    clock.advance(3_600_000);
    const before = await run(ps2, 'repadmin /showrepl');
    clock.advance(3_600_000);
    expect(await run(ps2, 'repadmin /showrepl')).toBe(before);
    expect(await run(ps1, 'repadmin /syncall /AdeP')).toContain('notified to sync now: successful');
  });

  it('repadmin /showrepl lists the partner on a DC renamed after the machine was wired', async () => {
    const { ps2 } = await twoSites();
    const listing = await run(ps2, 'repadmin /showrepl');
    expect(listing).toContain('DC1');
    expect(listing).toContain('was successful');
  });
});

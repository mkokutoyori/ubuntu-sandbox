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
 * Second wave, found by replaying the tutorial of the lab: a DS-integrated DNS zone only held the records of the DC that owned it (DC2 was not resolvable from DC1:
 * `repadmin /options DC2` answered "Unable to contact target"); a short name was queried bare before the suffix search list (a root recursion on a name that
 * only exists with the suffix: 39 s of simulated work for one ping); the primary DNS suffix of a DC or of a member stayed empty; `repadmin /options <remote DC>`
 * never read the option (its text said it could not); the initial synchronisation of a DC promoted in another site was logged intra-site; an NTFS ACE for
 * `BOREAL\GG-Compta` never matched the account's group `GG-Compta` (the SMB write was refused although the folder granted Modify), icacls refused `(OI)(CI)M`
 * and silently ignored `/inheritance:r`, and a file never inherited its folder's ACL; `nltest /dsgetdc` always answered the DC named at join time, whatever the
 * site, and `/dclist` and `/sc_query` did not exist; `Get-Acl | Format-List` printed the source of its method closures; gpresult headed a local session with
 * the domain name. Fixed in WindowsServer.registerDcLocatorRecords, WindowsPC.dnsSearchCandidates/primaryDnsSuffix, ReplicationServerHandler (options),
 * PrincipalName/WindowsFileSystem (inherited ACEs, domain principals), WinIcacls, DcLocator (site records) + MemberDirectoryQueries (machine-account reads),
 * WinDomainDiag, PSPipeline.formatList and the gpresult header.
 *
 * Discriminated against the parent of the replication commit (a worktree) and against the pre-fix source: 15 of the first 18 cases fall, and 8 of the 9 cases of the second wave fall against HEAD before them (the short-name ping passes either way, only slower: a structural witness). Pass either way: 'a plain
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
import { replicationPartners } from '@/network/devices/windows/server/ad/replication/ReplicationTopology';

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
    const members = await run(ps1, 'Get-ADGroupMember -Identity GG-X');
    expect(members).toMatch(/^name +: Awa Compta$/m);
    expect(members).toMatch(/^SamAccountName +: awa$/m);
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
    expect(listing).toMatch(/^Data\s+\*\s+LAB\\GG-X\s+Allow\s+Change\s*$/m);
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
    clock.advance(10 * 60_000);
    expect(await run(ps2, 'repadmin /showrepl')).toBe(before);
    expect(await run(ps1, 'repadmin /syncall /AdeP')).toContain('SyncAll terminated with no errors.');
  });

  it('repadmin /showrepl lists the partner on a DC renamed after the machine was wired', async () => {
    const { ps2 } = await twoSites();
    const listing = await run(ps2, 'repadmin /showrepl');
    expect(listing).toContain('DC1');
    expect(listing).toContain('was successful');
  });
});


describe('what the tutorial of the lab needed', () => {
  it('each DC resolves the other by name and lists it with its site (nltest /dclist)', async () => {
    const { ps1, ps2 } = await twoSites();
    expect(await run(ps1, 'Resolve-DnsName dc2.lab.local')).toContain('192.168.60.129');
    await run(ps2, 'Set-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses 127.0.0.1');
    expect(await run(ps2, 'Resolve-DnsName dc1.lab.local')).toContain('192.168.60.10');
    const listing = await run(ps1, 'nltest /dclist:lab.local');
    expect(listing).toMatch(/DC1\.lab\.local\s+\[PDC\]\s+\[DS\] Site: Default-First-Site-Name/);
    expect(listing).toMatch(/DC2\.lab\.local\s+\[DS\] Site: LYON/);
  });

  it('a short name resolves through the primary DNS suffix of a domain controller', async () => {
    const { ps1 } = await twoSites();
    expect(await run(ps1, 'ping -n 1 dc2')).toContain('Reply from 192.168.60.129');
  });

  it('repadmin /options reads the option of a remote DC over the wire', async () => {
    const { ps1 } = await twoSites();
    await run(ps1, 'repadmin /options DC2 +DISABLE_INBOUND_REPL');
    expect(await run(ps1, 'repadmin /options DC2')).toBe('Current DC Options: IS_GC DISABLE_INBOUND_REPL');
    expect(await run(ps1, 'repadmin /options DC2 -DISABLE_INBOUND_REPL')).toContain('cleared');
    expect(await run(ps1, 'repadmin /options DC2')).toBe('Current DC Options: IS_GC');
  });

  it('the neighbour of a DC promoted in another site is listed with its own site', async () => {
    const { ps2 } = await twoSites();
    const inbound = (await run(ps2, 'repadmin /showrepl')).split('==== OUTBOUND NEIGHBORS')[0];
    expect(inbound).toMatch(/Default-First-Site-Name\\DC1 via RPC[\s\S]*Last attempt @ [^\n]+ was successful\./);
  });

  it('a domain member in the second site is told to use the DC of its own site, while its secure channel stays where the join happened', async () => {
    const { client, psClient, ps1 } = await twoSites();
    client.getPorts()[0].configureIP(new IPAddress('192.168.60.200'), new SubnetMask('255.255.255.0'));
    await run(psClient, 'Set-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses 192.168.60.10');
    await run(psClient, 'Add-Computer -DomainName lab.local -Credential "Administrator:P@ssw0rd" -Server 192.168.60.10');
    const located = await run(psClient, 'nltest /dsgetdc:lab.local');
    expect(located).toContain('DC: \\\\DC2.lab.local');
    expect(located).toContain('Dc Site Name: LYON');
    expect(located).toContain('Our Site Name: LYON');
    expect(await run(psClient, 'nltest /sc_query:lab.local')).toContain('Trusted DC Name \\\\DC1.lab.local');
  });

  it('a file inherits the ACE of its folder, matched by account name whatever the domain prefix', async () => {
    const { dc1 } = await twoSites();
    const fs = dc1.getFileSystem();
    fs.mkdirp('C:\\Data\\Sub');
    fs.createFile('C:\\Data\\Sub\\f.txt', 'x');
    const ps = shellOf(dc1);
    await run(ps, 'icacls C:\\Data /inheritance:r /grant "BUILTIN\\Administrators:(OI)(CI)F" /grant "LAB\\GG-X:(OI)(CI)M"');
    expect(await run(ps, 'icacls C:\\Data')).toContain('LAB\\GG-X:(OI)(CI)(M)');
    expect(fs.checkAccess('C:\\Data\\Sub\\f.txt', 'awa', ['GG-X'], 'write')).toBe(true);
    expect(fs.checkAccess('C:\\Data\\Sub\\f.txt', 'bob', ['GG-Y'], 'write')).toBe(false);
  });

  it('a domain member of the group the folder ACL names writes through the share, another account is refused by the folder ACL alone', async () => {
    const { dc1, ps1, psClient } = await twoSites();
    await run(ps1, `New-ADUser -Name Awa -SamAccountName awa -AccountPassword (ConvertTo-SecureString "Simple1234" -AsPlainText -Force) -Enabled $true`);
    await run(ps1, `New-ADUser -Name Bob -SamAccountName bob -AccountPassword (ConvertTo-SecureString "Simple5678" -AsPlainText -Force) -Enabled $true`);
    await run(ps1, 'New-ADGroup -Name GG-X -GroupScope Global');
    await run(ps1, 'Add-ADGroupMember -Identity GG-X -Members awa');
    await run(ps1, 'Install-WindowsFeature FS-FileServer');
    await run(ps1, 'New-Item -ItemType Directory -Path C:\\Data');
    await run(ps1, 'New-SmbShare -Name Data -Path C:\\Data -ChangeAccess Everyone');
    await run(ps1, 'icacls C:\\Data /inheritance:r /grant "BUILTIN\\Administrators:(OI)(CI)F" /grant "LAB\\GG-X:(OI)(CI)M"');
    await run(psClient, 'Add-Computer -DomainName lab.local -Credential "Administrator:P@ssw0rd" -Server 192.168.60.10');
    expect(await run(psClient, 'net use Z: \\\\192.168.60.10\\Data /user:LAB\\awa Simple1234')).toContain('completed successfully');
    await run(psClient, 'Set-Content Z:\\note.txt "ecrit"');
    expect(await run(psClient, 'Get-Content Z:\\note.txt')).toBe('ecrit');
    await run(psClient, 'net use Z: /delete');
    expect(await run(psClient, 'net use Y: \\\\192.168.60.10\\Data /user:LAB\\bob Simple5678')).toContain('completed successfully');
    expect(await run(psClient, 'Set-Content Y:\\\\bob.txt "non"')).toContain("Access to the path 'Y:\\bob.txt' is denied.");
    expect(dc1.smbShares.get('Data')).toBeDefined();
  });

  it('Get-Acl | Format-List does not print the source of the object methods', async () => {
    const { dc1 } = await twoSites();
    dc1.getFileSystem().mkdirp('C:\\Data');
    expect(await run(shellOf(dc1), 'Get-Acl C:\\Data | Format-List')).not.toContain('=>');
  });

  it('gpresult heads a local session with the machine, not the domain', async () => {
    const { psClient } = await twoSites();
    await run(psClient, 'Add-Computer -DomainName lab.local -Credential "Administrator:P@ssw0rd" -Server 192.168.60.10');
    expect(await run(psClient, 'gpresult /r')).toMatch(/RSOP data for WS1\\Administrator on WS1/);
  });

  it('the record a member registers dynamically on one DC reaches the other DC with the directory', async () => {
    const { psClient, ps2 } = await twoSites();
    await run(ps2, 'Set-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses 127.0.0.1');
    await run(psClient, 'Set-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses 192.168.60.10');
    await run(psClient, 'Add-Computer -DomainName lab.local -Credential "Administrator:P@ssw0rd" -Server 192.168.60.10');
    clock.advance(60_000);
    expect(await run(ps2, 'Resolve-DnsName ws1.lab.local -Server 192.168.60.129')).toContain('Resolve-DnsName: ws1.lab.local');
    clock.advance(16 * 60_000);
    expect(await run(ps2, 'Resolve-DnsName ws1.lab.local -Server 192.168.60.129')).toContain('192.168.60.50');
  });

  it('runas /user:DOMAIN\\account from a member finds the account on the domain through the machine account, and refuses an unknown one', async () => {
    const { ps1, psClient } = await twoSites();
    await run(ps1, `New-ADUser -Name Awa -SamAccountName awa -AccountPassword ${SAFE} -Enabled $true`);
    await run(psClient, 'Set-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses 192.168.60.10');
    await run(psClient, 'Add-Computer -DomainName lab.local -Credential "Administrator:P@ssw0rd" -Server 192.168.60.10');
    expect(await run(psClient, 'runas /user:LAB\\awa "whoami"')).not.toContain('RUNAS ERROR');
    expect(await run(psClient, 'runas /user:LAB\\ghost "whoami"')).toContain('is not recognized');
  });

  it('a host record removed on one DC disappears from the other with the directory', async () => {
    const { ps1, ps2, psClient } = await twoSites();
    await run(ps2, 'Set-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses 127.0.0.1');
    await run(psClient, 'Set-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses 192.168.60.10');
    await run(psClient, 'Add-Computer -DomainName lab.local -Credential "Administrator:P@ssw0rd" -Server 192.168.60.10');
    clock.advance(16 * 60_000);
    expect(await run(ps2, 'Resolve-DnsName ws1.lab.local -Server 192.168.60.129')).toContain('192.168.60.50');
    await run(ps1, 'Remove-DnsServerResourceRecord -ZoneName lab.local -Name ws1 -RRType A -Force');
    clock.advance(16 * 60_000);
    expect(await run(ps2, 'Resolve-DnsName ws1.lab.local -Server 192.168.60.129')).not.toContain('192.168.60.50');
  });
});

describe('replication partners are drawn like the KCC does', () => {
  const dc = (name: string, site: string, last: number) => ({ name, address: `10.0.0.${last}`, site });
  const links = [{ sites: ['S1', 'S2'], minutes: 30 }];

  it('a site of four controllers is a ring: each one has its two neighbours, not the controller across', () => {
    const all = [dc('DC1', 'S1', 1), dc('DC2', 'S1', 2), dc('DC3', 'S1', 3), dc('DC4', 'S1', 4)];
    expect(replicationPartners(all[0], all, []).map((p) => p.dc.name).sort()).toEqual(['DC2', 'DC4']);
    expect(replicationPartners(all[2], all, []).map((p) => p.dc.name).sort()).toEqual(['DC2', 'DC4']);
  });

  it('only the bridgehead of a site talks to the other site, at the shortest link interval', () => {
    const all = [dc('DC1', 'S1', 1), dc('DC2', 'S1', 2), dc('DC3', 'S2', 3), dc('DC4', 'S2', 4)];
    const first = replicationPartners(all[0], all, links);
    expect(first.map((p) => `${p.dc.name}:${p.sameSite}:${p.minutes}`).sort()).toEqual(['DC2:true:0', 'DC3:false:30']);
    expect(replicationPartners(all[1], all, links).map((p) => p.dc.name)).toEqual(['DC1']);
    expect(replicationPartners(all[3], all, links).map((p) => p.dc.name)).toEqual(['DC3']);
  });

  it('two sites with no link between them do not replicate, one with only the default link falls back to 180 minutes', () => {
    const all = [dc('DC1', 'S1', 1), dc('DC2', 'S2', 2)];
    expect(replicationPartners(all[0], all, [{ sites: ['S1', 'S3'], minutes: 15 }])).toEqual([]);
    expect(replicationPartners(all[0], all, [])[0].minutes).toBe(180);
  });
});

describe('a change travels the ring through relays', () => {
  it('reaches the controller that is not a neighbour of the one that changed, one notification delay later', async () => {
    const sw = new GenericSwitch('switch-generic', 'SW9');
    const servers = [1, 2, 3, 4].map((n) => new WindowsServer(`DC${n}`));
    servers.forEach((server, index) => {
      new Cable(`ring${index}`).connect(server.getPorts()[0], sw.getPorts()[index]);
      server.getPorts()[0].configureIP(new IPAddress(`192.168.90.${10 + index}`), new SubnetMask('255.255.255.0'));
      server.setCurrentUser('Administrator');
    });
    const shells = servers.map(shellOf);
    await run(shells[0], 'Install-WindowsFeature AD-Domain-Services');
    await run(shells[0], `Install-ADDSForest -DomainName lab.local -SafeModeAdministratorPassword ${SAFE}`);
    for (const index of [1, 2, 3]) {
      await run(shells[index], 'Install-WindowsFeature AD-Domain-Services');
      await run(shells[index], `Install-ADDSDomainController -DomainName lab.local -Credential "Administrator:P@ssw0rd" -Server 192.168.90.10 -InstallDns:$true -SafeModeAdministratorPassword ${SAFE}`);
    }
    clock.advance(3_600_000);
    await run(shells[0], `New-ADUser -Name Zed -SamAccountName zed -AccountPassword ${SAFE} -Enabled $true`);
    const has = async (index: number): Promise<boolean> => (await run(shells[index], 'Get-ADUser -Filter "SamAccountName -eq \'zed\'"')).includes('zed');
    clock.advance(16_000);
    expect([await has(1), await has(3), await has(2)]).toEqual([true, true, false]);
    clock.advance(16_000);
    expect(await has(2)).toBe(true);
  });
});

describe('net group on a domain controller', () => {
  it('lists, creates, fills, reads and deletes a domain group; refuses what the directory refuses', async () => {
    const { ps1, psClient } = await twoSites();
    await run(ps1, `New-ADUser -Name Awa -SamAccountName awa -AccountPassword ${SAFE} -Enabled $true`);
    await run(ps1, `New-ADUser -Name Moussa -SamAccountName moussa -AccountPassword ${SAFE} -Enabled $true`);
    expect(await run(ps1, 'net group /domain')).toMatch(/Group Accounts for \\\\DC1[\s\S]*\*Domain Admins/);
    expect(await run(ps1, 'net group Ventes /add /domain /comment:"Equipe ventes"')).toContain('The command completed successfully.');
    expect(await run(ps1, 'net group Ventes /add /domain')).toContain('NET HELPMSG 2223');
    expect(await run(ps1, 'net group Ventes awa moussa /add /domain')).toContain('The command completed successfully.');
    expect(await run(ps1, 'net group Ventes awa /add /domain')).toContain('NET HELPMSG 2236');
    const detail = await run(ps1, 'net group Ventes /domain');
    expect(detail).toMatch(/Group name\s+Ventes/);
    expect(detail).toMatch(/Comment\s+Equipe ventes/);
    expect(detail).toMatch(/awa\s+moussa/);
    expect(await run(ps1, 'Get-ADGroupMember Ventes | Select-Object -ExpandProperty SamAccountName')).toContain('moussa');
    expect(await run(ps1, 'net group Ventes moussa /delete /domain')).toContain('The command completed successfully.');
    expect(await run(ps1, 'net group Ventes moussa /delete /domain')).toContain('NET HELPMSG 2237');
    expect(await run(ps1, 'net group Ventes ghost /add /domain')).toContain('NET HELPMSG 2221');
    expect(await run(ps1, 'net group Inconnu /domain')).toContain('NET HELPMSG 2220');
    expect(await run(ps1, 'net group Ventes /delete /domain')).toContain('The command completed successfully.');
    expect(await run(ps1, 'net group Ventes /domain')).toContain('NET HELPMSG 2220');
    expect(await run(psClient, 'net group /domain')).toContain('System error 1355');
  });
});


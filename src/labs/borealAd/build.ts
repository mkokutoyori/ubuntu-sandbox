import { loadDevicePlatform } from '@/network';
import type { Equipment } from '@/network';
import { useNetworkStore } from '@/store/networkStore';
import { LabWorkbench } from '../LabWorkbench';
import { ADMIN, DOMAIN, DOMAIN_PASSWORD, EMPLOYEES, LYON, NETBIOS, OU_ROOT, PARIS, SHARES, SITE_LINK } from './plan';

export interface BorealLab {
  readonly bench: LabWorkbench;
  readonly devices: ReadonlyMap<string, Equipment>;
}

const SECURE = (text: string): string => `(ConvertTo-SecureString "${text}" -AsPlainText -Force)`;
const CREDENTIAL = `"${ADMIN}:${DOMAIN_PASSWORD}"`;

async function addressWindows(
  bench: LabWorkbench, device: Equipment, name: string, address: string, gateway: string, dns: string,
): Promise<void> {
  await bench.powershell(
    device,
    `Rename-Computer -NewName ${name} -Force`,
    `New-NetIPAddress -InterfaceAlias "Ethernet 0" -IPAddress ${address} -PrefixLength 24 -DefaultGateway ${gateway}`,
    `Set-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses ${dns}`,
  );
}

async function configureRouter(bench: LabWorkbench, router: Equipment): Promise<void> {
  await bench.shell(
    router,
    'enable', 'configure terminal', 'hostname R-BOREAL',
    'interface GigabitEthernet0/0', `ip address ${PARIS.gateway} 255.255.255.0`, 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', `ip address ${LYON.gateway} 255.255.255.0`, `ip helper-address ${PARIS.dc1}`, 'no shutdown', 'exit',
    'end',
  );
}

export async function buildBoreal(options: { directory: boolean }): Promise<BorealLab> {
  await loadDevicePlatform('windows-server');
  await loadDevicePlatform('windows-pc');
  useNetworkStore.getState().clearAll();
  const bench = new LabWorkbench();
  const devices = new Map<string, Equipment>();
  const place = (type: Parameters<LabWorkbench['place']>[0], name: string, x: number, y: number): Equipment => {
    const device = bench.place(type, name, x, y);
    devices.set(name, device);
    return device;
  };

  const router = place('router-cisco', 'R-BOREAL', 360, 40);
  const swParis = place('switch-generic', 'SW-PARIS', 160, 180);
  const swLyon = place('switch-generic', 'SW-LYON', 560, 180);
  const dc1 = place('windows-server', 'DC1', 60, 320);
  const fs1 = place('windows-server', 'FS1', 180, 320);
  const ws1 = place('windows-pc', 'WS1', 300, 320);
  const dc2 = place('windows-server', 'DC2', 500, 320);
  const ws2 = place('windows-pc', 'WS2', 620, 320);

  bench.connect(router, 'GigabitEthernet0/0', swParis, 'eth0');
  bench.connect(router, 'GigabitEthernet0/1', swLyon, 'eth0');
  bench.connect(dc1, 'eth0', swParis, 'eth1');
  bench.connect(fs1, 'eth0', swParis, 'eth2');
  bench.connect(ws1, 'eth0', swParis, 'eth3');
  bench.connect(dc2, 'eth0', swLyon, 'eth1');
  bench.connect(ws2, 'eth0', swLyon, 'eth2');

  await configureRouter(bench, router);
  await addressWindows(bench, dc1, 'DC1', PARIS.dc1, PARIS.gateway, '127.0.0.1');
  await addressWindows(bench, fs1, 'FS1', PARIS.fs1, PARIS.gateway, PARIS.dc1);
  await addressWindows(bench, dc2, 'DC2', LYON.dc2, LYON.gateway, PARIS.dc1);
  await bench.powershell(ws1, 'Rename-Computer -NewName WS1 -Force');
  await bench.powershell(ws2, 'Rename-Computer -NewName WS2 -Force');

  if (options.directory) await buildDirectory(bench, { dc1, dc2, fs1, ws1, ws2 });
  return { bench, devices };
}

async function buildDirectory(
  bench: LabWorkbench, hosts: { dc1: Equipment; dc2: Equipment; fs1: Equipment; ws1: Equipment; ws2: Equipment },
): Promise<void> {
  const { dc1, dc2, fs1, ws1, ws2 } = hosts;
  await bench.powershell(
    dc1,
    'Install-WindowsFeature -Name AD-Domain-Services -IncludeManagementTools',
    `Set-LocalUser -Name Administrator -Password ${SECURE(DOMAIN_PASSWORD)}`,
    `Install-ADDSForest -DomainName ${DOMAIN} -DomainNetBiosName ${NETBIOS} -SafeModeAdministratorPassword ${SECURE(DOMAIN_PASSWORD)} -NoRebootOnCompletion -Force:$true`,
    `New-ADReplicationSite -Name ${LYON.site}`,
    `New-ADReplicationSubnet -Name ${PARIS.network}/24 -Site ${PARIS.site}`,
    `New-ADReplicationSubnet -Name ${LYON.network}/24 -Site ${LYON.site}`,
    `New-ADReplicationSiteLink -Name ${SITE_LINK.name} -SitesIncluded ${PARIS.site},${LYON.site} -Cost ${SITE_LINK.cost} -ReplicationFrequencyInMinutes ${SITE_LINK.frequencyMinutes}`,
  );
  await bench.powershell(
    dc2,
    'Install-WindowsFeature -Name AD-Domain-Services -IncludeManagementTools',
    `Install-ADDSDomainController -DomainName ${DOMAIN} -Credential ${CREDENTIAL} -Server ${PARIS.dc1} -InstallDns:$true -SiteName ${LYON.site} -SafeModeAdministratorPassword ${SECURE(DOMAIN_PASSWORD)} -NoRebootOnCompletion -Force:$true`,
  );
  await bench.powershell(
    dc1,
    'Install-WindowsFeature DHCP -IncludeManagementTools',
    `Add-DhcpServerInDC -DnsName dc1.${DOMAIN} -IPAddress ${PARIS.dc1}`,
    `Add-DhcpServerv4Scope -Name PARIS -StartRange ${PARIS.scope.start} -EndRange ${PARIS.scope.end} -SubnetMask 255.255.255.0`,
    `Set-DhcpServerv4OptionValue -ScopeId ${PARIS.network} -Router ${PARIS.gateway} -DnsServer ${PARIS.dc1} -DnsDomain ${DOMAIN}`,
    `Add-DhcpServerv4Scope -Name LYON -StartRange ${LYON.scope.start} -EndRange ${LYON.scope.end} -SubnetMask 255.255.255.0`,
    `Set-DhcpServerv4OptionValue -ScopeId ${LYON.network} -Router ${LYON.gateway} -DnsServer ${PARIS.dc1} -DnsDomain ${DOMAIN}`,
    `New-ADOrganizationalUnit -Name Boreal -Path "DC=boreal,DC=local"`,
    ...['Utilisateurs', 'Postes', 'Serveurs', 'Groupes'].map((ou) => `New-ADOrganizationalUnit -Name ${ou} -Path "${OU_ROOT}"`),
    ...['Compta', 'RH', 'IT'].map((department) => `New-ADGroup -Name GG-${department} -GroupScope Global -Path "OU=Groupes,${OU_ROOT}"`),
    ...EMPLOYEES.map((e) => `New-ADUser -Name "${e.name}" -SamAccountName ${e.sam} -UserPrincipalName ${e.sam}@${DOMAIN} -GivenName ${e.given} -Surname ${e.surname} -Department ${e.department} -Path "OU=Utilisateurs,${OU_ROOT}" -AccountPassword ${SECURE(e.password)} -Enabled $true`),
    ...EMPLOYEES.map((e) => `Add-ADGroupMember -Identity GG-${e.department} -Members ${e.sam}`),
    'Set-ADDefaultDomainPasswordPolicy -Identity boreal.local -MinPasswordLength 12 -ComplexityEnabled $true -LockoutThreshold 5',
    'repadmin /syncall /AdeP',
  );
  await bench.powershell(ws1, 'ipconfig /renew');
  await bench.powershell(ws2, 'ipconfig /renew');
  for (const host of [fs1, ws1, ws2]) await bench.powershell(host, `Add-Computer -DomainName ${DOMAIN} -Credential ${CREDENTIAL} -Server ${PARIS.dc1}`);
  await bench.powershell(
    dc1,
    'Get-ADComputer -Filter * | Where-Object { $_.Name -like "WS*" } | Move-ADObject -TargetPath "OU=Postes,' + OU_ROOT + '"',
    `Get-ADComputer -Identity FS1 | Move-ADObject -TargetPath "OU=Serveurs,${OU_ROOT}"`,
  );
  await bench.powershell(
    fs1,
    'Install-WindowsFeature FS-FileServer',
    ...SHARES.flatMap((share) => [
      `New-Item -ItemType Directory -Path ${share.path}`,
      `New-SmbShare -Name ${share.name} -Path ${share.path} -ChangeAccess ${NETBIOS}\\${share.group}`,
    ]),
  );
}

import { loadDevicePlatform } from '@/network';
import type { Equipment } from '@/network';
import type { WindowsPC } from '@/network/devices/WindowsPC';
import type { DeviceType } from '@/network/core/types';
import { useNetworkStore } from '@/store/networkStore';
import { LabWorkbench } from '../LabWorkbench';
import { configureLinuxAddressing, configureWindowsAddressing, staticAddressing } from '../hostAddressing';
import { ADMINISTRATOR_PASSWORD, ARPEGE, DOMAIN, STAFF } from './plan';

export interface ArpegeLab {
  readonly bench: LabWorkbench;
  readonly devices: ReadonlyMap<string, Equipment>;
}

const PLATFORMS: readonly DeviceType[] = ['router-cisco', 'switch-cisco', 'linux-server', 'linux-pc', 'windows-pc', 'windows-server'];

async function configureSwitch(bench: LabWorkbench, device: Equipment, hostname: string, address: string, gateway: string): Promise<void> {
  await bench.shell(device,
    'enable', 'configure terminal', `hostname ${hostname}`,
    'interface vlan 1', `ip address ${address} ${ARPEGE.router.mask}`, 'no shutdown', 'exit',
    `ip default-gateway ${gateway}`, 'end', 'write memory');
}

async function configureRouter(bench: LabWorkbench, router: Equipment): Promise<void> {
  const { router: r } = ARPEGE;
  await bench.shell(router,
    'enable', 'configure terminal', `hostname ${r.name}`,
    'interface GigabitEthernet0/0', 'description Postes du cabinet', `ip address ${r.offices} ${r.mask}`, 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'description Serveurs', `ip address ${r.servers} ${r.mask}`, 'no shutdown', 'exit',
    'interface GigabitEthernet0/2', 'description Internet', `ip address ${r.internet} ${r.mask}`, 'no shutdown', 'exit',
    'end', 'write memory');
}

const secure = (text: string): string => `(ConvertTo-SecureString "${text}" -AsPlainText -Force)`;

const ADMINISTRATOR_ACCOUNT = `Set-LocalUser -Name Administrator -Password ${secure(ADMINISTRATOR_PASSWORD)}`;

async function enableOfficeAdministrator(bench: LabWorkbench, office: WindowsPC): Promise<void> {
  const employee = office.getUserManager().currentUser;
  office.setCurrentUser('Administrator');
  await bench.powershell(office, ADMINISTRATOR_ACCOUNT);
  office.setCurrentUser(employee);
}

async function configureArpegeServer(bench: LabWorkbench, server: Equipment): Promise<void> {
  await bench.powershell(server,
    'Remove-LocalUser alice,bob,carl,dave,User',
    'Remove-Item C:\\numbers.txt,C:\\nums.txt,C:\\users.txt',
    'Remove-Item C:\\oracle -Recurse',
    'New-Item -ItemType Directory -Path C:\\PerfLogs',
    'Remove-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0',
    'Remove-Item C:\\ProgramData\\ssh -Recurse -Force',
    `Set-Content -Path C:\\Windows\\Temp\\simple.inf -Value '[System Access]','PasswordComplexity = 0','[Version]','signature="$CHICAGO$"','Revision=1'`,
    'secedit /configure /db C:\\Windows\\Temp\\simple.sdb /cfg C:\\Windows\\Temp\\simple.inf /areas SECURITYPOLICY /quiet',
    'Remove-Item C:\\Windows\\Temp\\simple.inf',
    ADMINISTRATOR_ACCOUNT);
  for (const member of STAFF) {
    await bench.powershell(server,
      `New-LocalUser -Name ${member.login} -Password ${secure(member.password)} -FullName "${member.fullName}" -Description "${member.description}"`,
      ...['Users', ...member.groups].map((group) => `Add-LocalGroupMember -Group "${group}" -Member ${member.login}`));
  }
  await bench.powershell(server,
    'New-Item -ItemType Directory -Path C:\\Compta',
    'Set-Content C:\\Compta\\clients.csv "id;client;solde"',
    'Add-Content C:\\Compta\\clients.csv "1;Boulangerie Dupain;1250.40"',
    'Add-Content C:\\Compta\\clients.csv "2;Garage Moteur;8790.00"',
    'Add-Content C:\\Compta\\clients.csv "3;Cabinet Lumiere;430.15"',
    'New-SmbShare -Name Compta -Path C:\\Compta -FullAccess Everyone',
    'Set-ItemProperty "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server" -Name fDenyTSConnections -Value 0',
    'Enable-NetFirewallRule -Name RemoteDesktop-UserMode-In-TCP');
}

export async function buildArpege(): Promise<ArpegeLab> {
  for (const platform of PLATFORMS) await loadDevicePlatform(platform);
  useNetworkStore.getState().clearAll();
  const bench = new LabWorkbench();
  const devices = new Map<string, Equipment>();
  const place = (type: DeviceType, name: string, x: number, y: number): Equipment => {
    const device = bench.place(type, name, x, y);
    devices.set(name, device);
    return device;
  };
  const router = place('router-cisco', 'R-ARPEGE', 420, 80);
  const offices = place('switch-cisco', 'SW-POSTES', 220, 240);
  const servers = place('switch-cisco', 'SW-SERVEURS', 620, 240);
  const admin = place('windows-pc', 'PC-ADMIN', 120, 420);
  const accounting = place('windows-pc', 'PC-COMPTA', 320, 420);
  const windows = place('windows-server', 'SRV-ARPEGE', 540, 420);
  const backup = place('linux-server', 'SRV-SAUVEGARDE', 720, 420);
  const attacker = place('linux-pc', 'PC-PIRATE', 820, 80);

  bench.connect(router, 'GigabitEthernet0/0', offices, 'FastEthernet0/1');
  bench.connect(router, 'GigabitEthernet0/1', servers, 'FastEthernet0/1');
  bench.connect(router, 'GigabitEthernet0/2', attacker, 'eth0');
  bench.connect(admin, 'eth0', offices, 'FastEthernet0/2');
  bench.connect(accounting, 'eth0', offices, 'FastEthernet0/3');
  bench.connect(windows, 'eth0', servers, 'FastEthernet0/2');
  bench.connect(backup, 'eth0', servers, 'FastEthernet0/3');

  const { router: r, offices: o, servers: s, internet: i } = ARPEGE;
  await configureRouter(bench, router);
  await configureSwitch(bench, offices, 'SW-POSTES', o.switch, r.offices);
  await configureSwitch(bench, servers, 'SW-SERVEURS', s.switch, r.servers);
  const host = (address: string, prefix: number, gateway: string, hostname: string) => staticAddressing(address, prefix, gateway, [gateway], hostname, [DOMAIN]);
  await configureWindowsAddressing(bench, windows, host(s.windows, s.prefix, r.servers, 'SRV-ARPEGE'));
  await configureWindowsAddressing(bench, admin, host(o.admin, o.prefix, r.offices, 'PC-ADMIN'));
  await configureWindowsAddressing(bench, accounting, host(o.accounting, o.prefix, r.offices, 'PC-COMPTA'));
  await configureLinuxAddressing(bench, backup, host(s.backup, s.prefix, r.servers, 'srv-sauvegarde'));
  await configureLinuxAddressing(bench, attacker, staticAddressing(i.attacker, i.prefix, r.internet, [], 'pc-pirate'));
  for (const office of [admin, accounting]) await enableOfficeAdministrator(bench, office as WindowsPC);
  await configureArpegeServer(bench, windows);
  return { bench, devices };
}

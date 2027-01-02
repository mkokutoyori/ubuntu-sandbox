import { IPAddress, MACAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import type { Equipment } from '@/network';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { resetForestRegistry } from '@/network/devices/windows/server/ad/forest/Forest';
import { buildConnection } from '@/store/networkStore';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { restoreProductionDefaults } from './productionDefaults';

const MASK = new SubnetMask('255.255.255.0');
const ADMINISTRATOR_PASSWORD = 'Restauration!2026';
const secure = (text: string): string => `(ConvertTo-SecureString "${text}" -AsPlainText -Force)`;
const CREDENTIAL = `$c = New-Object System.Management.Automation.PSCredential("ARPEGE\\Administrator", ${secure(ADMINISTRATOR_PASSWORD)})`;

export const DC1_ADDRESS = '192.168.10.10';
export const DC2_ADDRESS = '192.168.10.11';

export type Typist = (line: string) => Promise<string>;

export function typistOf(device: WindowsPC): Typist {
  const shell = PowerShellSubShell.create(device).subShell;
  return async (line) => (await shell.processLine(line)).output.join('\n');
}

export interface TwoControllers {
  readonly clock: VirtualTimeScheduler;
  readonly dc1: WindowsServer;
  readonly dc2: WindowsServer;
  readonly member: WindowsPC;
  readonly onDc1: Typist;
  readonly onDc2: Typist;
  readonly onMember: Typist;
  reopen(): Promise<Pick<TwoControllers, 'dc1' | 'dc2' | 'onDc1' | 'onDc2'>>;
}

export async function twoDomainControllers(): Promise<TwoControllers> {
  resetCounters();
  MACAddress.resetCounter();
  resetForestRegistry();
  restoreProductionDefaults();
  const clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  const dc1 = new WindowsServer('DC1');
  const dc2 = new WindowsServer('DC2');
  const member = new WindowsPC('windows-pc', 'POSTE1');
  const hub = new GenericSwitch('switch-generic', 'SW1');
  const hosts = [dc1, dc2, member];
  const all: Equipment[] = [...hosts, hub];
  for (const device of all) device.powerOn();
  const connections = hosts.map((host, index) => buildConnection(host, host.getPorts()[0].getName(), hub, hub.getPorts()[index].getName(), 'ethernet')!);
  [DC1_ADDRESS, DC2_ADDRESS, '192.168.10.50'].forEach((address, index) => {
    hosts[index].getPorts()[0].configureIP(new IPAddress(address), MASK);
    hosts[index].setCurrentUser('Administrator');
  });
  const founding = typistOf(dc1);
  await founding(`net user Administrator ${ADMINISTRATOR_PASSWORD}`);
  await founding('Install-WindowsFeature AD-Domain-Services -IncludeManagementTools');
  await founding(`Install-ADDSForest -DomainName arpege.lan -DomainNetbiosName ARPEGE -InstallDns -SafeModeAdministratorPassword ${secure('Dsrm!Secours2026')} -Force`);
  const joining = typistOf(dc2);
  await joining(`Set-DnsClientServerAddress -InterfaceAlias Ethernet -ServerAddresses ${DC1_ADDRESS}`);
  await joining('Install-WindowsFeature AD-Domain-Services -IncludeManagementTools');
  await joining(CREDENTIAL);
  await joining(`Install-ADDSDomainController -DomainName arpege.lan -Credential $c -InstallDns -SafeModeAdministratorPassword ${secure('Dsrm!Secours2026')} -Force`);
  const onMember = typistOf(member);
  await onMember(`Set-DnsClientServerAddress -InterfaceAlias Ethernet -ServerAddresses ${DC1_ADDRESS},${DC2_ADDRESS}`);
  clock.advance(60_000);
  return {
    clock, dc1, dc2, member, onDc1: typistOf(dc1), onDc2: typistOf(dc2), onMember,
    reopen: async () => {
      const json = exportTopology('lab', new Map(all.map((device) => [device.getId(), device])), connections);
      const back = await importTopology(JSON.parse(JSON.stringify(json)));
      const named = new Map([...back.deviceInstances.values()].map((device) => [device.getName(), device]));
      const [first, second] = ['DC1', 'DC2'].map((name) => named.get(name) as WindowsServer);
      for (const server of [first, second]) server.setCurrentUser('Administrator');
      return { dc1: first, dc2: second, onDc1: typistOf(first), onDc2: typistOf(second) };
    },
  };
}

async function whileTimePasses<T>(clock: VirtualTimeScheduler, work: Promise<T>): Promise<T> {
  let settled = false;
  const finished = work.finally(() => { settled = true; });
  while (!settled) {
    await new Promise((resume) => setImmediate(resume));
    if (!settled) clock.advance(100);
  }
  return finished;
}

export async function joinMember(lab: TwoControllers): Promise<string> {
  await lab.onMember(CREDENTIAL);
  const answer = await whileTimePasses(lab.clock, lab.onMember('Add-Computer -DomainName arpege.lan -Credential $c -Force'));
  lab.clock.advance(60_000);
  return answer;
}

export const newUser = (name: string, password: string): string => `New-ADUser ${name} -AccountPassword ${secure(password)} -Enabled $true`;

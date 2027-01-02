/**
 * A Windows machine is delivered without OpenSSH Server, client or server edition; an administrator installs it.
 *
 * Measured before the change: every machine answered on port 22, with sshd running, the inbound rule and
 * sshd.exe on the disk, whatever its edition.
 *
 * Authority: learn.microsoft.com, windows-server/administration/openssh/openssh_install_firstuse (the server is
 * an optional feature, added with Add-WindowsCapability, installed with its OpenSSH-Server-In-TCP rule;
 * "Beginning with Windows Server 2025, OpenSSH is now installed by default"). The simulated server is a
 * Windows Server 2022.
 *
 * A saved topology describes the difference with a machine that has the server, as every file written so far
 * does: a file that says nothing means installed, a new file names the absent capability.
 *
 * Discrimination: with a server in every image, 5 of 10 fail (both deliveries, both new files, the export of an
 * installed server left stopped); with a server in the server edition only, as before this case was added, 2 of 10
 * (delivery and new file of the server edition). Pass either way: the two WITNESSES, the old file (compatibility
 * kept) and the two installations by hand (the server was already there).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPABILITY = 'OpenSSH.Server~~~~0.0.1.0';
const ADDRESS = new IPAddress('10.0.0.1');
const MASK = new SubnetMask('255.255.255.0');

const SAVED_BEFORE_THE_CHANGE = `{"version":1,"projectName":"ancien","exportedAt":"2026-12-01T08:00:00.000Z","devices":[
  {"id":"pc-1","type":"windows-pc","name":"PC-ANCIEN","hostname":"PC-ANCIEN","x":0,"y":0,"isPoweredOn":true,"interfaces":[]},
  {"id":"srv-1","type":"windows-server","name":"SRV-ANCIEN","hostname":"SRV-ANCIEN","x":0,"y":0,"isPoweredOn":true,"interfaces":[]},
  {"id":"pc-2","type":"windows-pc","name":"PC-SANS","hostname":"PC-SANS","x":0,"y":0,"isPoweredOn":true,"interfaces":[],
   "windowsCapabilities":{"added":[],"removed":["OpenSSH.Server~~~~0.0.1.0"]}}],"connections":[]}`;

const console_ = (machine: WindowsPC) => {
  const { subShell } = PowerShellSubShell.create(machine);
  return async (line: string): Promise<string> => (await subShell.processLine(line)).output.join('\n').trim();
};

const reopen = async (saved: TopologyExport): Promise<Map<string, WindowsPC>> => {
  const { deviceInstances } = await importTopology(JSON.parse(JSON.stringify(saved)));
  return new Map([...deviceInstances.values()].map((device) => [device.getName(), device as WindowsPC]));
};

const facts = (machine: WindowsPC) => ({
  service: machine.getServiceManager().getService('sshd')?.state ?? 'absent',
  startType: machine.getServiceManager().getService('sshd')?.startType ?? 'absent',
  rule: machine.firewallRules.has('openssh-server-in-tcp'),
  program: machine.getFileSystem().exists('C:\\Windows\\System32\\OpenSSH\\sshd.exe'),
  configuration: machine.getFileSystem().exists('C:\\ProgramData\\ssh\\sshd_config'),
});

const journalOf = (machine: WindowsPC): string[] => ['System', 'Security', 'OpenSSH/Operational']
  .flatMap((log) => machine.eventLog.getEntriesStructured(log) ?? []).map((entry) => entry.message).filter((message) => /sshd|OpenSSH/i.test(message));

const ABSENT = { service: 'absent', startType: 'absent', rule: false, program: false, configuration: false };
const DELIVERED = { service: 'Running', startType: 'Automatic', rule: true, program: true, configuration: true };

function cabled(machine: WindowsPC): { machine: WindowsPC; peer: LinuxPC } {
  const peer = new LinuxPC('linux-pc', 'PEER', 0, 0);
  for (const device of [machine, peer]) device.powerOn();
  new Cable('link').connect(machine.getPorts()[0], peer.getPort('eth0')!);
  machine.configureInterface(machine.getPorts()[0].getName(), ADDRESS, MASK);
  peer.configureInterface('eth0', new IPAddress('10.0.0.2'), MASK);
  machine.setCurrentUser('Administrator');
  return { machine, peer };
}

const EDITIONS = [
  { edition: 'client', build: (name: string): WindowsPC => new WindowsPC('windows-pc', name, 0, 0) },
  { edition: 'server', build: (name: string): WindowsPC => new WindowsServer(name, 0, 0) },
];

describe('OpenSSH Server on a Windows machine', () => {
  beforeEach(restoreProductionDefaults);

  it.each(EDITIONS)('is not on the $edition edition as delivered', async ({ build }) => {
    const { machine, peer } = cabled(build('HOST'));
    expect(facts(machine)).toEqual(ABSENT);
    expect(peer.tcpConnectOutcome(ADDRESS, 22)).not.toBe('open');
    const ps = console_(machine);
    expect(await ps(`(Get-WindowsCapability -Online -Name ${CAPABILITY}).State`)).toBe('NotPresent');
    expect(await ps('Get-Process sshd')).toContain("Cannot find a process with the name \"sshd\"");
    expect(journalOf(machine)).toEqual([]);
    expect(await ps('Test-Path HKLM:\\SYSTEM\\CurrentControlSet\\Services\\sshd')).toBe('False');
  });

  it.each(EDITIONS)('WITNESS: the client programs are on the $edition edition, whose other ports answer', ({ build }) => {
    const { machine, peer } = cabled(build('HOST'));
    expect(machine.getFileSystem().exists('C:\\Windows\\System32\\OpenSSH\\ssh.exe')).toBe(true);
    expect(peer.tcpConnectOutcome(ADDRESS, 445)).toBe('open');
  });

  it.each(EDITIONS)('is installed by an administrator on the $edition edition, then lets a session in over the wire', async ({ build }) => {
    const { machine, peer } = cabled(build('HOST'));
    const ps = console_(machine);
    await ps(`Add-WindowsCapability -Online -Name ${CAPABILITY}`);
    await ps('Set-Service sshd -StartupType Automatic');
    await ps('Start-Service sshd');
    expect(facts(machine)).toEqual(DELIVERED);
    expect(peer.tcpConnectOutcome(ADDRESS, 22)).toBe('open');
    expect(await peer.executeCommand('sshpass -p user ssh -o StrictHostKeyChecking=no User@10.0.0.1 hostname')).toMatch(/^HOST$/im);
  });

  it('is still there in a file saved before the change, and absent when that file says so', async () => {
    const reopened = await reopen(JSON.parse(SAVED_BEFORE_THE_CHANGE));
    for (const name of ['PC-ANCIEN', 'SRV-ANCIEN']) {
      expect(facts(reopened.get(name)!)).toEqual(DELIVERED);
      expect(cabled(reopened.get(name)!).peer.tcpConnectOutcome(ADDRESS, 22)).toBe('open');
    }
    expect(reopened.get('PC-SANS')!.getServiceManager().getService('sshd')).toBeUndefined();
  });

  it.each(EDITIONS)('is named by a new file when absent from the $edition edition, and the absence survives', async ({ build }) => {
    const host = build('HOST');
    const saved = exportTopology('lab', new Map([[host.getId(), host]]), []);
    expect(saved.devices[0].windowsCapabilities).toEqual({ added: [], removed: [CAPABILITY] });
    const reopened = (await reopen(saved)).get('HOST')!;
    expect(facts(reopened)).toEqual(ABSENT);
    expect(exportTopology('lab', new Map([[reopened.getId(), reopened]]), []).devices[0].windowsServices).toEqual(saved.devices[0].windowsServices);
  });

  it('survives an export once installed, running and automatic, or stopped and manual', async () => {
    const running = new WindowsPC('windows-pc', 'RUN', 0, 0);
    const idle = new WindowsPC('windows-pc', 'IDLE', 0, 0);
    for (const machine of [running, idle]) {
      machine.powerOn();
      machine.setCurrentUser('Administrator');
      await console_(machine)(`Add-WindowsCapability -Online -Name ${CAPABILITY}`);
    }
    const ps = console_(running);
    await ps('Set-Service sshd -StartupType Automatic');
    await ps('Start-Service sshd');
    const reopened = await reopen(exportTopology('lab', new Map([[running.getId(), running], [idle.getId(), idle]]), []));
    expect(facts(reopened.get('RUN')!)).toEqual(DELIVERED);
    expect(facts(reopened.get('IDLE')!)).toMatchObject({ service: 'Stopped', startType: 'Manual', rule: true, program: true });
  });
});

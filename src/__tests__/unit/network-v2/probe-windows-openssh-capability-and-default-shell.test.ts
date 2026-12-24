/**
 * OpenSSH on Windows is a capability, with its firewall rule, its registry key and its default shell.
 *
 * Measured before the change: Get-WindowsCapability -Name OpenSSH* answered nothing, Add-WindowsCapability
 * refused OpenSSH.Server, no OpenSSH-Server-In-TCP rule existed, HKLM:\SOFTWARE\OpenSSH was absent and the
 * DefaultShell value was read by nothing.
 *
 * Authorities: learn.microsoft.com, openssh_install_firstuse (capability names, Name/State list, output of
 * Add-WindowsCapability, firewall rule) and openssh-server-configuration (DefaultShell); features-on-demand
 * page (descriptions); Win32-OpenSSH 8.6, win32compat/pwd.c (DefaultShell), wmain_sshd.c (registry key
 * created by sshd) and auth.c ("not allowed because shell ... does not exist"); Win32 message 740.
 *
 * Discrimination (git stash of the source files): 9 of 11 fail without the change; the two WITNESS cases pass
 * either way (port 22 open on a machine as shipped, and cmd as the shell of a remote command).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { exportTopology, importTopology } from '@/store/topologySerializer';

const SERVER = 'OpenSSH.Server~~~~0.0.1.0';
const PEER = new IPAddress('10.0.0.1');

describe('OpenSSH for Windows', () => {
  let server: WindowsServer;
  let client: LinuxPC;
  let ps: (line: string) => Promise<string>;
  const console_ = (machine: WindowsPC) => {
    const { subShell } = PowerShellSubShell.create(machine);
    return async (line: string): Promise<string> => (await subShell.processLine(line)).output.join('\n').trim();
  };
  const ssh = (command: string): Promise<string> =>
    client.executeCommand(`sshpass -p admin ssh -o StrictHostKeyChecking=no Administrator@10.0.0.1 ${command}`);

  beforeEach(async () => {
    server = new WindowsServer('SRV', 0, 0);
    client = new LinuxPC('linux-pc', 'PC', 0, 0);
    server.powerOn();
    client.powerOn();
    new Cable('link').connect(server.getPort('eth0')!, client.getPort('eth0')!);
    server.configureInterface('eth0', PEER, new SubnetMask('255.255.255.0'));
    client.configureInterface('eth0', new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
    server.setCurrentUser('Administrator');
    ps = console_(server);
  });

  it('lists both capabilities, name and state only', async () => {
    const listed = await ps('Get-WindowsCapability -Online | Where-Object Name -like "OpenSSH*"');
    expect(listed).toBe([
      'Name  : OpenSSH.Client~~~~0.0.1.0', 'State : Installed', '',
      'Name  : OpenSSH.Server~~~~0.0.1.0', 'State : Installed',
    ].join('\n'));
  });

  it('ships the firewall rule and the registry key with the server', async () => {
    expect(await ps('(Get-NetFirewallRule -Name *ssh*).DisplayName')).toBe('OpenSSH Server (sshd)');
    expect(await ps('(Get-NetFirewallRule -Name OpenSSH-Server-In-TCP | Get-NetFirewallPortFilter).LocalPort')).toBe('22');
    expect(await ps('Test-Path HKLM:\\SOFTWARE\\OpenSSH')).toBe('True');
  });

  it('WITNESS: a machine with the server answers on port 22', async () => {
    expect(client.tcpConnectOutcome(PEER, 22)).toBe('open');
  });

  it('takes the service, the program, the rule and the port away', async () => {
    await ps(`Remove-WindowsCapability -Online -Name ${SERVER}`);
    expect(await ps(`(Get-WindowsCapability -Online -Name ${SERVER}).State`)).toBe('NotPresent');
    expect(await ps('Get-Service sshd')).toContain("Cannot find any service with service name 'sshd'");
    expect(await ps('Test-Path C:\\Windows\\System32\\OpenSSH\\sshd.exe')).toBe('False');
    expect(await ps('Test-Path C:\\Windows\\System32\\OpenSSH\\ssh.exe')).toBe('True');
    expect(await ps('Get-NetFirewallRule -Name *ssh*')).toBe('');
    expect(client.tcpConnectOutcome(PEER, 22)).toBe('timeout');
  });

  it('installs the server stopped and manual, with its rule', async () => {
    await ps(`Remove-WindowsCapability -Online -Name ${SERVER}`);
    const added = await ps(`Add-WindowsCapability -Online -Name ${SERVER}`);
    expect(added).toMatch(/^Path {10}:\s*\nOnline {8}: True\nRestartNeeded : False$/);
    expect(await ps('Get-Service sshd | ForEach-Object { "$($_.Status) $($_.StartType)" }')).toBe('Stopped Manual');
    expect(client.tcpConnectOutcome(PEER, 22)).toBe('timeout');
    await ps('Start-Service sshd');
    expect(client.tcpConnectOutcome(PEER, 22)).toBe('open');
    expect(await ps('(Get-NetFirewallRule -Name OpenSSH-Server-In-TCP).Enabled')).toBe('True');
  });

  it('refuses the change without elevation', async () => {
    const workstation = new WindowsPC('windows-pc', 'DESK', 0, 0);
    workstation.powerOn();
    expect(await console_(workstation)(`Remove-WindowsCapability -Online -Name ${SERVER}`))
      .toContain('The requested operation requires elevation.');
    expect(workstation.getServiceManager().getService('sshd')).toBeDefined();
  });

  it('keeps an absent server absent through an export and an import', async () => {
    await ps(`Remove-WindowsCapability -Online -Name ${SERVER}`);
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), [])));
    const { deviceInstances } = await importTopology(saved);
    const reopened = [...deviceInstances.values()][0] as WindowsServer;
    expect(reopened.getServiceManager().getService('sshd')).toBeUndefined();
    expect(reopened.firewallRules.has('openssh-server-in-tcp')).toBe(false);
  });

  it('WITNESS: a remote command runs in cmd by default', async () => {
    expect(await ssh("'ver'")).toContain('Microsoft Windows [Version');
  });

  it('runs a remote command in the DefaultShell of the registry', async () => {
    await ps('New-ItemProperty -Path HKLM:\\SOFTWARE\\OpenSSH -Name DefaultShell -Value C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe -PropertyType String -Force');
    expect((await ssh("'(Get-Service sshd).Status'")).trim()).toMatch(/Running$/);
  });

  it('opens the interactive session in the DefaultShell', async () => {
    await ps('New-ItemProperty -Path HKLM:\\SOFTWARE\\OpenSSH -Name DefaultShell -Value "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -PropertyType String -Force');
    const shell = server.getSshServerContext().getShell({ username: 'Administrator', uid: 0, gid: 0, home: 'C:\\Users\\Administrator' } as never, '/');
    expect(shell.getPrompt?.()).toMatch(/^PS C:\\Users\\Administrator> ?$/);
  });

  it('lets nobody in when the DefaultShell does not exist', async () => {
    await ps('New-ItemProperty -Path HKLM:\\SOFTWARE\\OpenSSH -Name DefaultShell -Value C:\\zorglub\\bash.exe -PropertyType String -Force');
    expect(await ssh('hostname')).toContain('Permission denied');
    expect(await ps('(Get-WinEvent -LogName OpenSSH/Operational).Message'))
      .toContain('User Administrator not allowed because shell c:\\zorglub\\bash.exe does not exist');
  });
});

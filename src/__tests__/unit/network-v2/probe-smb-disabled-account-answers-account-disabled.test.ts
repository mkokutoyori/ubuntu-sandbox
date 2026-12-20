/**
 * A Windows server refused an SMB session to a disabled account with STATUS_LOGON_FAILURE while its own Security log recorded the
 * same attempt as event 4625 with Status 0xC0000072 ("Account currently disabled."): two views of one logon disagreed. Measured in the
 * Windows Server book lab after `Disable-LocalUser -Name paul`: `smbclient //SRV-ARPEGE/Compta -U paul%…` printed
 * `session setup failed: NT_STATUS_LOGON_FAILURE`, `Get-WinEvent` the 0xC0000072 status.
 *
 * Now the server derives the wire status from the cause it audits, once: disabled -> STATUS_ACCOUNT_DISABLED (NTSTATUS 0xC0000072,
 * the status the 4625 template already printed), locked -> STATUS_ACCOUNT_LOCKED_OUT, a missing logon right ->
 * STATUS_LOGON_TYPE_NOT_GRANTED, anything else STATUS_LOGON_FAILURE. A Windows client maps it to Win32 error 1331
 * (ERROR_ACCOUNT_DISABLED, the text of the Win32Messages catalogue), smbclient prints the NT status name.
 *
 * Discriminated with `git stash push -- src/network`: 2 of 4 cases fail before the change. Passing either way: the Security log
 * already recorded 0xC0000072 (witness that the lab disables the account), and a wrong password for an enabled account still answers
 * NT_STATUS_LOGON_FAILURE (non-regression).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

const PAUL_PASSWORD = 'Le-chat-de-Marie-dort!';

async function lab() {
  const server = new WindowsServer('SRV1');
  const client = new LinuxPC('linux-pc', 'CLIENT');
  const workstation = new WindowsPC('windows-pc', 'POSTE');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  new Cable('c1').connect(server.getPorts()[0], sw.getPorts()[0]);
  new Cable('c2').connect(client.getPorts()[0], sw.getPorts()[1]);
  new Cable('c3').connect(workstation.getPorts()[0], sw.getPorts()[2]);
  const mask = new SubnetMask('255.255.255.0');
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.10'), mask);
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.30'), mask);
  workstation.getPorts()[0].configureIP(new IPAddress('10.0.0.40'), mask);
  server.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(server).subShell;
  const ps = async (line: string) => (await shell.processLine(line)).output.join('\n');
  const workstationShell = PowerShellSubShell.create(workstation).subShell;
  const station = async (line: string) => (await workstationShell.processLine(line)).output.join('\n');
  await ps(`New-LocalUser -Name paul -Password (ConvertTo-SecureString "${PAUL_PASSWORD}" -AsPlainText -Force)`);
  await ps('New-Item -ItemType Directory -Path C:\\Compta');
  await ps('Set-Content C:\\Compta\\clients.csv "id;client"');
  await ps('New-SmbShare -Name Compta -Path C:\\Compta -ChangeAccess paul');
  await ps('Disable-LocalUser -Name paul');
  const smbclient = (user: string, password: string) =>
    client.executeCommand(`smbclient //10.0.0.10/Compta -U '${user}%${password}' -c ls`);
  return { ps, station, smbclient };
}

describe('a disabled account is refused as disabled, on the wire as in the Security log', () => {
  it('smbclient prints NT_STATUS_ACCOUNT_DISABLED', async () => {
    const { smbclient } = await lab();
    expect(await smbclient('paul', PAUL_PASSWORD)).toBe('session setup failed: NT_STATUS_ACCOUNT_DISABLED');
  });

  it('net use on a Windows client answers system error 1331', async () => {
    const { station } = await lab();
    const out = await station(`net use \\\\10.0.0.10\\Compta /user:SRV1\\paul ${PAUL_PASSWORD}`);
    expect(out).toContain('System error 1331 has occurred.');
    expect(out).toContain("This user can't sign in because this account is currently disabled.");
  });

  it('passes either way: the Security log records the attempt with status 0xC0000072', async () => {
    const { smbclient, ps } = await lab();
    await smbclient('paul', PAUL_PASSWORD);
    const message = await ps("(Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625} -MaxEvents 1).Message");
    expect(message).toMatch(/Failure Reason:\s+Account currently disabled\./);
    expect(message).toMatch(/Status:\s+0xC0000072/);
  });

  it('passes either way: a wrong password for an enabled account still answers NT_STATUS_LOGON_FAILURE', async () => {
    const { smbclient, ps } = await lab();
    await ps('Enable-LocalUser -Name paul');
    expect(await smbclient('paul', 'mauvais')).toBe('session setup failed: NT_STATUS_LOGON_FAILURE');
  });
});

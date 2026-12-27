/*
 * Suspend-Service and Resume-Service refuse with the errors of Service.cs and
 * ServiceResources.resx (PowerShell v7.6.0), the cause coming from Strings.resx
 * of System.ServiceProcess.ServiceController (dotnet/runtime v10.0.0). Which
 * control is refused comes from Microsoft Learn, ControlService: 1062 for a
 * stopped service, 1052 for a service that does not take the control; a
 * running service that accepts pause and continue takes both.
 * The records of the CDXML modules are CimInstance, those of ActiveDirectory
 * carry the type of the Outputs section of their page.
 * ssh-keygen and ssh-add read and write under the NTFS rights of the account.
 *
 * DISCRIMINATION: read against f7d7118d9, not run on it: every case falls but
 * the witnesses "pauses and resumes" and "writes in the profile".
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetCounters } from '@/network/core/types';

beforeEach(() => { resetCounters(); });

function shell(): (line: string) => Promise<string> {
  const server = new WindowsServer('SRV');
  server.setCurrentUser('Administrator');
  const { subShell } = PowerShellSubShell.create(server);
  return async (line) => (await subShell.processLine(line)).output.join('\n').trim();
}

describe('pausing a service', () => {
  it('pauses and resumes a service that accepts it', async () => {
    const run = shell();
    expect(await run('Suspend-Service Spooler')).toBe('');
    expect(await run('(Get-Service Spooler).Status')).toBe('Paused');
    expect(await run('Resume-Service Spooler')).toBe('');
    expect(await run('(Get-Service Spooler).Status')).toBe('Running');
    expect(await run('Resume-Service Spooler')).toBe('');
  });

  it('refuses a service that does not support it with both errors', async () => {
    const lines = (await shell()('Suspend-Service Dhcp')).split('\n');
    expect(lines).toContain("Suspend-Service: Service 'DHCP Client (Dhcp)' cannot be suspended because the service does not support being suspended or resumed.");
    expect(lines).toContain("Suspend-Service: Service 'DHCP Client (Dhcp)' cannot be suspended due to the following error: Cannot pause 'Dhcp' service on computer '.'.");
  });

  it('refuses a stopped service because it is not running', async () => {
    const run = shell();
    await run('Stop-Service Spooler');
    expect(await run('Resume-Service Spooler')).toContain("Service 'Print Spooler (Spooler)' cannot be resumed because it is not currently running.");
    expect(await run('sc.exe pause Spooler')).toMatch(/\[SC\] ControlService FAILED 1062:\s+The service has not been started\./);
  });
});

describe('the type of what a cmdlet returns', () => {
  it('is CimInstance for the modules built on CIM', async () => {
    const run = shell();
    for (const command of ['Get-NetIPAddress', 'Get-SmbShare', 'Get-CimInstance Win32_OperatingSystem']) {
      expect(await run(`(@(${command})[0]).GetType().FullName`)).toBe('Microsoft.Management.Infrastructure.CimInstance');
    }
  });
});

describe('ssh-keygen under NTFS', () => {
  function standardUser(): WindowsPC {
    return new WindowsPC('windows-pc', 'PC1');
  }

  it('a standard user cannot write a key at the root of C:', async () => {
    const pc = standardUser();
    expect(await pc.executeCommand('ssh-keygen -t ed25519 -N "" -f C:\\cle')).toContain('Permission denied');
    expect(pc.getFileSystem().exists('C:\\cle')).toBe(false);
  });

  it('nor read the private key of the host', async () => {
    const pc = standardUser();
    expect(await pc.executeCommand('ssh-keygen -y -f C:\\ProgramData\\ssh\\ssh_host_ed25519_key')).not.toContain('ssh-ed25519');
  });

  it('writes in the profile', async () => {
    const pc = standardUser();
    await pc.executeCommand('ssh-keygen -t ed25519 -N "" -f C:\\Users\\User\\cle');
    expect(pc.getFileSystem().exists('C:\\Users\\User\\cle')).toBe(true);
  });
});

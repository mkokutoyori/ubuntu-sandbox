/**
 * Start-Service, Stop-Service and Restart-Service report a refused control
 * the way PowerShell 7.6 does: a non-terminating ServiceCommandException
 * rendered `Cmdlet: message`, never a line of sc.exe text written to the
 * output stream, and nothing at all for the cases PowerShell ignores.
 *
 * AUTHORITIES: PowerShell v7.6.0
 * src/Microsoft.PowerShell.Commands.Management/commands/management/Service.cs
 * (WriteNonTerminatingError formats `{1} ({0})` with the inner exception's
 * message; DoStopService reads DependentServices before Stop() and refuses
 * without -Force when one is not stopped; Stop() ignores
 * ERROR_SERVICE_NOT_ACTIVE, Start() ignores ERROR_SERVICE_ALREADY_RUNNING;
 * Restart-Service starts only what DoStopService stopped) and
 * resources/ServiceResources.resx (CouldNotStopService, CouldNotStartService,
 * ServiceHasDependentServices, NoServiceFoundForGivenName, which
 * MatchingServicesByServiceName writes only for a name without wildcard
 * characters). The inner
 * messages come from dotnet/runtime v10.0.0 (the SDK PowerShell 7.6 builds
 * with), System.ServiceProcess.ServiceController: GetServiceHandle throws
 * SR.OpenService "Cannot open '{0}' service on computer '{1}'." when
 * OpenService is denied, Start() SR.CannotStart "Cannot start service '{0}'
 * on computer '{1}'.", Stop() SR.StopService "Cannot stop '{0}' service on
 * computer '{1}'."; the machine name of a local controller is ".".
 *
 * MEASURED BEFORE THE FIX (git stash of src/network and src/powershell):
 * 9 of the 11 cases fall. A standard user's Stop-Service printed "Access is
 * denied." as output; an unknown name printed "The specified service does
 * not exist. [SC] OpenService FAILED 1060."; stopping a stopped service
 * printed "The service has not been started." and starting a running one
 * "An instance of the service is already running."; a disabled service, a
 * service with running dependents and a service that refuses the stop
 * control each printed the service manager's own sentence; and a wildcard
 * that matched nothing was reported as a name not found.
 * Pass either way: the WITNESS (an administrator stops and starts the
 * spooler, silently) and the NON-REGRESSION that a refused stop leaves the
 * service running.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

let pc: WindowsPC;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear();
  pc = new WindowsPC('windows-pc', 'PC');
  pc.powerOn();
});

async function as(user: string, line: string): Promise<string> {
  pc.setCurrentUser(user);
  const shell = PowerShellSubShell.create(pc).subShell;
  return (await shell.processLine(line)).output.join('\n').trim();
}

const status = (name: string): Promise<string> => as('Administrator', `(Get-Service ${name}).Status`);

describe('an administrator controls a service silently', () => {
  it('WITNESS: Stop-Service then Start-Service print nothing and move the state', async () => {
    expect(await as('Administrator', 'Stop-Service Spooler')).toBe('');
    expect(await status('Spooler')).toBe('Stopped');
    expect(await as('Administrator', 'Start-Service Spooler')).toBe('');
    expect(await status('Spooler')).toBe('Running');
  });

  it('stopping a stopped service and starting a running one are not errors', async () => {
    expect(await as('Administrator', 'Start-Service Spooler')).toBe('');
    await as('Administrator', 'Stop-Service Spooler');
    expect(await as('Administrator', 'Stop-Service Spooler')).toBe('');
  });
});

describe('a standard user is refused by the service control manager', () => {
  it('Stop-Service names the service and the OpenService failure', async () => {
    expect(await as('User', 'Stop-Service Spooler')).toBe(
      "Stop-Service: Service 'Print Spooler (Spooler)' cannot be stopped due to the following error: Cannot open 'Spooler' service on computer '.'.");
  });

  it('NON-REGRESSION: the refused stop leaves the service running', async () => {
    await as('User', 'Stop-Service Spooler');
    expect(await status('Spooler')).toBe('Running');
  });

  it('Start-Service is refused in its own words', async () => {
    await as('Administrator', 'Stop-Service Spooler');
    expect(await as('User', 'Start-Service Spooler')).toBe(
      "Start-Service: Service 'Print Spooler (Spooler)' cannot be started due to the following error: Cannot open 'Spooler' service on computer '.'.");
    expect(await status('Spooler')).toBe('Stopped');
  });

  it('Restart-Service stops at the refused stop and does not try to start', async () => {
    expect(await as('User', 'Restart-Service Spooler')).toBe(
      "Restart-Service: Service 'Print Spooler (Spooler)' cannot be stopped due to the following error: Cannot open 'Spooler' service on computer '.'.");
  });
});

describe('the other refusals', () => {
  it('an unknown name is not found', async () => {
    expect(await as('Administrator', 'Stop-Service NoSuchService')).toBe(
      "Stop-Service: Cannot find any service with service name 'NoSuchService'.");
  });

  it('a wildcard that matches nothing is not an error', async () => {
    expect(await as('Administrator', 'Get-Service NoSuch*')).toBe('');
    expect(await as('Administrator', 'Stop-Service NoSuch*')).toBe('');
  });

  it('a disabled service cannot be started', async () => {
    await as('Administrator', 'Stop-Service Spooler');
    await as('Administrator', 'Set-Service Spooler -StartupType Disabled');
    expect(await as('Administrator', 'Start-Service Spooler')).toBe(
      "Start-Service: Service 'Print Spooler (Spooler)' cannot be started due to the following error: Cannot start service 'Spooler' on computer '.'.");
  });

  it('a service with running dependents needs -Force, even for a standard user', async () => {
    const message = "Stop-Service: Cannot stop service 'Remote Procedure Call (RPC) (RpcSs)' because it has dependent services. It can only be stopped if the Force flag is set.";
    expect(await as('Administrator', 'Stop-Service RpcSs')).toBe(message);
    expect(await as('User', 'Stop-Service RpcSs')).toBe(message);
  });

  it('a service that does not accept the stop control is refused by Stop()', async () => {
    expect(await as('Administrator', 'Stop-Service winlogon')).toBe(
      "Stop-Service: Service 'Windows Logon Application (winlogon)' cannot be stopped due to the following error: Cannot stop 'winlogon' service on computer '.'.");
  });
});

/**
 * Measured on the user's own lab: the local Administrator of a client that
 * never logged on to the domain was let in by the domain controller, because
 * the controller tried the local accounts it held before its promotion ahead
 * of its directory. A name the directory holds is checked by the directory only.
 *
 * DISCRIMINATION against the parent tree: 3 of the 5 cases fall (the two old
 * passwords and the session identity). The two others pass either way: they
 * are the witnesses that the lab reaches both services with the domain password.
 */
import { describe, it, expect } from 'vitest';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { trustEveryRemoteHost } from '@/__tests__/support/remotingClient';

const DOMAIN_PASSWORD = 'Directory-Only-42!';
const OLD_LOCAL_PASSWORD = 'Before-Promotion-7!';
const DC = '192.168.40.10';

async function powershell(device: WindowsPC, line: string): Promise<string> {
  return (await PowerShellSubShell.create(device).subShell.processLine(line)).output.join('\n');
}

async function lab(): Promise<WindowsPC> {
  const controller = new WindowsServer('DC1');
  const client = new WindowsPC('windows-pc', 'CLIENT1');
  new Cable('c').connect(controller.getPorts()[0], client.getPorts()[0]);
  const mask = new SubnetMask('255.255.255.0');
  controller.getPorts()[0].configureIP(new IPAddress(DC), mask);
  client.getPorts()[0].configureIP(new IPAddress('192.168.40.30'), mask);
  controller.setCurrentUser('Administrator');
  await controller.executeCommand(`net user Administrator ${OLD_LOCAL_PASSWORD}`);
  await powershell(controller, 'Install-WindowsFeature AD-Domain-Services');
  await powershell(controller, `Install-ADDSForest -DomainName lab.local -SafeModeAdministratorPassword (ConvertTo-SecureString "${DOMAIN_PASSWORD}" -AsPlainText -Force) -Force`);
  client.setCurrentUser('Administrator');
  await client.executeCommand(`net user Administrator ${OLD_LOCAL_PASSWORD}`);
  client.addHostsEntry(DC, 'DC1');
  trustEveryRemoteHost(client);
  return client;
}

const remoteName = (credential: string, computer = DC): string =>
  `Invoke-Command -ComputerName ${computer} ${credential} -ScriptBlock { $env:COMPUTERNAME }`;
const credential = (password: string): string =>
  `-Credential (New-Object System.Management.Automation.PSCredential("Administrator", (ConvertTo-SecureString "${password}" -AsPlainText -Force)))`;

describe('a domain controller authenticates against its directory', () => {
  it('WinRM accepts the domain password', async () => {
    expect(await powershell(await lab(), remoteName(credential(DOMAIN_PASSWORD)))).toContain('DC1');
  });

  it('WinRM refuses the password the machine had before its promotion', async () => {
    const out = await powershell(await lab(), remoteName(credential(OLD_LOCAL_PASSWORD)));
    expect(out).not.toMatch(/^DC1$/m);
    expect(out).toMatch(/user name or password is incorrect/i);
  });

  it('WinRM denies the session of a local account that holds the same password', async () => {
    const out = await powershell(await lab(), remoteName('', 'DC1'));
    expect(out).not.toMatch(/^DC1$/m);
    expect(out).toMatch(/Access is denied/);
  });

  it('SMB accepts the domain password', async () => {
    expect(await (await lab()).executeCommand(`net use \\\\${DC}\\C$ ${DOMAIN_PASSWORD} /user:Administrator`)).toMatch(/completed successfully/);
  });

  it('SMB refuses the password the machine had before its promotion', async () => {
    expect(await (await lab()).executeCommand(`net use \\\\${DC}\\C$ ${OLD_LOCAL_PASSWORD} /user:Administrator`)).not.toMatch(/completed successfully/);
  });
});

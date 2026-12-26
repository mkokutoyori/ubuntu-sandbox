/**
 * Probe: WinRM over HTTPS names each fault of the server certificate: an unknown authority, a wrong name, a date outside its validity.
 *
 * References (rule 8): the expired wording is the one Enter-PSSession printed when a certificate lapsed (foxdeploy.com, "WinRM and HTTPs - What
 * happens when certs die"). Win32 error 12037 ERROR_WINHTTP_SECURE_CERT_DATE_INVALID (learn.microsoft.com, WinHTTP error messages) is the single
 * code for "not within its validity period", so a certificate that is not valid yet gets the same sentence; that step is deduced, no capture of a
 * future certificate was found. wsman.h documents WSMAN_OPTION_SKIP_CA_CHECK and SKIP_CN_CHECK only: no option covers the date. The order of the
 * sentences follows the WinHTTP flags (CA 0x8, CN 0x10, DATE 0x20), also deduced.
 *
 * Measured before the change: a trusted certificate outside its validity was "signed by an unknown certificate authority", and -SkipCACheck
 * accepted it.
 *
 * Discrimination: against the base, 4 of 6 cases fall. The WITNESS cases pass either way: the valid trusted certificate opens the session, the
 * untrusted one is refused for its authority only.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress, IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

const EXPIRED = 'The SSL certificate is expired.';
const UNKNOWN_CA = 'The SSL certificate is signed by an unknown certificate authority.';
const WRONG_NAME = 'The SSL certificate contains a common name (CN) that does not match the hostname.';
const SKIP = '-SessionOption (New-PSSessionOption -SkipCACheck -SkipCNCheck)';

const session = (host: string, extra = ''): string =>
  `$c = New-Object System.Management.Automation.PSCredential('SRV\\Administrator', (ConvertTo-SecureString 'P@ssw0rd!' -AsPlainText -Force)); `
  + `Invoke-Command -ComputerName ${host} -UseSSL -Credential $c ${extra} -ScriptBlock { hostname }`;

let client: WindowsPC;
let trust: () => void;
let ask: (line: string) => Promise<string>;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  const server = new WindowsServer('SRV');
  client = new WindowsPC('windows-pc', 'CLI', 0, 0);
  server.powerOn(); client.powerOn();
  new Cable('c').connect(server.getPorts()[0], client.getPorts()[0]);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  client.addHostsEntry('10.0.0.2', 'srv.lab');
  client.addHostsEntry('10.0.0.2', 'other.lab');
  server.setCurrentUser('Administrator'); client.setCurrentUser('Administrator');
  await server.executeCommand('net user Administrator P@ssw0rd!');
  const serverShell = PowerShellSubShell.create(server).subShell;
  const clientShell = PowerShellSubShell.create(client).subShell;
  await serverShell.processLine('winrm quickconfig');
  const thumbprint = (await serverShell.processLine('(New-SelfSignedCertificate -DnsName srv.lab).Thumbprint')).output.join('').trim();
  await server.executeCommand(`winrm create winrm/config/Listener?Address=*+Transport=HTTPS @{Hostname="srv.lab";CertificateThumbprint="${thumbprint}"}`);
  trust = () => client.addTrustedCertificateAuthority(server.getCertStore().get(thumbprint)!.cert);
  ask = async (line) => (await clientShell.processLine(line)).output.join('\n');
});

describe('the certificate of a WinRM HTTPS listener', () => {
  it('WITNESS: a valid and trusted certificate opens the session', async () => {
    trust();
    expect(await ask(session('srv.lab'))).toContain('SRV');
  });

  it('WITNESS: an untrusted certificate is refused for its authority only', async () => {
    const answer = await ask(session('srv.lab'));
    expect(answer).toContain(UNKNOWN_CA);
    expect(answer).not.toContain(EXPIRED);
  });

  it.each([['in two years, once expired', 2], ['two years ago, not valid yet', -2]])('a trusted certificate read %s is refused for its date only', async (_when, years) => {
    trust();
    await ask(`Set-Date (Get-Date).AddYears(${years})`);
    const answer = await ask(session('srv.lab'));
    expect(answer).toContain(EXPIRED);
    expect(answer).not.toContain(UNKNOWN_CA);
  });

  it('no option skips the date', async () => {
    await ask('Set-Date (Get-Date).AddYears(2)');
    const answer = await ask(session('srv.lab', SKIP));
    expect(answer).toContain(EXPIRED);
    expect(answer).not.toContain(UNKNOWN_CA);
  });

  it('names every fault at once', async () => {
    await ask('Set-Date (Get-Date).AddYears(2)');
    const answer = await ask(session('other.lab'));
    for (const fault of [UNKNOWN_CA, WRONG_NAME, EXPIRED]) expect(answer).toContain(fault);
  });
});

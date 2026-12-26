/**
 * Probe — [Text.Encoding], [Convert] and the certificate object of PowerShell.
 *
 * Measured before the change: [Text.Encoding]::UTF8 was null, [Convert]::FromBase64String returned text instead of bytes, a
 * certificate showed its dates as ISO text and no HasPrivateKey, so `Where-Object NotAfter -lt (Get-Date).AddDays(30)` compared a
 * string with a date, and Get-WindowsFeature glued several names into one.
 *
 * Authority: Microsoft Learn, System.Text.Encoding, Convert.FromBase64String (byte[]; the FormatException text),
 * X509Certificate2 (NotBefore, NotAfter: DateTime; HasPrivateKey), Get-WindowsFeature (-Name String[]).
 *
 * A certificate carried no PSPath, so `Get-ChildItem Cert:\... | Remove-Item` looked for a file named after the whole object.
 *
 * Discrimination: all 5 cases fail before the change.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

function consoleOfNewServer() {
  const server = new WindowsServer('SRV');
  server.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(server as never).subShell;
  return async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n').trim();
}

describe('.NET encodings and certificate objects', () => {
  beforeEach(() => { resetCounters(); resetDeviceCounters(); });

  it('turns text into bytes and back, through base64', async () => {
    const ps = consoleOfNewServer();
    expect(await ps("[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes('julien:été'))")).toBe('anVsaWVuOsOpdMOp');
    expect(await ps("[System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('anVsaWVuOsOpdMOp'))")).toBe('julien:été');
    expect(await ps("[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes('dir'))")).toBe('ZABpAHIA');
  });

  it('gives bytes, and refuses what is not base64', async () => {
    const ps = consoleOfNewServer();
    expect(await ps("[Convert]::FromBase64String('AQID') -join ','")).toBe('1,2,3');
    expect(await ps("[Convert]::FromBase64String('pas du base64 !')")).toMatch(/The input is not a valid Base-64 string/);
  });

  it('a certificate has real dates and says whether its private key is here', async () => {
    const ps = consoleOfNewServer();
    await ps('$c = New-SelfSignedCertificate -DnsName srv.lan -CertStoreLocation Cert:\\LocalMachine\\My');
    expect(await ps('$c.HasPrivateKey')).toBe('True');
    expect(await ps('$c.NotAfter.GetType().Name')).toBe('DateTime');
    expect(await ps('@(Get-ChildItem Cert:\\LocalMachine\\My | Where-Object NotAfter -lt (Get-Date).AddDays(30)).Count')).toBe('0');
    expect(await ps('@(Get-ChildItem Cert:\\LocalMachine\\My | Where-Object NotAfter -lt (Get-Date).AddDays(400)).Count')).toBe('1');
  });

  it('a certificate sent down the pipeline to Remove-Item leaves the store', async () => {
    const ps = consoleOfNewServer();
    await ps('$a = New-SelfSignedCertificate -DnsName one.lan -CertStoreLocation Cert:\\LocalMachine\\My; New-SelfSignedCertificate -DnsName two.lan -CertStoreLocation Cert:\\LocalMachine\\My | Out-Null');
    expect(await ps("Get-ChildItem Cert:\\LocalMachine\\My | Where-Object Subject -eq 'CN=one.lan' | Remove-Item")).toBe('');
    expect(await ps('(Get-ChildItem Cert:\\LocalMachine\\My).Subject')).toBe('CN=two.lan');
  });

  it('Get-WindowsFeature takes several names', async () => {
    expect(await consoleOfNewServer()('(Get-WindowsFeature BitLocker,DNS).Name -join " "')).toBe('BitLocker DNS');
  });
});

/**
 * Probe — IIS bindings: a site carries a list of bindings, HTTP.SYS chooses the site by address, port and host header, and an
 * https binding serves nothing until a certificate is attached to it.
 *
 * Measured before the change: a site held one http port and one https port; Get-WebBinding and Remove-WebBinding did not exist, so
 * the http binding could never be withdrawn; New-WebBinding took -CertificateHash, a parameter Microsoft does not document, and
 * refused every http binding; -HostHeader was unknown; two sites on one port shared the port silently.
 *
 * Authority: Microsoft Learn, WebAdministration module (New-, Get-, Remove-WebBinding, New-Website, Get-Website: parameters, the
 * AddSslCertificate(thumbprint, store) example, the Get-Website table) and "Configuring SSL with the IIS PowerShell Snap-in" (the
 * Get-WebBinding table). The 0x80070520 and 0x800700B7 texts and the duplicate-collection-entry text are those reported on
 * learn.microsoft.com and in the SolidCP forum.
 *
 * Discrimination: all 6 cases fail before the change.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { IPAddress, MACAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { Cable } from '@/network/hardware/Cable';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { exportTopology, importTopology } from '@/store/topologySerializer';

const MASK = new SubnetMask('255.255.255.0');
const HTTPS = '(Get-WebBinding -Name "Default Web Site" -Protocol https)';

function consoleOf(server: WindowsServer) {
  const shell = PowerShellSubShell.create(server as never).subShell;
  return async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n');
}

async function lab() {
  const server = new WindowsServer('SRV');
  const linux = new LinuxPC('linux-pc', 'CLI', 0, 0);
  new Cable('c').connect(server.getPorts()[0], linux.getPorts()[0]);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), MASK);
  linux.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), MASK);
  server.setCurrentUser('Administrator');
  const ps = consoleOf(server);
  await ps('Install-WindowsFeature Web-Server -IncludeManagementTools | Out-Null');
  await ps('Set-NetFirewallProfile -All -DefaultInboundAction Allow');
  return { server, ps, curl: (line: string) => linux.executeCommand(`curl ${line}`) };
}

async function certified() {
  const built = await lab();
  await built.ps('New-WebBinding -Name "Default Web Site" -Protocol https -Port 443');
  await built.ps('$cert = New-SelfSignedCertificate -DnsName 10.0.0.1 -CertStoreLocation Cert:\\LocalMachine\\My');
  await built.ps(`${HTTPS}.AddSslCertificate($cert.Thumbprint, "My")`);
  return built;
}

describe('IIS bindings', () => {
  beforeEach(() => {
    restoreProductionDefaults(); EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  });

  it('lists the bindings of a site, https included', async () => {
    const { ps } = await certified();
    const listed = await ps('Get-WebBinding -Name "Default Web Site"');
    expect(listed).toMatch(/^protocol\s+bindingInformation\s*$/m);
    expect(listed).toMatch(/^http\s+\*:80:\s*$/m);
    expect(listed).toMatch(/^https\s+\*:443:\s*$/m);
    expect(await ps('Get-Website')).toMatch(/^Default Web Site 1 {2}Started C:\\inetpub\\wwwroot\s+http \*:80:\n\s+https \*:443:$/m);
    expect(await ps('New-WebBinding -Name "Default Web Site" -Protocol https -Port 443'))
      .toMatch(/Cannot add duplicate collection entry of type 'binding' .* 'https, \*:443:'/);
  });

  it('an https binding without a certificate accepts the connection and serves nothing', async () => {
    const { ps, curl } = await lab();
    await ps('New-WebBinding -Name "Default Web Site" -Protocol https -Port 443');
    expect(await ps('(Get-NetTCPConnection -LocalPort 443 -State Listen).LocalPort')).toMatch(/443/);
    expect(await curl('-k https://10.0.0.1/')).toMatch(/^curl: \(35\) OpenSSL SSL_connect: Connection reset by peer in connection to 10\.0\.0\.1:443/m);
    expect(await ps('netsh http show sslcert')).toMatch(/\(none\)/);
    expect(await ps(`${HTTPS}.AddSslCertificate("ABCD", "My")`)).toMatch(/0x80070520/);
    await ps('$cert = New-SelfSignedCertificate -DnsName 10.0.0.1 -CertStoreLocation Cert:\\LocalMachine\\My');
    await ps(`${HTTPS}.AddSslCertificate($cert.Thumbprint, "My")`);
    expect(await curl('-sk https://10.0.0.1/')).toMatch(/IIS Windows Server/);
    expect(await ps(`${HTTPS}.AddSslCertificate($cert.Thumbprint, "My")`)).toMatch(/0x800700B7/);
    expect(await ps('netsh http show sslcert')).toMatch(/IP:port\s+: 0\.0\.0\.0:443\n\s+Certificate Hash\s+: [0-9a-f]{40}/);
  });

  it('withdrawing the http binding closes port 80 and leaves 443', async () => {
    const { ps, curl } = await certified();
    expect(await curl('-s http://10.0.0.1/')).toMatch(/IIS Windows Server/);
    await ps('Get-WebBinding -Name "Default Web Site" -Protocol http | Remove-WebBinding');
    expect(await ps('(Get-NetTCPConnection -State Listen -LocalPort 80,443).LocalPort')).toBe('443');
    expect(await curl('--connect-timeout 1 http://10.0.0.1/')).toMatch(/^curl: \((7|28)\)/m);
    expect(await curl('-sk https://10.0.0.1/')).toMatch(/IIS Windows Server/);
    expect(await ps('@(Get-WebBinding).Count')).toBe('1');
  });

  it('chooses the site by the host header', async () => {
    const { ps, curl } = await lab();
    await ps('New-Item -ItemType Directory C:\\inetpub\\clients | Out-Null');
    await ps('Set-Content C:\\inetpub\\clients\\index.html "espace clients"');
    await ps('New-Website -Name Clients -PhysicalPath C:\\inetpub\\clients -Port 80 -HostHeader clients.lan | Out-Null');
    expect(await curl('-s -H "Host: clients.lan" http://10.0.0.1/')).toMatch(/espace clients/);
    expect(await curl('-s http://10.0.0.1/')).toMatch(/IIS Windows Server/);
    await ps('Remove-WebBinding -Name "Default Web Site" -Port 80');
    expect(await curl('-s http://10.0.0.1/')).toMatch(/Bad Request - Invalid Hostname/);
  });

  it('two sites cannot hold the same binding at once', async () => {
    const { ps } = await lab();
    await ps('New-Website -Name Second -PhysicalPath C:\\inetpub\\second -Port 80 | Out-Null');
    expect(await ps('(Get-Website -Name Second).State')).toBe('Stopped');
    expect(await ps('Start-Website -Name Second')).toMatch(/0x800700B7/);
    await ps('Stop-Website -Name "Default Web Site"');
    expect(await ps('Start-Website -Name Second')).toBe('');
  });

  it('a saved topology keeps the bindings and their certificates', async () => {
    const { server, ps } = await certified();
    await ps('Remove-WebBinding -Name "Default Web Site" -Protocol http');
    await ps("Set-WebConfigurationProperty -Filter /system.webServer/security/authentication/anonymousAuthentication -Name enabled -Value False -PSPath 'IIS:\\Sites\\Default Web Site'");
    const saved = JSON.parse(JSON.stringify(exportTopology('t', new Map([[server.getId(), server]]), [])));
    const { deviceInstances } = await importTopology(saved);
    const again = consoleOf([...deviceInstances.values()][0] as WindowsServer);
    expect(await again('curl.exe -sk -o NUL -w "%{http_code}" https://localhost/')).toBe('401');
    expect(await again('Get-WebBinding | ForEach-Object { "$($_.protocol) $($_.bindingInformation) $($_.certificateHash.Length)" }')).toBe('https *:443: 40');
  });
});

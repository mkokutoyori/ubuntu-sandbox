/**
 * Authority: Microsoft Learn, "HTTP.sys registry settings for Windows" (MicrosoftDocs/SupportArticles-docs, support/developer/webapps/iis/
 * health-diagnostic-performance/httpsys-registry-windows.md): UrlSegmentMaxLength defaults to 260 characters per path segment, MaxRequestBytes to
 * 16384 for the request line and headers, both under HKLM\SYSTEM\CurrentControlSet\Services\HTTP\Parameters. A request beyond them is answered by
 * HTTP.sys itself with 400 (Server: Microsoft-HTTPAPI/2.0), before IIS looks for a file; IIS used to answer 404 for a 3000-character segment.
 * The error page text ("Bad Request - Invalid URL") is recalled from the HTTP.sys page, the documentation page above does not quote it.
 *
 * Measured on the base: 2 of 4 cases fall (400 for an oversized segment, 400 for an oversized request); the registry case passes either way (404 with or without the
 * value, it only proves something next to the segment case) and so does
 * the witness (a 260-character segment is still looked up, 404).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => { resetCounters(); resetDeviceCounters(); Logger.reset(); });

async function lab() {
  const server = new WindowsServer('SRV1');
  const client = new LinuxPC('linux-pc', 'CLIENT1');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  new Cable('c1').connect(server.getPorts()[0], sw.getPorts()[0]);
  new Cable('c2').connect(client.getPorts()[0], sw.getPorts()[1]);
  const mask = new SubnetMask('255.255.255.0');
  server.getPorts()[0].configureIP(new IPAddress('192.168.90.10'), mask);
  client.getPorts()[0].configureIP(new IPAddress('192.168.90.30'), mask);
  server.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(server).subShell;
  const ps = async (line: string) => (await shell.processLine(line)).output.join('\n');
  await ps('Install-WindowsFeature -Name Web-Server');
  const status = async (path: string, extra = '') =>
    (await client.executeCommand(`curl -s -o /dev/null -w "%{http_code}" ${extra} http://192.168.90.10/${path}`)).trim();
  return { ps, status, client };
}

describe('HTTP.sys request limits in front of IIS', () => {
  it('witness: a 260-character segment is looked up and not found', async () => {
    const { status } = await lab();
    expect(await status('A'.repeat(260))).toBe('404');
  });

  it('answers 400 Bad Request - Invalid URL for a segment longer than UrlSegmentMaxLength', async () => {
    const { client, status } = await lab();
    expect(await status('A'.repeat(261))).toBe('400');
    const body = await client.executeCommand(`curl -s -i http://192.168.90.10/${'A'.repeat(3000)}`);
    expect(body).toContain('Bad Request - Invalid URL');
    expect(body).toContain('Microsoft-HTTPAPI/2.0');
  });

  it('answers 400 when the request is larger than MaxRequestBytes', async () => {
    const { status } = await lab();
    expect(await status('x', `-H "X-Pad: ${'p'.repeat(17000)}"`)).toBe('400');
  });

  it('the limit is read from the registry: raising UrlSegmentMaxLength lets the segment through', async () => {
    const { ps, status } = await lab();
    await ps('New-Item -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\HTTP\\Parameters" -Force');
    await ps('New-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\HTTP\\Parameters" -Name UrlSegmentMaxLength -Value 4000 -PropertyType DWord -Force');
    expect(await status('A'.repeat(3000))).toBe('404');
  });
});
